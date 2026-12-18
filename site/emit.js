// The editor's program -> source code, as Python or as JavaScript.
// No DOM. A program is { v: 1, next, body: [step, ...] }, and a step is one of
//   fn   { name, params, body }            set  { target, op, value }
//   call { fn, args }                      if   { cond, then, else (null or steps) }
//   loop { kind: each | while | times, item, list, cond, count, body }
//   ret  { value }                         note { text }
// each with an id. Text fields hold what the person typed.
import { readValue, readList, writeValue, isName, tidyName } from "./expr.js";

export const STEP_KINDS = ["fn", "set", "call", "if", "loop", "ret", "note"];
export const SET_OPS = ["=", "+=", "-=", "*="];

/** A new, empty step of the given kind. */
export function blankStep(t) {
  switch (t) {
    case "fn": return { t, name: "", params: "", body: [] };
    case "set": return { t, target: "", op: "=", value: "" };
    case "call": return { t, fn: "", args: "" };
    case "if": return { t, cond: "", then: [], else: null };
    case "loop": return { t, kind: "each", item: "", list: "", cond: "", count: "", body: [] };
    case "ret": return { t, value: "" };
    default: return { t: "note", text: "" };
  }
}
/** The lists of steps directly under a step, with the key each is known by. */
export function armsOf(step) {
  if (step.t === "fn" || step.t === "loop") return [["body", step.body]];
  if (step.t === "if") return step.else ? [["then", step.then], ["else", step.else]] : [["then", step.then]];
  return [];
}

/**
 * Write the program out.
 * Returns { code, lines, ids, problems }:
 *   ids[i]    the step that line i was written for, or null
 *   problems  [{ id, field, kind: "empty" | "unread", message }]
 * A field left empty is written as a stand-in (todo, None) so the code still
 * runs; a field that cannot be read is written as typed.
 */
export function writeProgram(program, lang) {
  const py = lang === "python", lines = [], ids = [], problems = [];
  const pad = (depth) => (py ? "    " : "  ").repeat(depth);
  const out = (depth, text, id = null) => { lines.push(pad(depth) + text); ids.push(id); };
  const flag = (step, field, kind, message) => { problems.push({ id: step.id, field, kind, message }); };
  const nothing = py ? "None" : "null";

  // ---- fields
  function value(step, field, { optional = false, standIn = nothing, min = 0 } = {}) {
    const typed = step[field] ?? "", r = readValue(typed);
    if (r.empty) { if (optional) return ""; flag(step, field, "empty", "Still empty."); return standIn; }
    if (r.error) { flag(step, field, "unread", r.error); return typed.trim(); }
    return writeValue(r.tree, lang, min);
  }
  function name(step, field, { optional = false } = {}) {
    const typed = String(step[field] ?? "").trim();
    if (!typed) { if (optional) return ""; flag(step, field, "empty", "Still empty."); return "todo"; }
    if (isName(typed)) return typed;
    const tidy = tidyName(typed) || "todo";
    flag(step, field, "unread", `A name uses letters, digits and _ and cannot be a reserved word. Written as ${tidy}.`);
    return tidy;
  }
  function names(step, field) {
    const out = [];
    for (const part of String(step[field] ?? "").split(",")) {
      const typed = part.trim();
      if (!typed) continue;
      if (isName(typed)) out.push(typed);
      else { const tidy = tidyName(typed) || "todo"; flag(step, field, "unread", `${typed} is not a usable name. Written as ${tidy}.`); out.push(tidy); }
    }
    return out;
  }
  // What a set step writes to: a name, or a part of something (item["count"], box.width).
  function target(step) {
    const typed = step.target ?? "", r = readValue(typed);
    if (r.empty) { flag(step, "target", "empty", "Still empty."); return { text: "todo", plain: "todo" }; }
    if (r.error) { flag(step, "target", "unread", r.error); return { text: typed.trim(), plain: null }; }
    if (r.tree.k === "name") return { text: r.tree.name, plain: r.tree.name };
    if ((r.tree.k === "index" || r.tree.k === "attr") && !(py && r.tree.k === "attr" && r.tree.name === "length")) return { text: writeValue(r.tree, lang), plain: null };
    flag(step, "target", "unread", 'This should be a name, like total, or a part of something, like item["count"].');
    return { text: typed.trim(), plain: null };
  }
  function call(step) {
    const f = readValue(step.fn ?? ""), a = readList(step.args ?? "");
    if (f.empty) flag(step, "fn", "empty", "Still empty.");
    else if (f.error) flag(step, "fn", "unread", f.error);
    else if (!["name", "attr", "index", "call"].includes(f.tree.k)) { flag(step, "fn", "unread", "This should be the name of something to call, like print or names.append."); f.error = true; }
    if (a.error) flag(step, "args", "unread", a.error);
    if (f.tree && !f.error && a.items) return writeValue({ k: "call", f: f.tree, args: a.items }, lang);
    const head = f.tree && !f.error ? writeValue(f.tree, lang, 8) : f.empty ? "todo" : String(step.fn).trim();
    const args = a.items ? a.items.map((x) => writeValue(x, lang)).join(", ") : String(step.args).trim();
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
          const n = r.empty ? "todo" : r.tree && r.tree.k === "name" ? r.tree.name : null;
          if (n && !seen.has(n)) { seen.add(n); if (depth === 0) inline.add(s.id); else hoisted.push(n); }
        }
        if (s.t !== "fn") for (const [, arm] of armsOf(s)) walk(arm, depth + 1);
      }
    })(body, 0);
    return { inline, hoisted };
  }

  // ---- steps
  function block(steps, depth, scope) {
    if (!steps.length) { if (py) out(depth, "pass"); return; }
    for (const s of steps) step(s, depth, scope);
  }
  function scopeBody(steps, depth, known) {
    const scope = py ? null : declarations(steps, known);
    if (scope && scope.hoisted.length) out(depth, `let ${scope.hoisted.join(", ")};`);
    block(steps, depth, scope);
  }
  function branch(s, depth, scope, word) {
    const cond = value(s, "cond", { standIn: py ? "True" : "true" });
    if (py) out(depth, `${word} ${cond}:`, s.id);
    else out(depth, `${word === "if" ? "if" : "} else if"} (${cond}) {`, s.id);
    block(s.then, depth + 1, scope);
    if (s.else) {
      if (s.else.length === 1 && s.else[0].t === "if") branch(s.else[0], depth, scope, "elif");
      else { out(depth, py ? "else:" : "} else {", s.id); block(s.else, depth + 1, scope); }
    }
    if (!py && word === "if") out(depth, "}");
  }
  function step(s, depth, scope) {
    switch (s.t) {
      case "fn": {
        const n = name(s, "name"), params = names(s, "params");
        out(depth, py ? `def ${n}(${params.join(", ")}):` : `function ${n}(${params.join(", ")}) {`, s.id);
        if (py) { if (!s.body.length) out(depth + 1, "pass"); else scopeBody(s.body, depth + 1, params); }
        else { scopeBody(s.body, depth + 1, params); out(depth, "}"); }
        break;
      }
      case "set": {
        const to = target(s), v = value(s, "value"), op = SET_OPS.includes(s.op) ? s.op : "=";
        const declare = !py && scope && scope.inline.has(s.id);
        out(depth, `${declare ? "let " : ""}${to.text} ${op} ${v}${py ? "" : ";"}`, s.id);
        break;
      }
      case "call": out(depth, call(s) + (py ? "" : ";"), s.id); break;
      case "if": branch(s, depth, scope, "if"); break;
      case "loop": {
        let head;
        if (s.kind === "while") {
          const cond = value(s, "cond", { standIn: py ? "False" : "false" });
          head = py ? `while ${cond}:` : `while (${cond}) {`;
        } else if (s.kind === "times") {
          const count = value(s, "count", { standIn: "0", min: 5 }), i = name(s, "item", { optional: true }) || "_";
          head = py ? `for ${i} in range(${count}):` : `for (let ${i} = 0; ${i} < ${count}; ${i}++) {`;
        } else {
          const item = name(s, "item"), list = value(s, "list", { standIn: "[]" });
          head = py ? `for ${item} in ${list}:` : `for (let ${item} of ${list}) {`;
        }
        out(depth, head, s.id);
        block(s.body, depth + 1, scope);
        if (!py) out(depth, "}");
        break;
      }
      case "ret": { const v = value(s, "value", { optional: true }); out(depth, `return${v ? " " + v : ""}${py ? "" : ";"}`, s.id); break; }
      case "note": {
        const text = String(s.text ?? "");
        if (!text.trim()) flag(s, "text", "empty", "Still empty.");
        for (const line of text.split("\n")) out(depth, `${py ? "#" : "//"} ${line}`.trimEnd(), s.id);
        break;
      }
    }
  }

  if (program.body.length) scopeBody(program.body, 0, []);
  return { code: lines.length ? lines.join("\n") + "\n" : "", lines, ids, problems };
}

/** One line that says what a step does, in the words the person typed. */
export function summary(s) {
  const q = (text) => String(text ?? "").trim() || "?";
  switch (s.t) {
    case "fn": return `${q(s.name)}(${String(s.params ?? "").trim()})`;
    case "set": return `${q(s.target)} ${s.op} ${q(s.value)}`;
    case "call": return `${q(s.fn)}(${String(s.args ?? "").trim()})`;
    case "if": return `if ${q(s.cond)}`;
    case "loop": return s.kind === "while" ? `while ${q(s.cond)}` : s.kind === "times" ? `repeat ${q(s.count)} times` : `for each ${q(s.item)} in ${q(s.list)}`;
    case "ret": return `return ${String(s.value ?? "").trim()}`.trim();
    default: return String(s.text ?? "").trim() || "(empty note)";
  }
}

/** A small program to start from: what is the stock worth, and what is running low. */
export function exampleProgram() {
  const mk = (t, fields) => ({ ...blankStep(t), ...fields });
  const body = [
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
  ];
  let n = 0;                                 // ids in reading order
  (function number(steps) { for (const s of steps) { s.id = "n" + ++n; for (const [, arm] of armsOf(s)) number(arm); } })(body);
  return { v: 1, next: n + 1, body };
}
