// Reading public code from GitHub in the browser: no server and no sign-in.
// One request to GitHub's API lists a repository's files. The files themselves
// come from raw.githubusercontent.com, which is not counted against the API's
// limit of 60 requests an hour for each network address. No DOM.

const TYPES = { py: "python", js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript", ts: "typescript", mts: "typescript", cts: "typescript", tsx: "typescript" };
/** The language a path is read as, or null when it is not code this page draws. */
export function languageOf(path) {
  const m = /\.([A-Za-z0-9]+)$/.exec(path);
  return (m && TYPES[m[1].toLowerCase()]) || null;
}

// Code that was installed or generated, not written in the repository.
const BORROWED = /(^|\/)(node_modules|bower_components|vendor|third_party|dist|build|site-packages|__pycache__|\.venv|venv|\.next)\/|\.min\.[cm]?js$|\.d\.[cm]?ts$/i;
export const isBorrowed = (path) => BORROWED.test(path);

/** Files larger than this are listed but not fetched until asked for. */
export const LARGE = 400_000;

const NAME = /^[A-Za-z0-9_.-]+$/;
const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");

/**
 * Understand a pasted link.
 * Returns { ok: true, kind: "repo" | "file", owner, repo, ref, path } or
 * { ok: false, message }. ref is null for the repository's default branch.
 * Accepts repository, folder (tree), file (blob) and raw links, with or
 * without https://, and the short form owner/repository.
 */
export function parseLink(text) {
  let s = String(text ?? "").trim().replace(/^<|>$/g, "");
  if (!s) return { ok: false, message: "Paste a GitHub link first." };
  const bad = { ok: false, message: "This does not look like a GitHub link. It should look like https://github.com/owner/repository." };
  s = s.replace(/[?#].*$/, "").replace(/^https?:\/\//i, "").replace(/^www\./i, "");
  let host = "github.com", parts = s.split("/").filter(Boolean);
  if (/^(gist\.)?github\.com$/i.test(parts[0]) || /^raw\.githubusercontent\.com$/i.test(parts[0])) host = parts.shift().toLowerCase();
  else if (parts.length !== 2 || parts[0].includes(".")) return bad;      // not GitHub, and not owner/repository
  if (host === "gist.github.com") return { ok: false, message: "Gists are not read yet. Paste a link to a repository or to a file in one." };
  const [owner, repoPart, ...rest] = parts.map(decode);
  const repo = (repoPart || "").replace(/\.git$/, "");
  if (!owner || !repo || !NAME.test(owner) || !NAME.test(repo)) return bad;
  const at = (kind, ref, path) => ({ ok: true, kind, owner, repo, ref: ref || null, path: path.join("/") });
  if (host === "raw.githubusercontent.com") {
    if (rest[0] === "refs" && (rest[1] === "heads" || rest[1] === "tags")) return rest.length > 3 ? at("file", rest[2], rest.slice(3)) : bad;
    return rest.length > 1 ? at("file", rest[0], rest.slice(1)) : bad;
  }
  if ((rest[0] === "blob" || rest[0] === "raw" || rest[0] === "blame") && rest.length > 2) return at("file", rest[1], rest.slice(2));
  if (rest[0] === "tree" && rest.length > 1) return at("repo", rest[1], rest.slice(2));
  return at("repo", null, []);        // the repository itself, or a page of it such as its issues
}

/** Where a file's text can be fetched from. */
export function rawUrl({ owner, repo, ref }, path) {
  return `https://raw.githubusercontent.com/${owner}/${repo}/${ref ? encodePath(ref) : "HEAD"}/${encodePath(path)}`;
}

function problem(message, kind) { const e = new Error(message); e.kind = kind; e.shown = true; return e; }

/**
 * List the code files of a repository, or of one folder in it.
 * Returns { owner, repo, ref, path, files, borrowed, others, partial }:
 *   files     [{ path, size, lang }] in path order, without borrowed code
 *   borrowed  the same for installed or generated code (node_modules, dist, .min.js ...)
 *   others    how many files are not Python, JavaScript or TypeScript
 *   partial   true when GitHub listed only part of a very large repository
 * Throws an Error with a message fit to show: not found, limit reached, empty.
 */
export async function listRepo(where, { fetch = globalThis.fetch, now = Date.now } = {}) {
  const { owner, repo, ref, path = "" } = where;
  let response;
  try {
    response = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${ref ? encodePath(ref) : "HEAD"}?recursive=1`, { headers: { Accept: "application/vnd.github+json" } });
  } catch { throw problem("GitHub could not be reached. Check the connection and try again.", "network"); }
  if (!response.ok) {
    if ((response.status === 403 || response.status === 429) && response.headers.get("x-ratelimit-remaining") === "0") {
      const reset = +response.headers.get("x-ratelimit-reset") * 1000, minutes = Math.max(1, Math.ceil((reset - now()) / 60000));
      throw problem(`GitHub allows 60 lookups an hour from one network address without signing in, and they are used up. Try again in ${reset ? `about ${minutes} ${minutes === 1 ? "minute" : "minutes"}` : "a while"}. A link to a single file still works.`, "limit");
    }
    if (response.status === 404) throw problem(`${owner}/${repo}${ref ? ` at ${ref}` : ""} was not found. It may be private, or the link may be mistyped. Only public repositories can be read.`, "missing");
    if (response.status === 409) throw problem(`${owner}/${repo} is empty.`, "empty");
    throw problem(`GitHub answered with an error (${response.status}). Try again in a moment.`, "other");
  }
  const data = await response.json(), prefix = path ? path.replace(/\/+$/, "") + "/" : "";
  const files = [], borrowed = [];
  let others = 0;
  for (const entry of Array.isArray(data.tree) ? data.tree : []) {
    if (entry.type !== "blob" || typeof entry.path !== "string" || (prefix && !entry.path.startsWith(prefix))) continue;
    const lang = languageOf(entry.path);
    if (!lang) { others++; continue; }
    (isBorrowed(entry.path) ? borrowed : files).push({ path: entry.path, size: +entry.size || 0, lang });
  }
  const byPath = (a, b) => a.path.localeCompare(b.path, "en", { numeric: true });
  files.sort(byPath); borrowed.sort(byPath);
  return { owner, repo, ref: ref || null, path: prefix.slice(0, -1), files, borrowed, others, partial: !!data.truncated };
}

/** Fetch one file's text. Throws an Error with a message fit to show. */
export async function fetchFile(where, path, { fetch = globalThis.fetch } = {}) {
  let response;
  try { response = await fetch(rawUrl(where, path)); }
  catch { throw problem("GitHub could not be reached. Check the connection and try again.", "network"); }
  if (response.status === 404) throw problem(`${path} was not found in ${where.owner}/${where.repo}. It may be private, or the link may be mistyped.`, "missing");
  if (!response.ok) throw problem(`GitHub answered with an error (${response.status}) for ${path}.`, "other");
  return (await response.text()).replace(/\r\n?/g, "\n");
}
