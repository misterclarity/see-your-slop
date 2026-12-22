// The served copy of the page: every address of one of its own scripts carries the build's id.
import { cpSync, mkdtempSync, readFileSync, appendFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { stamp, stampText, ownScripts, filesIn } from "../tools/stamp.mjs";

let failed = 0;
const check = (ok, what, got) => { if (!ok) { failed++; console.log("FAIL", what, got === undefined ? "" : `\n   got ${JSON.stringify(got)}`); } };

const site = new URL("../site/", import.meta.url).pathname;
const work = mkdtempSync(join(tmpdir(), "stamp-"));
try {
  const out = join(work, "served");
  const { id, files } = stamp(site, out);
  check(/^[0-9a-f]{10}$/.test(id), "the id is ten hex digits", id);
  check(JSON.stringify(filesIn(out)) === JSON.stringify(filesIn(site)), "the served copy has the same files", filesIn(out));

  let scripts = 0;
  for (const path of files) {
    const before = readFileSync(join(site, path)), after = readFileSync(join(out, path));
    if (!/\.(js|html)$/.test(path)) { check(before.equals(after), `${path} is copied unchanged`); continue; }
    const text = after.toString("utf8"), asked = ownScripts(before.toString("utf8"));
    scripts += asked.length;
    check(ownScripts(text).length === 0, `${path}: no address of an own script is left without the id`, ownScripts(text));
    check(text.split(`.js?v=${id}`).length - 1 === asked.length, `${path}: each of its ${asked.length} own scripts carries the id`);
    check(stampText(text, id) === text, `${path}: stamping again changes nothing`);
    // Anything that looks like an own script's address must be one the stamp saw.
    const loose = [...text.matchAll(/["'](\.{1,2}\/[\w./-]+\.js)["']/g)].map((m) => m[1]);
    check(loose.length === 0, `${path}: no own script is named in a way the stamp does not know`, loose);
  }
  check(scripts >= 10, "the page and its scripts ask for each other", scripts);
  const page = readFileSync(join(out, "index.html"), "utf8");
  check(page.includes(`<html lang="en" data-build="${id}">`), "the page is marked with the build's id");
  for (const name of ["pattern", "thumb", "inside", "sound", "audio", "studio", "model", "brush", "read", "github", "samples", "emit", "editor"]) {
    check(page.includes(`"./${name}.js?v=${id}"`), `the page asks for ${name}.js with the id`);
  }

  // The stamped scripts still fit together: one that imports another loads and works.
  const emit = await import(pathToFileURL(join(out, "emit.js")).href);
  check(typeof emit.writeProgram === "function" && emit.writeProgram(emit.exampleProgram(), "python").code.includes("def "), "stamped scripts still load each other");

  check(stamp(site, join(work, "again")).id === id, "the same files give the same id");
  const changed = join(work, "changed");
  cpSync(site, changed, { recursive: true });
  appendFileSync(join(changed, "samples.js"), "\n// changed\n");
  check(stamp(changed, join(work, "changed-out")).id !== id, "a changed file gives another id");

  check(stampText(`import("./a.js"); import './b.js'; export { x } from "../c.js"; import y from "https://cdn.example/y.js";`, "k")
    === `import("./a.js?v=k"); import './b.js?v=k'; export { x } from "../c.js?v=k"; import y from "https://cdn.example/y.js";`,
    "every way of asking for an own script is stamped, and other sites' scripts are not");
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(failed ? `stamp: ${failed} FAILED` : "stamp: all passed");
process.exit(failed ? 1 : 0);
