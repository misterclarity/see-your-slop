// Songs from a link: what a pasted address leads to, and fetching the file. No server of ours is in between: the browser asks
// the other site itself, and only gives the page a file if that site allows it. Most do not. Of three that do, the address of
// a song's page is understood as well as that of the file: the Internet Archive, Wikimedia Commons (and the Wikipedias), and
// GitHub. Dropbox allows it under another address than the one it shows. No DOM.

import { parseLink, rawUrl } from "./github.js";

/** Names of files that are taken for sound. */
export const SOUND = /\.(wav|mp3|m4a|aac|flac|og[ga]|opus|aiff?|caf|mp4|m4v|mov|webm)$/i;
const FILMS = /\.(mp4|m4v|mov|webm)$/i, TYPES = { wav: "audio/wav", mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", aif: "audio/aiff", aiff: "audio/aiff", caf: "audio/x-caf", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" };
// Where songs are only played on the site's own pages.
const PLAYERS = [[/(^|\.)(youtube\.com|youtu\.be)$/, "YouTube"], [/(^|\.)spotify\.com$/, "Spotify"], [/(^|\.)soundcloud\.com$/, "SoundCloud"], [/(^|\.)music\.apple\.com$/, "Apple Music"], [/(^|\.)deezer\.com$/, "Deezer"], [/(^|\.)tidal\.com$/, "Tidal"], [/(^|\.)music\.amazon\.[a-z.]+$/, "Amazon Music"], [/(^|\.)bandcamp\.com$/, "Bandcamp"], [/(^|\.)tiktok\.com$/, "TikTok"], [/(^|\.)instagram\.com$/, "Instagram"], [/(^|\.)facebook\.com$/, "Facebook"]];

const say = (words) => Object.assign(new Error(words), { shown: true }), decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const path = (...parts) => parts.join("/").split("/").map(encodeURIComponent).join("/");
/** The name of the site, as it is said. */
export const siteOf = (address) => new URL(address).hostname.replace(/^www\./, "");
const download = "Download the file there, then choose Open a sound file.";

/** The address in what somebody pasted. `safe`: the page came over a safe connection, and is then given nothing over another one. Throws words that can be shown. */
export function addressIn(text, { safe = true } = {}) {
  const s = String(text ?? "").trim().replace(/^<|>$/g, "");
  if (!s) throw say("Paste a link to a sound file first.");
  let u = null; try { u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/]*\.[^/]*:\d/.test(s) ? s : `https://${s}`); } catch { /* it is none */ }
  if (!u || !/^https?:$/.test(u.protocol) || !(u.hostname.includes(".") || u.hostname === "localhost") || /\s/.test(s)) throw say("This does not look like a link. It should look like https://example.org/song.mp3.");
  if (safe && u.protocol === "http:" && !/^(localhost|127\.)/.test(u.hostname)) u.protocol = "https:";
  return u;
}

/**
 * What an address leads to: { url, name, from }, where the file is, what it is called, and the address to keep and to pass on;
 * or, of a page with several songs, { list: [{ name, seconds, from }] }. Throws words that can be shown.
 */
export async function songAt(u, { fetch = globalThis.fetch } = {}) {
  const host = u.hostname.toLowerCase(), parts = u.pathname.split("/").filter(Boolean).map(decode), player = PLAYERS.find(([sites]) => sites.test(host));
  if (player) throw say(`${player[1]} plays its songs only on its own pages, so they cannot be opened here. A sound file can, and a link to one.`);
  const ask = async (address) => { try { const got = await fetch(address); return got.ok ? await got.json() : null; } catch { return null; } };

  if (/^(www\.)?github\.com$/.test(host)) {
    const at = parseLink(u.href);
    if (!at.ok || at.kind !== "file") throw say("That is a page of a repository, not a sound file. Open the file there, and copy the link of its page.");
    return { url: rawUrl(at, at.path), name: at.path.split("/").pop(), from: u.href };
  }
  if (/^(www\.)?dropbox\.com$/.test(host)) { const file = new URL(u); file.hostname = "dl.dropboxusercontent.com"; file.searchParams.delete("dl"); return { url: file.href, name: parts.at(-1), from: u.href }; }

  if (/^(www\.)?archive\.org$/.test(host) && /^(details|download|embed)$/.test(parts[0]) && parts[1]) {
    const [kind, item, ...rest] = parts, file = rest.join("/"), page = (name) => `https://archive.org/details/${path(item, name)}`;
    if (kind === "download" && SOUND.test(file)) return { url: u.href, name: rest.at(-1), from: u.href };
    const got = await ask(`https://archive.org/metadata/${path(item)}/files`), all = got && Array.isArray(got.result) ? got.result.filter((f) => f && typeof f.name === "string" && SOUND.test(f.name)) : null;
    if (!all) throw say("The Internet Archive did not say what is on that page. Look at the link, or try again in a moment.");
    // The same recording lies there in several kinds of files. Of each the one is taken that every browser plays: an MP3, the best of them; of a film the smallest.
    const kinds = [/\.mp3$/i, /\.m4a$/i, /\.og[ga]$|\.opus$/i, FILMS, /./], rank = ({ name, size }) => [kinds.findIndex((k) => k.test(name)), FILMS.test(name) ? +size || 0 : -(+size || 0)], songs = new Map();
    const named = new Map(got.result.map((f) => [f && f.name, f])), first = (f) => { for (let n = 0; n < 9 && named.has(f.original) && named.get(f.original) !== f; n++) f = named.get(f.original); return f.original || f.name; };      // the file that this one was made from
    for (const one of all) {
      const of = first(one), was = songs.get(of) || { title: "", files: [], order: songs.size };
      was.files.push(one); was.title ||= String(one.title || ""); was.track ||= parseInt(one.track, 10) || 0; was.seconds ||= lasts(one.length); songs.set(of, was);
    }
    const list = [...songs.values()].map((song) => ({ ...song, best: song.files.sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1]; })[0] })).sort((a, b) => a.track - b.track || a.order - b.order);
    const of = ({ best, title, seconds }) => ({ url: `https://archive.org/download/${path(item, best.name)}`, name: title || best.name.split("/").pop(), seconds, from: page(best.name) }), asked = file && list.find((song) => song.files.some((f) => f.name === file));
    if (!list.length) throw say("There is no sound file on that page of the Internet Archive.");
    return asked ? of(asked) : list.length === 1 ? of(list[0]) : { list: list.map(of) };
  }

  // A file's page on Wikimedia Commons or in a Wikipedia, also when it was opened over an article. They have an MP3 of nearly every sound, which older iPads play as well.
  const title = decode((/^#\/media\/(.+)$/.exec(u.hash) || [])[1] || (parts[0] === "wiki" ? parts.slice(1).join("/") : u.searchParams.get("title") || ""));
  if (/(^|\.)wiki(media|pedia|source|quote|books|versity)\.org$|(^|\.)wiktionary\.org$/.test(host) && host !== "upload.wikimedia.org") {
    if (!title.includes(":") || !SOUND.test(title)) throw say("That is a page, not a sound file. Open the page of the sound itself, and copy its link.");
    const site = host.replace(/\.m\./, "."), got = await ask(`https://${site}/w/api.php?action=query&prop=videoinfo&viprop=url%7Cmime%7Cderivatives&format=json&formatversion=2&origin=*&titles=${encodeURIComponent(title)}`), info = got?.query?.pages?.[0]?.videoinfo?.[0];
    if (!info || !info.url) throw say(got ? `There is no such file on ${siteOf(u.href)}.` : `${siteOf(u.href)} did not answer. Try again in a moment.`);
    const others = (info.derivatives || []).filter((d) => d && d.src), film = /^video\//.test(info.mime), other = film ? others.sort((a, b) => a.bandwidth - b.bandwidth)[0] : others.find((d) => d.type === "audio/mpeg");
    return { url: /mpeg/.test(info.mime) || !other ? info.url.replace(/\?utm_.*$/, "") : other.src, name: title.replace(/^[^:]*:/, "").replace(/_/g, " "), from: `https://${site}/wiki/${path(title.replace(/ /g, "_"))}` };
  }
  return { url: u.href, name: parts.at(-1) || host, from: u.href };
}
// A length as the Internet Archive writes it, "12.42" or "3:25", in seconds; 0 if there is none.
const lasts = (text) => { const s = String(text ?? "").split(":").reduce((sum, part) => sum * 60 + +part, 0); return Number.isFinite(s) ? s : 0; };

/**
 * Fetch a file: { url, name } as songAt gives them. `most` is the largest that is taken, in bytes. `progress` is told how much
 * of it is there, from 0 to 1, or null if nobody knows how large it is. Throws words that can be shown, or what `signal` was stopped with.
 */
export async function fetchSong({ url, name }, { fetch = globalThis.fetch, signal, most = Infinity, progress = () => {} } = {}) {
  const site = siteOf(url), large = () => say(`That file is too large to open here. Choose one under ${most / 1e6} megabytes.`), broken = () => say(`The file from ${site} did not come through to the end. Try again.`);
  let got;
  try { got = await fetch(url, { signal }); }
  catch (e) { if (signal && signal.aborted) throw e; throw say(`${site} did not give the file to this page. Most sites do not let other pages load their files. ${download}`); }
  if (!got.ok) throw say(got.status === 404 || got.status === 410 ? `There is no file at that address on ${site}.` : got.status === 401 || got.status === 403 ? `${site} does not give this file to everybody. ${download}` : `${site} answered with an error (${got.status}). Try again in a moment.`);
  const says = (got.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(), ends = [new URL(url).pathname, name].map((s) => TYPES[(/\.([a-z0-9]+)$/i.exec(s) || ["", ""])[1].toLowerCase()]), type = /^(audio|video)\//.test(says) ? says : ends[0] || ends[1] || says;
  if (says === "text/html") throw say(`That link leads to a page, not to a sound file. On the page, copy the link that downloads the file.`);
  const long = +got.headers.get("content-length") || 0, chunks = [];
  if (long > most) { got.body?.cancel().catch(() => {}); throw large(); }
  let there = 0;
  progress(long ? 0 : null);
  try {
    if (!got.body || !got.body.getReader) chunks.push(await got.arrayBuffer());
    else for (const reader = got.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); there += value.length;
      if (there > most) { reader.cancel().catch(() => {}); throw large(); }
      progress(long ? Math.min(1, there / long) : null);
    }
  } catch (e) { throw e.shown || (signal && signal.aborted) ? e : broken(); }
  return new File(chunks, name, { type });
}
