// Values in the editor, typed or put together from pieces.
// A small expression language that accepts the common spellings of Python and
// JavaScript (and / &&, True / true, == / ===, self / this) and can be written
// back as either. A question mark is a piece that is still missing.
// No DOM. Used by emit.js and pieces.js.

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
const OPS = ["===", "!==", "==", "!=", "<=", ">=", "&&", "||", "<", ">", "+", "-", "*", "/", "%", "!", "(", ")", "[", "]", "{", "}", ",", ".", ":", "?"];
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
// · index {x, i} · attr {x, name} · hole, a piece that is missing
// · self, the object a method belongs to · super, the class that its class is made from
// A call can have `make`: it was written with new, as JavaScript makes an object of a class.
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
      if (isOp("(")) {
        p++;
        if (x.k === "attr" && x.x.k === "super" && (x.name === "__init__" || x.name === "constructor")) x = x.x;      // super().__init__(…) and super(…) are the same thing
        x = { k: "call", f: x, args: list(")") };
      } else if (isOp("[")) { p++; const i = or(); expect("]", "A closing ] is missing."); x = { k: "index", x, i }; }
      else if (isOp(".")) {
        if (x.k === "call" && x.f.k === "super" && !x.args.length) x = x.f;                // and so are super().name and super.name
        x = { k: "attr", x, name: dotted() };
      } else return x;
    }
  }
  function dotted() {
    p++;
    if (p >= toks.length || toks[p].t !== "name") fail("A name should follow the dot.");
    return toks[p++].text;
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
      if (Object.hasOwn(CONSTS, t.text)) { p++; return { k: "const", v: CONSTS[t.text] }; }
      if (t.text === "self" || t.text === "this") { p++; return { k: "self" }; }
      if (t.text === "super") { p++; return { k: "super" }; }
      if (t.text === "new") {                          // new Shelf(3)
        p++;
        const c = toks[p], words = "A class with its brackets should follow new, like new Shelf(3).";
        if (!c || c.t !== "name" || RESERVED.has(c.text)) fail(words);
        p++;
        let f = { k: "name", name: c.text };
        while (isOp(".")) f = { k: "attr", x: f, name: dotted() };
        expect("(", words);
        return { k: "call", f, args: list(")"), make: true };
      }
      if (RESERVED.has(t.text)) fail(`${t.text} is a reserved word, so it cannot be used here.`);
      p++; return { k: "name", name: t.text };
    }
    if (t.text === "?") { p++; return { k: "hole" }; }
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
/** The words and signs of a typed value -> { tokens } | { error, at }. A token: { t: "num" | "str" | "name" | "op", text, at }, and `value` for a text. */
export function readTokens(text) {
  return guarded(() => ({ tokens: tokens(String(text ?? "")) }));
}
/** Every node of a tree, the outer ones first. */
export function nodesOf(tree) {
  const out = [tree];
  for (const v of Object.values(tree)) for (const x of Array.isArray(v) ? v.flat() : [v]) if (x && x.k) out.push(...nodesOf(x));
  return out;
}

// ------------------------------------------------------------------ modules
// What both languages have, each under a name of its own. In Python it is a module that has to be imported; in JavaScript
// it is always there. js: the object that has it there. names: what is spelled differently. made: what JavaScript has to
// put together, as [the words for a call with these values, how tightly they bind, the words for a function that does it].
const some = (many) => `Math.floor(Math.random() * ${many})`, whole = (x) => /^-?\d+$/.test(x);
export const MODULES = {
  math: { js: "Math", names: { pi: "PI", e: "E", fabs: "abs" }, made: {} },
  json: { js: "JSON", names: { loads: "parse", dumps: "stringify" }, made: {} },
  random: { js: "Math", names: {}, made: {
    choice: [(list) => (/^[\w.]+$/.test(list) ? `${list}[${some(`${list}.length`)}]` : `((list) => list[${some("list.length")}])(${list})`), 8, `(list) => list[${some("list.length")}]`],
    randint: [(from, to) => `${from} + ${some(whole(from) && whole(to) ? to - from + 1 : `(${to} - ${from} + 1)`)}`, 5, `(from, to) => from + ${some("(to - from + 1)")}`],
  } },
  time: { js: "Date", names: {}, made: { time: [() => "Date.now() / 1000", 6, "() => Date.now() / 1000"] } },
};
/** Whether it is one of them. */
export const isModule = (name) => Object.hasOwn(MODULES, name);
/** What a member of a module is called in JavaScript. */
export const memberInScript = (module, name) => (Object.hasOwn(MODULES[module].names, name) ? MODULES[module].names[name] : name);
const madeOf = (module, name) => (Object.hasOwn(MODULES[module].made, name) ? MODULES[module].made[name] : null);

// ------------------------------------------------------------------ writing
const LEVEL = { or: 1, and: 2, "==": 4, "!=": 4, "<": 4, ">": 4, "<=": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };
const WORDS = {
  python: { or: "or", and: "and", "==": "==", "!=": "!=", true: "True", false: "False", none: "None" },
  javascript: { or: "||", and: "&&", "==": "===", "!=": "!==", true: "true", false: "false", none: "null" },
};
const isNamed = (n, name) => n.k === "name" && n.name === name;

const NOTHING = { classes: new Set(), modules: new Map(), errors: new Set() };

/**
 * A tree as source text. min: wrap in brackets unless it binds at least this tightly.
 * around: what the program has that is written differently in the two languages:
 *   classes   the names of its classes, which JavaScript calls with new
 *   modules   what was imported, by the name it has here -> its name in MODULES
 *   errors    the names that caught errors have here. What an error says is str(error) in Python and error.message in JavaScript
 */
export function writeValue(tree, lang, min = 0, around = NOTHING) {
  const [text, level] = form(tree, lang, around);
  return level < min ? `(${text})` : text;
}

function form(n, lang, around) {
  const py = lang === "python", { classes, modules, errors } = around, w = (x, min = 0) => writeValue(x, lang, min, around);
  const caught = (x) => x.k === "name" && errors.has(x.name), said = (x) => (!py && caught(x) ? `${x.name}.message` : w(x));
  // a member of a module: [the module, the member's name in Python, the module's name here], or null
  const member = (x) => {
    if (x.k !== "attr" || x.x.k !== "name") return null;
    const key = modules.get(x.x.name) ?? [...modules.values()].find((one) => MODULES[one].js === x.x.name && one !== "random" && !classes.has(x.x.name));
    if (!key) return null;
    return [key, modules.has(x.x.name) ? x.name : Object.entries(MODULES[key].names).find(([, js]) => js === x.name)?.[0] ?? x.name, modules.has(x.x.name) ? x.x.name : [...modules].find(([, one]) => one === key)[0]];
  };
  switch (n.k) {
    case "num": return [n.text, 9];
    case "str": return [JSON.stringify(n.value), 9];
    case "hole": return [WORDS[lang].none, 9];
    case "self": return [py ? "self" : "this", 9];
    case "super": return [py ? "super()" : "super", 9];
    case "name": {
      if (!py && modules.has(n.name)) return [MODULES[modules.get(n.name)].js, 9];
      return [n.name === (py ? "Error" : "Exception") && !classes.has(n.name) ? (py ? "Exception" : "Error") : n.name, 9];
    }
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
    case "attr": {
      const of = member(n);
      if (of) return [py ? `${of[2]}.${of[1]}` : `${MODULES[of[0]].js}.${memberInScript(of[0], of[1])}`, 8];
      if (py && n.name === "message" && caught(n.x)) return [`str(${n.x.name})`, 8];      // error.message
      if (py && n.name === "length") return [`len(${w(n.x)})`, 8];                       // items.length
      return [`${n.x.k === "num" ? `(${n.x.text})` : w(n.x, 8)}.${n.name}`, 8];
    }
    case "call": {
      const args = n.args.map((x) => w(x)).join(", "), f = n.f, one = n.args.length === 1;
      if (f.k === "super") return [`${py ? "super().__init__" : "super"}(${args})`, 8];
      const of = member(f), made = of && !py && madeOf(of[0], of[1]);
      if (made && made[0].length === n.args.length) return [made[0](...n.args.map((x) => w(x, 6))), made[1]];
      const fresh = !py && (n.make || (f.k === "name" && (classes.has(f.name) || f.name === "Exception" || f.name === "Error")));
      // The few built-ins that are spelled differently are translated.
      if (py) {
        if (f.k === "attr" && f.name === "log" && isNamed(f.x, "console")) return [`print(${args})`, 8];
        if (isNamed(f, "String") && one) return [`str(${args})`, 8];
        if (f.k === "attr" && f.name === "push" && one) return [`${w(f.x, 8)}.append(${args})`, 8];
      } else {
        if (isNamed(f, "print") || (f.k === "attr" && f.name === "log" && isNamed(f.x, "console"))) return [`console.log(${n.args.map(said).join(", ")})`, 8];
        if (isNamed(f, "len") && one) return [`${w(n.args[0], 8)}.length`, 8];
        if ((isNamed(f, "str") || isNamed(f, "String")) && one) return [caught(n.args[0]) ? said(n.args[0]) : `String(${args})`, 8];
        if (f.k === "attr" && f.name === "append" && one) return [`${w(f.x, 8)}.push(${args})`, 8];
      }
      const head = f.k === "attr" && !of ? `${w(f.x, 8)}.${f.name}` : w(f, 8);
      return [`${fresh ? "new " : ""}${head}(${args})`, 8];
    }
  }
  throw new Error("unknown value node " + n.k);
}
