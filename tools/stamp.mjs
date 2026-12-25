// Makes the copy of site/ that GitHub Pages serves.
//
// A browser keeps a site's files for a while; GitHub Pages lets it keep them for ten minutes. Right after an
// update a browser can therefore pair the new page with a script it kept from before. The two do not fit, and
// the page's script does not start. So in the served copy every address of one of the page's own scripts ends
// in the build's id. A new page then always asks for its own scripts, never for ones kept from before.
//
//   node tools/stamp.mjs site _site
//
// site/ itself is left as it is, and still works unstamped: opened from a local server, and inside Claude.
//
// The copy has one page more, carol.html. It is the same page, and sees from its address that it is to open the song that
// comes with it (carolAsked in index.html). But its head says so too: messengers and the like show a link by the title and the
// picture that they find in the head of a page, and never run its scripts.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

// A request for one of the page's own scripts: from "./x.js", import "./x.js", import("./x.js"),
// and addModule("./x.js") for a script that runs on the audio thread.
// One that already carries a query is left alone, so stamping twice changes nothing.
const OWN_SCRIPT = /(\bfrom\s*|\bimport\s*\(?\s*|\baddModule\(\s*)(["'])(\.{1,2}\/[^"'?#\s]+\.js)\2/g;

export function filesIn(dir, under = "") {
  const found = [];
  for (const entry of readdirSync(join(dir, under), { withFileTypes: true })) {
    const path = under ? `${under}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...filesIn(dir, path));
    else if (entry.isFile()) found.push(path);
  }
  return found.sort();
}

// Ten hex digits from every file's path and content: the same files always give the same id.
export function buildId(files) {
  const hash = createHash("sha256");
  for (const [path, content] of files) { hash.update(path); hash.update("\0"); hash.update(content); hash.update("\0"); }
  return hash.digest("hex").slice(0, 10);
}

export function ownScripts(text) { return [...text.matchAll(OWN_SCRIPT)].map((m) => m[3]); }

export function stampText(text, id) {
  return text.replace(OWN_SCRIPT, (whole, lead, quote, path) => `${lead}${quote}${path}?v=${id}${quote}`);
}

// The page's head, for the song. Each of these has to be there once.
const HOME = "https://misterclarity.github.io/see-your-slop/", CAROL = {
  "title": "Carol of the Bells · See Your Slop",
  'meta name="description"': "Press Play: the song hangs in the air like a bauble, and each of its notes lights up as you hear it. In 3D, in any browser.",
  'meta property="og:title"': "Carol of the Bells",
  'meta property="og:description"': "Press Play: the song hangs in the air like a bauble, and each of its notes lights up as you hear it.",
  'meta property="og:url"': `${HOME}carol.html`,
  'meta property="og:image"': `${HOME}carol.jpg`,
  'meta property="og:image:alt"': "A song as a bauble of coloured cross-stitch, glowing in a starry night",
};
export function carolPage(page) {
  for (const [name, words] of Object.entries(CAROL)) {
    const tag = name === "title" ? /<title>[^<]*<\/title>/g : new RegExp(`<${name} content="[^"]*">`, "g"), found = page.match(tag) || [];
    if (found.length !== 1) throw new Error(`index.html: ${found.length} of <${name}> where one was to be`);
    page = page.replace(tag, () => (name === "title" ? `<title>${words}</title>` : `<${name} content="${words}">`));
  }
  return page;
}

export function stamp(from, to) {
  const files = filesIn(from).map((path) => [path, readFileSync(join(from, path))]);
  const id = buildId(files);
  rmSync(to, { recursive: true, force: true });
  for (const [path, content] of files) {
    let out = content;
    if (/\.(js|html)$/.test(path)) {
      let text = stampText(content.toString("utf8"), id);
      if (path === "index.html") {
        if (!text.includes("<html lang=\"en\">")) throw new Error("index.html: no <html lang=\"en\"> tag to mark with the build's id");
        text = text.replace("<html lang=\"en\">", `<html lang="en" data-build="${id}">`);
        mkdirSync(to, { recursive: true });
        writeFileSync(join(to, "carol.html"), carolPage(text));
      }
      out = Buffer.from(text, "utf8");
    }
    mkdirSync(dirname(join(to, path)), { recursive: true });
    writeFileSync(join(to, path), out);
  }
  return { id, files: files.map(([path]) => path) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [from, to] = process.argv.slice(2);
  if (!from || !to) { console.error("usage: node tools/stamp.mjs <from> <to>"); process.exit(2); }
  const { id, files } = stamp(from, to);
  console.log(`stamped ${files.length} files from ${from} into ${to} as build ${id}`);
}
