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
