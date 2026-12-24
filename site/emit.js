// The editor's program -> source code, as Python or as JavaScript.
// No DOM. A program is { v: 1, next, body: [step, ...] }, and a step is one of
//   fn     { name, params, setup, body }     set   { target, op, value }
//   call   { fn, args }                      if    { cond, then, else (null or steps) }
//   loop   { kind: each | while | times, item, list, cond, count, body }
//   jump   { how: break | next }             ret   { value }
//   try    { body, error, only, rescue, finally (null or steps) }
//   raise  { value }                         class { name, base, body }: its functions are its methods
//   import { module, names, as }             note  { text }
// each with an id. Text fields hold what the person typed, or put together from pieces (pieces.js).
import { MODULES, isModule, memberInScript, nodesOf, readValue, readList, writeValue, isName, tidyName } from "./expr.js";

export const STEP_KINDS = ["fn", "set", "call", "if", "loop", "jump", "ret", "try", "raise", "class", "import", "note"];
export const SET_OPS = ["=", "+=", "-=", "*="];

/** A new, empty step of the given kind. */
export function blankStep(t) {
  switch (t) {
    case "fn": return { t, name: "", params: "", setup: false, body: [] };
    case "set": return { t, target: "", op: "=", value: "" };
    case "call": return { t, fn: "", args: "" };
    case "if": return { t, cond: "", then: [], else: null };
    case "loop": return { t, kind: "each", item: "", list: "", cond: "", count: "", body: [] };
    case "ret": case "raise": return { t, value: "" };
    case "jump": return { t, how: "break" };
    case "try": return { t, body: [], error: "", only: "", rescue: [], finally: null };
    case "class": return { t, name: "", base: "", body: [] };
    case "import": return { t, module: "", names: "", as: "" };
    default: return { t: "note", text: "" };
  }
}
/** The lists of steps directly under a step, with the key each is known by. */
export function armsOf(step) {
  if (step.t === "fn" || step.t === "loop" || step.t === "class") return [["body", step.body]];
  if (step.t === "if") return step.else ? [["then", step.then], ["else", step.else]] : [["then", step.then]];
  if (step.t === "try") return [["body", step.body], ["rescue", step.rescue], ...(step.finally ? [["finally", step.finally]] : [])];
  return [];
}
/** Whether this method makes a new object of its class ready: __init__ in Python, constructor in JavaScript. */
export const isSetup = (step) => step.t === "fn" && (!!step.setup || /^(__init__|constructor)$/.test(String(step.name ?? "").trim()));
/** Whether this step calls the set-up of the class that its class is made from. */
const isSuper = (step) => step.t === "call" && readValue(step.fn ?? "").tree?.k === "super";

/**
 * Write the program out.
 * Returns { code, lines, ids, problems }:
 *   ids[i]    the step that line i was written for, or null
 *   problems  [{ id, field, kind: "empty" | "unread", message }]. field is "" if it is about the whole step
 * A field left empty is written as a stand-in (todo, None) so the code still
 * runs, and so is a piece that is missing in a value; a field that cannot be
 * read is written as typed.
 */
export function writeProgram(program, lang) {
  const py = lang === "python", lines = [], ids = [], problems = [];
  const pad = (depth) => (py ? "    " : "  ").repeat(depth);
  const out = (depth, text, id = null) => { lines.push(pad(depth) + text); ids.push(id); };
  const flag = (step, field, kind, message) => { problems.push({ id: step.id, field, kind, message }); };
  const nothing = py ? "None" : "null", end = py ? "" : ";";

  // ---- what the whole program has, and what is so in one place of it:
  //   scope   where JavaScript declares its names        errors  the names that caught errors have there
  //   cls     the class whose method this is             setup   whether that method is its set-up        loop  whether it is in a loop
  const plain = (typed) => { const t = String(typed ?? "").trim(); return isName(t) ? t : tidyName(t) || "todo"; };
  const classes = new Set(program.body.filter((s) => s.t === "class").map((s) => plain(s.name)));
  const modules = new Map(program.body.filter((s) => s.t === "import" && isModule(s.module.trim()) && !s.names.trim()).map((s) => [s.as.trim() ? plain(s.as) : s.module.trim(), s.module.trim()]));
  const around = (at) => ({ classes, modules, errors: at.errors });

  // ---- fields
  // What can be read, but is not whole, or means nothing in this place.
  function look(step, field, tree, at) {
    const nodes = nodesOf(tree), under = new Set(nodes.flatMap((n) => (n.k === "call" ? [n.f] : n.k === "attr" ? [n.x] : [])));
    if (nodes.some((n) => n.k === "hole")) flag(step, field, "empty", "A piece is still missing.");
    if (!at.cls && nodes.some((n) => n.k === "self")) flag(step, field, "unread", "self is the object that a method belongs to, so it means nothing outside a class.");
    if (nodes.some((n) => n.k === "super" && (!at.cls || !at.cls.base.trim() || !under.has(n)))) flag(step, field, "unread", "super is the class that this class is made from. Use it in a method, like super.total(), and in the set-up, like super(name).");
    else if (!at.setup && nodes.some((n) => n.k === "call" && n.f.k === "super")) flag(step, field, "unread", "super(…) makes the class ready that this class is made from, so it belongs in the set-up.");
  }
  function value(step, field, at, { optional = false, standIn = nothing, min = 0 } = {}) {
    const typed = step[field] ?? "", r = readValue(typed);
    if (r.empty) { if (optional) return ""; flag(step, field, "empty", "Still empty."); return standIn; }
    if (r.error) { flag(step, field, "unread", r.error); return typed.trim(); }
    look(step, field, r.tree, at);
    return writeValue(r.tree, lang, min, around(at));
  }
  function name(step, field, { optional = false } = {}) {
    const typed = String(step[field] ?? "").trim();
    if (!typed) { if (optional) return ""; flag(step, field, "empty", "Still empty."); return "todo"; }
    if (isName(typed)) return typed;
    const tidy = tidyName(typed) || "todo";
    flag(step, field, "unread", `A name uses letters, digits and _ and cannot be a reserved word. Written as ${tidy}.`);
    return tidy;
  }
  function names(step, field, skip = () => false) {
    const out = [];
    for (const [i, part] of String(step[field] ?? "").split(",").entries()) {
      const typed = part.trim();
      if (!typed || skip(typed, i)) continue;
      if (isName(typed)) out.push(typed);
      else { const tidy = tidyName(typed) || "todo"; flag(step, field, "unread", `${typed} is not a usable name. Written as ${tidy}.`); out.push(tidy); }
    }
    return out;
  }
  // What a set step writes to: a name, or a part of something (item["count"], self.items).
  function target(step, at) {
    const typed = step.target ?? "", r = readValue(typed);
    if (r.empty || (r.tree && r.tree.k === "hole")) { flag(step, "target", "empty", "Still empty."); return "todo"; }
    if (r.error) { flag(step, "target", "unread", r.error); return typed.trim(); }
    if (r.tree.k === "name") return r.tree.name;
    if ((r.tree.k === "index" || r.tree.k === "attr") && !(py && r.tree.k === "attr" && r.tree.name === "length")) { look(step, "target", r.tree, at); return writeValue(r.tree, lang, 0, around(at)); }
    flag(step, "target", "unread", 'This should be a name, like total, or a part of something, like item["count"].');
    return typed.trim();
  }
  function call(step, at) {
    const f = readValue(step.fn ?? ""), a = readList(step.args ?? ""), empty = f.empty || (f.tree && f.tree.k === "hole");
    if (empty) flag(step, "fn", "empty", "Still empty.");
    else if (f.error) flag(step, "fn", "unread", f.error);
    else if (!["name", "attr", "index", "call", "super"].includes(f.tree.k)) { flag(step, "fn", "unread", "This should be the name of something to call, like print or names.append."); f.error = true; }
    if (a.error) flag(step, "args", "unread", a.error);
    const whole = !empty && !f.error ? { k: "call", f: f.tree, args: a.items || [], make: f.tree.make } : null;
    if (whole) look(step, "fn", whole.f.k === "super" ? { k: "call", f: whole.f, args: [] } : whole.f, at);
    if (a.items) for (const x of a.items) look(step, "args", x, at);
    if (whole && a.items) return writeValue(whole, lang, 0, around(at));
    const head = whole ? writeValue(f.tree, lang, 8, around(at)) : empty ? "todo" : String(step.fn).trim();
    const args = a.items ? a.items.map((x) => writeValue(x, lang, 0, around(at))).join(", ") : String(step.args).trim();
    return `${head}(${args})`;
  }

  // ---- JavaScript needs a name declared before it is set. In Python a name
  // set anywhere in a function belongs to the whole function, so a name first
  // set inside a block is declared at the top of its function here.
  function declarations(body, known) {
    const seen = new Set(known), inline = new Set(), hoisted = [];
    (function walk(steps, depth) {
      for (const s of steps) {
        if (s.t === "set" && s.op === "=") {
          const r = readValue(s.target ?? "");
          const n = r.empty || (r.tree && r.tree.k === "hole") ? "todo" : r.tree && r.tree.k === "name" ? r.tree.name : null;
          if (n && !seen.has(n)) { seen.add(n); if (depth === 0) inline.add(s.id); else hoisted.push(n); }
        }
        if (s.t !== "fn" && s.t !== "class") for (const [, arm] of armsOf(s)) walk(arm, depth + 1);
      }
    })(body, 0);
    return { inline, hoisted };
  }

  // ---- steps
  function block(steps, depth, at) {
    for (const s of steps) step(s, depth, at);
    if (py && steps.every((s) => s.t === "note")) out(depth, "pass");      // a comment alone is no block
  }
  function scopeBody(steps, depth, known, at) {
    const scope = py ? null : declarations(steps, known);
    if (scope && scope.hoisted.length) out(depth, `let ${scope.hoisted.join(", ")};`);
    block(steps, depth, { ...at, scope });
  }
  function branch(s, depth, at, word) {
    const cond = value(s, "cond", at, { standIn: py ? "True" : "true" });
    if (py) out(depth, `${word} ${cond}:`, s.id);
    else out(depth, `${word === "if" ? "if" : "} else if"} (${cond}) {`, s.id);
    block(s.then, depth + 1, at);
    if (s.else) {
      if (s.else.length === 1 && s.else[0].t === "if") branch(s.else[0], depth, at, "elif");
      else { out(depth, py ? "else:" : "} else {", s.id); block(s.else, depth + 1, at); }
    }
    if (!py && word === "if") out(depth, "}");
  }
  // A method: a function in a class. Python names the object it belongs to first; JavaScript calls it this and does not name it.
  function method(s, depth, cls) {
    const setup = isSetup(s), params = names(s, "params", (typed, i) => i === 0 && /^(self|this)$/.test(typed));
    const typed = setup ? "" : String(s.name ?? "").trim(), same = METHODS_HERE.find(([a, b, many]) => (typed === a || typed === b) && params.length === many);
    const n = setup ? (py ? "__init__" : "constructor") : same ? same[py ? 0 : 1] : name(s, "name"), at = { cls, setup, loop: false, errors: new Set() };
    out(depth, py ? `def ${n}(${["self", ...params].join(", ")}):` : `${n}(${params.join(", ")}) {`, s.id);
    // whatever is made from another class has to make that ready first
    const first = s.body.find((one) => one.t !== "note"), wants = setup && cls.base.trim();
    if (wants && !s.body.some(isSuper)) { flag(s, "", "empty", "The class it is made from has to be made ready first. Add a call to super here."); out(depth + 1, py ? "super().__init__()" : "super();", s.id); }
    else if (wants && !isSuper(first)) flag(s, "", "unread", "The call to super has to come first here.");
    scopeBody(s.body, depth + 1, params, at);
    if (!py) out(depth, "}");
  }
  function step(s, depth, at) {
    switch (s.t) {
      case "fn": {
        const n = name(s, "name"), params = names(s, "params");
        out(depth, py ? `def ${n}(${params.join(", ")}):` : `function ${n}(${params.join(", ")}) {`, s.id);
        scopeBody(s.body, depth + 1, params, { cls: null, setup: false, loop: false, errors: new Set() });
        if (!py) out(depth, "}");
        break;
      }
      case "class": {
        const n = name(s, "name"), r = readValue(s.base ?? "");
        if (r.error || (r.tree && !["name", "attr"].includes(r.tree.k))) flag(s, "base", "unread", "This should be the name of a class, or empty.");
        const base = r.tree ? writeValue(r.tree, lang, 0, around(at)) : String(s.base ?? "").trim();
        out(depth, py ? `class ${n}${base ? `(${base})` : ""}:` : `class ${n}${base ? ` extends ${base}` : ""} {`, s.id);
        for (const one of s.body) if (one.t === "fn") method(one, depth + 1, s); else if (one.t === "note") step(one, depth + 1, at);
        if (py && !s.body.some((one) => one.t === "fn")) out(depth + 1, "pass");
        if (!py) out(depth, "}");
        break;
      }
      case "set": {
        const to = target(s, at), v = value(s, "value", at), op = SET_OPS.includes(s.op) ? s.op : "=";
        const declare = !py && at.scope && at.scope.inline.has(s.id);
        out(depth, `${declare ? "let " : ""}${to} ${op} ${v}${end}`, s.id);
        break;
      }
      case "call": out(depth, call(s, at) + end, s.id); break;
      case "if": branch(s, depth, at, "if"); break;
      case "loop": {
        let head;
        if (s.kind === "while") {
          const cond = value(s, "cond", at, { standIn: py ? "False" : "false" });
          head = py ? `while ${cond}:` : `while (${cond}) {`;
        } else if (s.kind === "times") {
          const count = value(s, "count", at, { standIn: "0", min: 5 }), i = name(s, "item", { optional: true }) || "_";
          head = py ? `for ${i} in range(${count}):` : `for (let ${i} = 0; ${i} < ${count}; ${i}++) {`;
        } else {
          const item = name(s, "item"), list = value(s, "list", at, { standIn: "[]" });
          head = py ? `for ${item} in ${list}:` : `for (let ${item} of ${list}) {`;
        }
        out(depth, head, s.id);
        block(s.body, depth + 1, { ...at, loop: true });
        if (!py) out(depth, "}");
        break;
      }
      case "jump": {
        const word = s.how === "next" ? "continue" : "break";
        if (at.loop) out(depth, word + end, s.id);
        else { flag(s, "how", "unread", "This only means something inside a loop."); out(depth, py ? "pass" : `// ${word}`, s.id); }
        break;
      }
      case "ret": { const v = value(s, "value", at, { optional: true }); out(depth, `return${v ? " " + v : ""}${end}`, s.id); break; }
      case "try": {
        const caught = name(s, "error", { optional: true }), only = String(s.only ?? "").trim(), r = readValue(only), known = !only || classes.has(only) || /^(Exception|Error)$/.test(only);
        if (r.error || (r.tree && !["name", "attr"].includes(r.tree.k))) flag(s, "only", "unread", "This should be the name of a class of errors, or empty.");
        else if (!known) flag(s, "only", "unread", `JavaScript has no ${only}. Make a class of your own for these errors, from Exception, or leave this empty to catch every error.`);
        const kind = r.tree ? writeValue(r.tree, lang, 0, around(at)) : only, every = !only || (/^(Exception|Error)$/.test(only) && !classes.has(only)), e = caught || (every ? "" : "error");
        out(depth, py ? "try:" : "try {", s.id);
        block(s.body, depth + 1, at);
        out(depth, py ? `except ${kind || "Exception"}${caught ? ` as ${caught}` : ""}:` : `} catch ${e ? `(${e}) ` : ""}{`, s.id);
        if (!py && !every) out(depth + 1, `if (!(${e} instanceof ${kind})) throw ${e};`, s.id);      // JavaScript catches them all: the others go on
        block(s.rescue, depth + 1, caught ? { ...at, errors: new Set([...at.errors, caught]) } : at);
        if (s.finally) { out(depth, py ? "finally:" : "} finally {", s.id); block(s.finally, depth + 1, at); }
        if (!py) out(depth, "}");
        break;
      }
      case "raise": {
        const word = py ? "raise" : "throw", kind = py ? "Exception" : "new Error", r = readValue(s.value ?? ""), v = value(s, "value", at, { standIn: `${kind}()` });
        // an error is raised as it is; anything else is what a new error says
        const t = r.tree, error = !t || t.k === "hole" || (t.k === "name" && (at.errors.has(t.name) || classes.has(t.name))) || (t.k === "call" && (t.make || (t.f.k === "name" && (classes.has(t.f.name) || /^(Exception|Error)$/.test(t.f.name)))));
        out(depth, `${word} ${error ? (t && t.k === "hole" ? `${kind}()` : v) : `${kind}(${v})`}${end}`, s.id);
        break;
      }
      case "import": bring(s, depth); break;
      case "note": {
        const text = String(s.text ?? "");
        if (!text.trim()) flag(s, "text", "empty", "Still empty.");
        for (const line of text.split("\n")) out(depth, `${py ? "#" : "//"} ${line}`.trimEnd(), s.id);
        break;
      }
    }
  }
  // An import. A few modules are always there in JavaScript, under another name; the others are written alike.
  function bring(s, depth) {
    const typed = s.module.trim(), wanted = names(s, "names"), as = name(s, "as", { optional: true });
    if (!typed) { flag(s, "module", "empty", "Still empty."); out(depth, `${py ? "#" : "//"} import`, s.id); return; }
    if (!typed.split(".").every(isName)) flag(s, "module", "unread", "A module has a plain name, like math or json.");
    if (py) { out(depth, wanted.length ? `from ${typed} import ${wanted.join(", ")}` : `import ${typed}${as && as !== typed ? ` as ${as}` : ""}`, s.id); return; }
    if (!isModule(typed)) { out(depth, `import ${wanted.length ? `{ ${wanted.join(", ")} }` : as || plain(typed.split(".").pop())} from ${JSON.stringify(typed)};`, s.id); return; }
    const { js, made } = MODULES[typed], [ready, built] = [wanted.filter((n) => !Object.hasOwn(made, n)), wanted.filter((n) => Object.hasOwn(made, n))];
    if (!wanted.length) out(depth, `// ${typed} is always there in JavaScript, as ${js}`, s.id);
    if (ready.length) out(depth, `const { ${ready.map((n) => { const there = memberInScript(typed, n); return there === n ? n : `${there}: ${n}`; }).join(", ")} } = ${js};`, s.id);
    for (const n of built) out(depth, `const ${n} = ${made[n][2]};`, s.id);
  }

  if (program.body.length) scopeBody(program.body, 0, [], { cls: null, setup: false, loop: false, errors: new Set() });
  if (py && lines[lines.length - 1] === "pass" && ids[ids.length - 1] === null) { lines.pop(); ids.pop(); }      // a program may be nothing but notes
  return { code: lines.length ? lines.join("\n") + "\n" : "", lines, ids, problems };
}
// Methods that the two languages spell differently, by how many values they take: [python, javascript, how many]. Calls to them are translated in expr.js.
const METHODS_HERE = [["append", "push", 1], ["__str__", "toString", 0]];

/** One line that says what a step does, in the words the person typed. */
export function summary(s) {
  const q = (text) => String(text ?? "").trim() || "?";
  switch (s.t) {
    case "fn": return `${isSetup(s) ? "set up" : q(s.name)}(${String(s.params ?? "").trim()})`;
    case "set": return `${q(s.target)} ${s.op} ${q(s.value)}`;
    case "call": return `${q(s.fn)}(${String(s.args ?? "").trim()})`;
    case "if": return `if ${q(s.cond)}`;
    case "loop": return s.kind === "while" ? `while ${q(s.cond)}` : s.kind === "times" ? `repeat ${q(s.count)} times` : `for each ${q(s.item)} in ${q(s.list)}`;
    case "ret": return `return ${String(s.value ?? "").trim()}`.trim();
    case "jump": return s.how === "next" ? "go on with the next round" : "leave the loop";
    case "try": { const e = String(s.only ?? "").trim() || "an error", n = String(s.error ?? "").trim(); return `and catch ${e}${n ? ` as ${n}` : ""}`; }
    case "raise": return `raise ${q(s.value)}`;
    case "class": return `${q(s.name)}${String(s.base ?? "").trim() ? `, made from ${s.base.trim()}` : ""}`;
    case "import": { const n = String(s.names ?? "").trim(), as = String(s.as ?? "").trim(); return n ? `${n} from ${q(s.module)}` : `${q(s.module)}${as ? ` as ${as}` : ""}`; }
    default: return String(s.text ?? "").trim() || "(empty note)";
  }
}

const mk = (t, fields) => ({ ...blankStep(t), ...fields });
// The steps as a program, with ids in reading order.
function numbered(body) {
  let n = 0;
  (function number(steps) { for (const s of steps) { s.id = "n" + ++n; for (const [, arm] of armsOf(s)) number(arm); } })(body);
  return { v: 1, next: n + 1, body };
}
/** A small program to start from: what is the stock worth, and what is running low. */
export function exampleProgram() {
  return numbered([
    mk("note", { text: "What is the stock worth, and what is running low?" }),
    mk("set", { target: "LOW_STOCK", value: "5" }),
    mk("fn", { name: "total_value", params: "items", body: [
      mk("set", { target: "total", value: "0" }),
      mk("loop", { kind: "each", item: "item", list: "items", body: [
        mk("set", { target: "total", op: "+=", value: 'item["price"] * item["count"]' }),
      ] }),
      mk("ret", { value: "total" }),
    ] }),
    mk("fn", { name: "low_stock", params: "items", body: [
      mk("set", { target: "names", value: "[]" }),
      mk("loop", { kind: "each", item: "item", list: "items", body: [
        mk("if", { cond: 'item["count"] < LOW_STOCK', then: [
          mk("call", { fn: "names.append", args: 'item["name"]' }),
        ] }),
      ] }),
      mk("ret", { value: "names" }),
    ] }),
    mk("set", { target: "stock", value: '[{"name": "thread", "price": 2, "count": 12}, {"name": "needles", "price": 3, "count": 4}]' }),
    mk("call", { fn: "print", args: '"Total value:", total_value(stock)' }),
    mk("set", { target: "low", value: "low_stock(stock)" }),
    mk("if", { cond: "len(low) > 0", then: [
      mk("loop", { kind: "each", item: "name", list: "low", body: [
        mk("call", { fn: "print", args: '"Low stock:", name' }),
      ] }),
    ], else: [
      mk("call", { fn: "print", args: '"Stock levels are fine"' }),
    ] }),
  ]);
}
/** Another, with a class, an error of its own, a loop that is left early and an import: things are put on a shelf until it is full. */
export function shelfProgram() {
  return numbered([
    mk("note", { text: "Put things on a shelf until it is full" }),
    mk("import", { module: "math" }),
    mk("class", { name: "Full", base: "Exception", body: [
      mk("note", { text: "An error of our own" }),
    ] }),
    mk("class", { name: "Shelf", body: [
      mk("fn", { setup: true, params: "room", body: [
        mk("set", { target: "self.room", value: "room" }),
        mk("set", { target: "self.things", value: "[]" }),
      ] }),
      mk("fn", { name: "put", params: "thing", body: [
        mk("if", { cond: "len(self.things) >= self.room", then: [
          mk("raise", { value: 'Full("No room for " + thing)' }),
        ] }),
        mk("call", { fn: "self.things.append", args: "thing" }),
      ] }),
    ] }),
    mk("set", { target: "shelf", value: "Shelf(3)" }),
    mk("loop", { kind: "each", item: "thing", list: '["thread", "needles", "buttons", "ribbon"]', body: [
      mk("try", { body: [
        mk("call", { fn: "shelf.put", args: "thing" }),
        mk("call", { fn: "print", args: '"On the shelf:", thing' }),
      ], error: "error", only: "Full", rescue: [
        mk("call", { fn: "print", args: "error" }),
        mk("jump", { how: "break" }),
      ] }),
    ] }),
    mk("call", { fn: "print", args: '"Rows of two:", math.ceil(len(shelf.things) / 2)' }),
  ]);
}
