// Values typed into the editor.
// A small expression language that accepts the common spellings of Python and
// JavaScript (and / &&, True / true, == / ===) and can be written back as either.
// No DOM. Used by emit.js.

const RESERVED = new Set((
  "and or not in is if elif else for while def class return yield import from as pass break continue " +
  "raise try except finally with lambda global nonlocal assert del async await True False None " +
  "function var let const new this typeof instanceof void delete switch case default do throw catch " +
  "extends super static export enum debugger true false null undefined"
).split(" "));

/** A name both languages accept. */
export const isName = (s) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(s) && !RESERVED.has(s);

/** The nearest usable name to what was typed, for writing code that still runs. */
export function tidyName(s) {
  let out = String(s).trim().replace(/[^A-Za-z0-9_]+/g, "_").replace(/^_+|_+$/g, "");
  if (!out) return "";
  if (/^[0-9]/.test(out)) out = "_" + out;
  if (RESERVED.has(out)) out += "_";
  return out;
}

// ------------------------------------------------------------------ reading
const OPS = ["===", "!==", "==", "!=", "<=", ">=", "&&", "||", "<", ">", "+", "-", "*", "/", "%", "!", "(", ")", "[", "]", "{", "}", ",", ".", ":"];
const ESCAPES = { n: "\n", t: "\t", r: "\r", 0: "\0" };
const CONSTS = { True: "true", true: "true", False: "false", false: "false", None: "none", null: "none" };
const COMPARE = { "==": "==", "===": "==", "!=": "!=", "!==": "!=", "<": "<", ">": ">", "<=": "<=", ">=": ">=" };

function problem(message, at) { const e = new Error(message); e.at = at; e.typed = true; return e; }

function tokens(text) {
  const out = [];
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (/\s/.test(c)) { i++; continue; }
    const num = /^(\d+(\.\d+)?|\.\d+)/.exec(text.slice(i));
    if (num) { out.push({ t: "num", text: num[0], at: i }); i += num[0].length; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1, value = "";
      for (; j < text.length && text[j] !== c; j++) {
        if (text[j] === "\\" && j + 1 < text.length) { j++; value += ESCAPES[text[j]] ?? text[j]; } else value += text[j];
      }
      if (j >= text.length) throw problem("This text needs a closing quote.", i);
      out.push({ t: "str", value, text: text.slice(i, j + 1), at: i });
      i = j + 1; continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i));
    if (word) { out.push({ t: "name", text: word[0], at: i }); i += word[0].length; continue; }
    const op = OPS.find((o) => text.startsWith(o, i));
    if (!op) throw problem(c === "=" ? "Use == to compare two things." : `The character ${c} cannot be used here.`, i);
    out.push({ t: "op", text: op, at: i }); i += op.length;
  }
  return out;
}

// Tree nodes: num {text} · str {value} · name {name} · const {v} · list {items}
// · dict {pairs} · paren {x} · neg {x} · not {x} · bin {op, l, r} · call {f, args}
// · index {x, i} · attr {x, name}
function reader(text) {
  const toks = tokens(text);
  let p = 0;
  const isOp = (s) => p < toks.length && toks[p].t === "op" && toks[p].text === s;
  const isWord = (s) => p < toks.length && toks[p].t === "name" && toks[p].text === s;
  const fail = (message) => { throw problem(message, p < toks.length ? toks[p].at : text.length); };
  const expect = (s, message) => { if (!isOp(s)) fail(message); p++; };

  function or() { let l = and(); while (isWord("or") || isOp("||")) { p++; l = { k: "bin", op: "or", l, r: and() }; } return l; }
  function and() { let l = not(); while (isWord("and") || isOp("&&")) { p++; l = { k: "bin", op: "and", l, r: not() }; } return l; }
  function not() { if (isWord("not")) { p++; return { k: "not", x: not() }; } return compare(); }
  function compare() {
    let l = add();
    while (p < toks.length && toks[p].t === "op" && toks[p].text in COMPARE) { const op = COMPARE[toks[p++].text]; l = { k: "bin", op, l, r: add() }; }
    return l;
  }
  function add() { let l = mul(); while (isOp("+") || isOp("-")) { const op = toks[p++].text; l = { k: "bin", op, l, r: mul() }; } return l; }
  function mul() { let l = unary(); while (isOp("*") || isOp("/") || isOp("%")) { const op = toks[p++].text; l = { k: "bin", op, l, r: unary() }; } return l; }
  function unary() {
    if (isOp("-")) { p++; return { k: "neg", x: unary() }; }
    if (isOp("!")) { p++; return { k: "not", x: unary() }; }
    return postfix();
  }
  function postfix() {
    let x = atom();
    for (;;) {
      if (isOp("(")) { p++; x = { k: "call", f: x, args: list(")") }; }
      else if (isOp("[")) { p++; const i = or(); expect("]", "A closing ] is missing."); x = { k: "index", x, i }; }
      else if (isOp(".")) {
        p++;
        if (p >= toks.length || toks[p].t !== "name") fail("A name should follow the dot.");
        x = { k: "attr", x, name: toks[p++].text };
      } else return x;
    }
  }
  function list(close) {          // values separated by commas, up to the closing bracket
    const items = [];
    if (isOp(close)) { p++; return items; }
    for (;;) {
      items.push(or());
      if (isOp(",")) { p++; if (isOp(close)) { p++; return items; } continue; }
      expect(close, `A closing ${close} is missing.`);
      return items;
    }
  }
  function pairs() {
    const out = [];
    if (isOp("}")) { p++; return out; }
    for (;;) {
      const t = toks[p];
      if (!t || (t.t !== "str" && t.t !== "num")) fail('Put each key in quotes, like "price": 2.');
      p++;
      expect(":", "A : should follow the key.");
      out.push([t.t === "str" ? { k: "str", value: t.value } : { k: "num", text: t.text }, or()]);
      if (isOp(",")) { p++; if (isOp("}")) { p++; return out; } continue; }
      expect("}", "A closing } is missing.");
      return out;
    }
  }
  function atom() {
    const t = toks[p];
    if (!t) fail("Something is missing at the end.");
    if (t.t === "num") { p++; return { k: "num", text: t.text }; }
    if (t.t === "str") { p++; return { k: "str", value: t.value }; }
    if (t.t === "name") {
      if (t.text in CONSTS) { p++; return { k: "const", v: CONSTS[t.text] }; }
      if (RESERVED.has(t.text)) fail(`${t.text} is a reserved word, so it cannot be used here.`);
      p++; return { k: "name", name: t.text };
    }
    if (t.text === "(") { p++; const x = or(); expect(")", "A closing ) is missing."); return { k: "paren", x }; }
    if (t.text === "[") { p++; return { k: "list", items: list("]") }; }
    if (t.text === "{") { p++; return { k: "dict", pairs: pairs() }; }
    fail(`I can't read ${t.text} here.`);
  }
  return {
    value() { const x = or(); if (p < toks.length) fail(`I can't read ${toks[p].text} here.`); return x; },
    values() {
      const items = [];
      if (!toks.length) return items;
      for (;;) {
        items.push(or());
        if (p >= toks.length) return items;
        if (!isOp(",")) fail(`I can't read ${toks[p].text} here. Separate values with commas.`);
        p++;
        if (p >= toks.length) return items;
      }
    },
  };
}

const guarded = (fn) => { try { return fn(); } catch (e) { if (!e.typed) throw e; return { error: e.message, at: e.at }; } };

/** One typed value -> { tree } | { empty: true } | { error, at }. */
export function readValue(text) {
  const s = String(text ?? "");
  if (!s.trim()) return { empty: true };
  return guarded(() => ({ tree: reader(s).value() }));
}
/** Values separated by commas -> { items } | { error, at }. Empty text is no values. */
export function readList(text) {
  return guarded(() => ({ items: reader(String(text ?? "")).values() }));
}

// ------------------------------------------------------------------ writing
const LEVEL = { or: 1, and: 2, "==": 4, "!=": 4, "<": 4, ">": 4, "<=": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };
const WORDS = {
  python: { or: "or", and: "and", "==": "==", "!=": "!=", true: "True", false: "False", none: "None" },
  javascript: { or: "||", and: "&&", "==": "===", "!=": "!==", true: "true", false: "false", none: "null" },
};
const isNamed = (n, name) => n.k === "name" && n.name === name;

/** A tree as source text. min: wrap in brackets unless it binds at least this tightly. */
export function writeValue(tree, lang, min = 0) {
  const [text, level] = form(tree, lang);
  return level < min ? `(${text})` : text;
}

function form(n, lang) {
  const py = lang === "python", w = (x, min = 0) => writeValue(x, lang, min);
  switch (n.k) {
    case "num": return [n.text, 9];
    case "str": return [JSON.stringify(n.value), 9];
    case "name": return [n.name, 9];
    case "const": return [WORDS[lang][n.v], 9];
    case "list": return [`[${n.items.map((x) => w(x)).join(", ")}]`, 9];
    case "dict": return [`{${n.pairs.map(([key, x]) => `${w(key)}: ${w(x)}`).join(", ")}}`, 9];
    case "paren": return [`(${w(n.x)})`, 9];
    case "neg": return ["-" + w(n.x, 8), 7];
    case "not": return py ? ["not " + w(n.x, 3), 3] : ["!" + w(n.x, 7), 7];
    case "bin": {
      const level = LEVEL[n.op], compare = level === 4;       // a comparison inside a comparison is always bracketed
      return [`${w(n.l, compare ? level + 1 : level)} ${WORDS[lang][n.op] ?? n.op} ${w(n.r, level + 1)}`, level];
    }
    case "index": return [`${w(n.x, 8)}[${w(n.i)}]`, 8];
    case "attr":
      if (py && n.name === "length") return [`len(${w(n.x)})`, 8];                       // items.length
      return [`${n.x.k === "num" ? `(${n.x.text})` : w(n.x, 8)}.${n.name}`, 8];
    case "call": {
      const args = n.args.map((x) => w(x)).join(", "), f = n.f, one = n.args.length === 1;
      // The few built-ins that are spelled differently are translated.
      if (py) {
        if (f.k === "attr" && f.name === "log" && isNamed(f.x, "console")) return [`print(${args})`, 8];
        if (isNamed(f, "String") && one) return [`str(${args})`, 8];
        if (f.k === "attr" && f.name === "push" && one) return [`${w(f.x, 8)}.append(${args})`, 8];
      } else {
        if (isNamed(f, "print")) return [`console.log(${args})`, 8];
        if (isNamed(f, "len") && one) return [`${w(n.args[0], 8)}.length`, 8];
        if (isNamed(f, "str") && one) return [`String(${args})`, 8];
        if (f.k === "attr" && f.name === "append" && one) return [`${w(f.x, 8)}.push(${args})`, 8];
      }
      const head = f.k === "attr" ? `${w(f.x, 8)}.${f.name}` : w(f, 8);
      return [`${head}(${args})`, 8];
    }
  }
  throw new Error("unknown value node " + n.k);
}
