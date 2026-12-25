// A value as the pieces it is drawn with, and what can be done with them.
//
// In a program of the editor a value is text, such as price * count. Here it is taken apart into the pieces that Look
// inside draws: a name, a number, a text, a word, a sign. And pieces are put in, changed and taken away, so that a value
// can be built without typing it. What is still to come is a piece as well, a hole, written as a question mark. Every
// change leaves a value that can be read, whatever was done before: where something is missing there is a hole.
//
// No DOM. builder.js shows the pieces and offers the choices; expr.js reads and writes the values.
import { isModule, isName, nodesOf, readList, readTokens, readValue } from "./expr.js";
import { armsOf, isSetup } from "./emit.js";

/** The signs and words that go between two values, as they are written, and what each is called. */
export const SIGNS = [["+", "add"], ["-", "take away"], ["*", "times"], ["/", "divided by"], ["%", "what is left after dividing by"], ["==", "is the same as"], ["!=", "is not the same as"], ["<", "is less than"], [">", "is more than"], ["<=", "is at most"], [">=", "is at least"], ["and", "and"], ["or", "or"]];
const SAME = { "===": "==", "!==": "!=", "&&": "and", "||": "or", "!": "not", true: "True", false: "False", null: "None", this: "self" };      // how a piece is drawn: as Python has it, like the pattern
const LOGIC = new Set(["and", "or"]), CONSTANT = new Set(["True", "False", "None"]);

// ------------------------------------------------------------------ taking apart
/**
 * The pieces of a value: { pieces, error }. `list`: it may be several values with commas between them, or none.
 * A piece is { kind, role, src, text, inside, pair, what }:
 *   kind    how it is drawn: name, word, number, text, sign, as in inside.js, or hole
 *   role    what it does:
 *             value  a name, a number, a text, True      hole   something is missing here
 *             sum    a sign between two values           turn   not, or a minus before a value
 *             part   .name after a value                 make   the word new
 *             open, close  brackets, `what` they are: brackets round a value, a list, a dict, a call, an index; `pair` is the other one
 *             comma, colon, and key, the text before a colon in a dict
 *   src     how it is written, and `text`, how it is drawn
 *   inside  the number of the bracket it is in, or -1
 * If something was typed that cannot be read there are no pieces, and `error` says why. Values that only stop too early are given their holes.
 */
export function piecesOf(typed, { list = false } = {}) {
  const text = String(typed ?? "");
  if (!text.trim()) return { pieces: list ? [] : [HOLE], error: null };
  const { tokens, error } = readTokens(text), read = list ? readList : readValue;
  if (error) return { pieces: [], error };
  const whole = read(text), pieces = sorted(tokens);
  if (!whole.error) return { pieces, error: null };
  const mended = sorted(readTokens(joined(withHoles(pieces))).tokens);
  return read(joined(mended)).error ? { pieces: [], error: whole.error } : { pieces: mended, error: null };
}
const HOLE = { kind: "hole", role: "hole", src: "?", text: "?", inside: -1 };

// Words and signs, each with what it does in its place. `want`: a value should come here, and not a sign that goes on from one.
function sorted(tokens) {
  const out = [], open = [];
  let want = true, key = false;
  for (let i = 0; i < tokens.length; i++) {
    const { t, text: src, value } = tokens[i], text = t === "str" ? JSON.stringify(value) : Object.hasOwn(SAME, src) ? SAME[src] : src, inside = open.length ? open[open.length - 1] : -1, put = (kind, role, more) => out.push({ kind, role, src, text, inside, ...more });
    if (t === "num" || t === "str") { put(t === "num" ? "number" : "text", key ? "key" : "value"); want = key = false; continue; }
    if (t === "name") {
      if (LOGIC.has(text)) { put("word", "sum"); want = true; } else if (text === "not") put("word", "turn"); else if (text === "new") put("word", "make");
      else { put(CONSTANT.has(text) ? "word" : "name", "value"); want = false; }
      continue;
    }
    if (src === "?") { put("hole", "hole"); want = key = false; } else if ("([{".includes(src)) {
      put("sign", "open", { what: src === "{" ? "dict" : src === "(" ? (want ? "brackets" : "call") : want ? "list" : "index", pair: -1 });
      open.push(out.length - 1); want = true; key = src === "{";
    } else if (")]}".includes(src)) {
      const from = open.pop() ?? -1, first = out[from];
      out.push({ kind: "sign", role: "close", src, text, inside: first ? first.inside : -1, what: first ? first.what : "", pair: from });
      if (first) first.pair = out.length - 1;
      want = key = false;
    } else if (src === ",") { put("sign", "comma"); want = true; key = out[inside]?.what === "dict"; } else if (src === ":") { put("sign", "colon"); want = true; key = false; } else if (src === ".") {
      const next = tokens[i + 1], name = next && next.t === "name" ? next.text : "";
      out.push({ kind: "name", role: "part", src: "." + name, text: "." + name, inside }); if (name) i++;
      want = false;
    } else if (want && (src === "-" || text === "not")) put(text === "not" ? "word" : "sign", "turn");
    else { put("sign", "sum"); want = true; }
  }
  return out;
}
// The same with a hole wherever a value is missing, and with the brackets closed that were left open.
function withHoles(pieces) {
  const out = [], open = [];
  let want = true;
  const fill = () => { if (want) out.push({ ...HOLE }); want = false; };
  for (const p of pieces) {
    const empty = p.role === "close" && out[out.length - 1]?.role === "open" && p.what !== "brackets" && p.what !== "index", trails = p.role === "close" && out[out.length - 1]?.role === "comma";
    if (["sum", "comma", "colon", "part"].includes(p.role) || (p.role === "close" && !empty && !trails)) fill();
    out.push(p);
    if (p.role === "open") open.push({ "(": ")", "[": "]", "{": "}" }[p.src]); else if (p.role === "close") open.pop();
    want = ["sum", "turn", "make", "comma", "colon"].includes(p.role) || (p.role === "open" && p.what !== "dict");
  }
  if (out.length && out[out.length - 1].role === "open" && out[out.length - 1].what !== "brackets" && out[out.length - 1].what !== "index") want = false;
  fill();
  while (open.length) out.push({ kind: "sign", role: "close", src: open[open.length - 1], text: open.pop() });
  return out;
}

/** The pieces as text, with the spaces where one would type them. */
export function joined(pieces) {
  let out = "";
  pieces.forEach((p, i) => {
    const last = pieces[i - 1];
    const tight = !last || last.role === "open" || (last.role === "turn" && last.src !== "not") || ["close", "comma", "colon", "part"].includes(p.role) || (p.role === "open" && ["call", "index"].includes(p.what));
    out += (tight ? "" : " ") + p.src;
  });
  return out;
}

// ------------------------------------------------------------------ finding one's way
// The last piece of what begins at i: of a bracket, the one that closes it.
const endOf = (pieces, i) => (pieces[i] && pieces[i].role === "open" ? pieces[i].pair : i);
const goesOn = (p) => !!p && (p.role === "part" || (p.role === "open" && (p.what === "call" || p.what === "index")));
/** The value that piece i belongs to, with all that hangs on it, as [first, last]: of names in names.append(x) all of it. */
export function chainOf(pieces, i) {
  let from = pieces[i].role === "close" ? pieces[i].pair : i;
  while (goesOn(pieces[from])) { from--; if (pieces[from].role === "close") from = pieces[from].pair; }
  if (from > 0 && pieces[from - 1].role === "make") from--;
  let to = endOf(pieces, pieces[from].role === "make" ? from + 1 : from);
  while (goesOn(pieces[to + 1])) to = endOf(pieces, to + 1);
  return [from, to];
}
// The stretch between two commas, or between the brackets, that piece i lies in, as [first, last].
function stretchOf(pieces, i, ends = ["comma", "colon"]) {
  const level = pieces[i].inside, here = (p) => p.inside === level && ends.includes(p.role);
  let from = i, to = i;
  while (from - 1 > level && !here(pieces[from - 1])) from--;
  const close = level < 0 ? pieces.length : pieces[level].pair;
  while (to + 1 < close && !here(pieces[to + 1])) to++;
  return [from, to];
}

// ------------------------------------------------------------------ what can be done
/**
 * What can be done with piece i of a value. `kind` of the field: "value", "list" of values, "target", which is set to a value, or "callee", which is called.
 *   put    what can stand in its place: "value", "sum", "part", "key", or null
 *   after  whether a sign can follow the value it belongs to; `hang`: whether a part, an index or a call can: only after the last piece of a value
 *   more   whether there can be one more beside it: in a list, a dict, or among the values of a call
 *   wrap   whether brackets can go round the whole; `turn`: whether not or a minus can go before it
 *   drop   whether it can be taken away
 */
export function choicesAt(pieces, i, kind = "value") {
  const p = pieces[i], free = kind === "value" || kind === "list" || (p && p.inside >= 0);
  if (!p) return { put: null, after: false, hang: false, more: kind === "list", wrap: false, turn: false, drop: false };
  const value = ["value", "hole"].includes(p.role) || (p.role === "open" && ["list", "dict", "brackets"].includes(p.what)) || (p.role === "close" && ["list", "dict", "brackets"].includes(p.what)), ends = p.role === "value" || p.role === "part" || p.role === "close" || p.role === "open", made = pieces[i - 1]?.role === "make";
  const around = p.inside >= 0 ? pieces[p.inside].what : kind;
  return {
    put: value ? "value" : ["sum", "part", "key"].includes(p.role) ? p.role : null,
    after: free && ends && !made, hang: ends && !made && !(p.role === "value" && p.kind === "number") && !goesOn(pieces[endOf(pieces, i) + 1]),
    more: ["list", "call", "dict"].includes(around),
    wrap: free && !["comma", "colon", "key"].includes(p.role), turn: free && (value || ends),
    drop: p.role !== "colon" && !(p.role === "hole" && pieces.length === 1) && (p.what !== "brackets" || fits(drop(pieces, i))),
  };
}
// Whether what came out can be read: a not that was in brackets cannot stand after a minus or a plus.
const fits = ({ text }) => !readList(text).error;
/** The signs that can stand in the place of piece i, which is one, as in SIGNS. */
export const signsAt = (pieces, i) => SIGNS.filter(([sign]) => fits(put(pieces, i, [sign])));

// ------------------------------------------------------------------ changing it
// The value with these pieces, and the number of the one to go on with.
const made = (srcs, at) => { const text = joined(sorted(readTokens(srcs.join(" ")).tokens || [])); return { text, at: Math.max(0, at) }; };
const srcsOf = (pieces) => pieces.map((p) => p.src);
const splice = (pieces, from, to, srcs) => { const all = srcsOf(pieces); all.splice(from, to - from + 1, ...srcs); return all; };
// Go on with the next hole from piece `from` on, or any other hole, or, if there is none, with piece `or`.
function settle(text, from, or) {
  const { pieces } = piecesOf(text, { list: true }), holes = pieces.flatMap((p, i) => (p.role === "hole" ? [i] : []));
  return { text, at: holes.find((i) => i >= from) ?? holes[0] ?? Math.max(0, Math.min(or, pieces.length - 1)) };
}
const manyIn = (text) => piecesOf(text, { list: true }).pieces.length;
/**
 * Put something in the place of piece i: a value, as the words and signs it is made of (["f", "(", "?", ")"]), or another sign, part or key.
 * What hangs on the piece stays where that makes sense: total(stock) becomes low(stock), and item["price"] becomes name["price"].
 * But a number goes in the place of all of it.
 * Like all that change a value it returns { text, at }: the value as text, and the number of the piece to go on with: a hole, if there is one.
 */
export function put(pieces, i, srcs) {
  if (!pieces[i]) return settle(made(srcs, 0).text, 0, 0);
  const p = pieces[i], next = pieces[endOf(pieces, i) + 1];
  let from = p.role === "close" ? p.pair : i, to = p.role === "open" ? p.pair : i;
  if (goesOn(next) && !["sum", "key"].includes(p.role)) {
    const called = next.what === "call", one = srcs.length === 1, spelled = one && { text: /^["']/, number: /^[\d.]/ }[p.kind]?.test(srcs[0]), named = one && /^[A-Za-z_]/.test(srcs[0]) && !CONSTANT.has(srcs[0]);
    if (called && srcs[1] === "(") srcs = srcs.slice(0, 1);
    else if (p.role !== "part" && !spelled && (called || !named)) [from, to] = chainOf(pieces, i);
  }
  const { text } = made(splice(pieces, from, to, srcs), from), last = to + manyIn(text) - pieces.length;
  return srcs.includes("?") ? settle(text, from, last) : p.role === "hole" ? settle(text, last + 1, last) : { text, at: last };
}
/** Go on with a sign after the value that piece i belongs to, and a hole for what comes next. */
export function goOn(pieces, i, sign) { const [, e] = chainOf(pieces, i); return made(splice(pieces, e + 1, e, [sign, "?"]), e + 2); }
/** Hang something on piece i: a part of it (".name", with brackets if it is called), an index or a call, as the words and signs it is made of. */
export function hang(pieces, i, srcs) {
  const e = endOf(pieces, i), { text } = made(splice(pieces, e + 1, e, srcs), e + 1);
  return settle(text, e + 1, e + manyIn(text) - pieces.length);
}
/** One more value beside the one that piece i belongs to: after the next comma. In a dict it is a key with its value. */
export function oneMore(pieces, i) {
  if (!pieces.length) return { text: "?", at: 0 };
  const [, e] = stretchOf(pieces, i, ["comma"]), dict = pieces[i].inside >= 0 && pieces[pieces[i].inside].what === "dict";
  return made(splice(pieces, e + 1, e, dict ? [",", '"key"', ":", "?"] : [",", "?"]), e + 2);
}
/** Put brackets round the whole that piece i lies in: up to the next comma or bracket on either side. */
export function wrap(pieces, i) {
  const [a, b] = stretchOf(pieces, i), all = srcsOf(pieces);
  all.splice(b + 1, 0, ")"); all.splice(a, 0, "(");
  return made(all, b + 2);
}
/** Put a minus before the value that piece i belongs to, or "not" before the whole condition that it is in, back to an and, an or, a comma or a bracket. If it is there already it goes. */
export function turn(pieces, i, word) {
  let [a] = chainOf(pieces, i);
  if (word === "not") {
    while (a > 0 && pieces[a - 1].inside === pieces[i].inside && !LOGIC.has(pieces[a - 1].text) && !["comma", "colon"].includes(pieces[a - 1].role) && pieces[a].text !== "not") a = pieces[a - 1].role === "close" ? pieces[a - 1].pair : a - 1;
    return pieces[a].text === "not" ? made(splice(pieces, a, a, []), i - 1) : made(splice(pieces, a, a - 1, [word]), i + 1);
  }
  return pieces[a - 1]?.role === "turn" && pieces[a - 1].src === "-" ? made(splice(pieces, a - 1, a - 1, []), i - 1) : made(splice(pieces, a, a - 1, [word]), i + 1);
}
/** Take piece i away, and with it what makes no sense without it. A value leaves a hole; a hole goes with the sign or the comma beside it. */
export function drop(pieces, i, { list = false } = {}) {
  const p = pieces[i], gone = (from, to, at = from - 1, srcs = []) => made(splice(pieces, from, to, srcs), at), whole = (from, to) => gone(from, to, from, ["?"]);
  // a whole element of a list, with the comma before or after it
  const element = (a, b) => {
    if (pieces[a - 1]?.role === "comma") return gone(a - 1, b, a - 2);
    if (pieces[b + 1]?.role === "comma") return gone(a, b + 1, a);
    return gone(a, b, a - 1);
  };
  switch (p.role) {
    case "value": return pieces.length === 1 ? { text: "", at: 0 } : whole(i, i);
    case "sum": { let a = i + 1; while (pieces[a].role === "turn") a++; return gone(i, chainOf(pieces, a)[1]); }
    case "turn": case "make": return gone(i, i, i);
    case "part": return gone(i, pieces[i + 1]?.what === "call" && pieces[i + 1].role === "open" ? pieces[i + 1].pair : i);
    case "comma": { const [, b] = stretchOf(pieces, i + 1 < pieces.length && pieces[i + 1].role !== "close" ? i + 1 : i, ["comma"]); return gone(i, pieces[i + 1]?.role === "close" ? i : b); }
    case "key": { const [a, b] = stretchOf(pieces, i, ["comma"]); return element(a, b); }
    case "open": case "close": {
      const a = p.role === "open" ? i : p.pair, b = p.role === "open" ? p.pair : i;
      if (p.what === "call" || p.what === "index") return gone(a, b);
      if (p.what === "brackets") { const all = srcsOf(pieces); all.splice(b, 1); all.splice(a, 1); return made(all, Math.max(a, b - 2)); }
      return pieces.length === b - a + 1 ? { text: "", at: 0 } : whole(a, b);
    }
    case "hole": {
      const [a, b] = stretchOf(pieces, i), level = pieces[p.inside], last = pieces[i - 1], next = pieces[i + 1];
      if (goesOn(next)) return whole(...chainOf(pieces, i));      // what hangs on nothing goes too
      if (a < i && last.role === "sum") return gone(i - 1, i);
      if (a < i && last.role === "turn") return gone(i - 1, i - 1, i - 1);
      if (a < i && last.role === "make") return gone(i - 1, i - 1, i - 1);
      if (b > i && next.role === "sum") return gone(i, i + 1, i);
      if (!level) return list ? element(i, i) : { text: "", at: 0 };
      if (level.what === "index") return gone(p.inside, level.pair);
      if (level.what === "brackets") return gone(p.inside, level.pair, p.inside, ["?"]);
      if (level.what === "dict") { const [x, y] = stretchOf(pieces, i, ["comma"]); return element(x, y); }
      return element(i, i);
    }
    default: return made(srcsOf(pieces), i);
  }
}

// ------------------------------------------------------------------ what there is to choose from
const BUILT_IN = [["print", 1], ["len", 1], ["str", 1]];
/** What the modules have that both languages know (MODULES in expr.js): each with how many values it takes, or null if it is no function. */
export const MEMBERS = {
  math: [["pi", null], ["sqrt", 1], ["floor", 1], ["ceil", 1], ["sin", 1], ["cos", 1], ["hypot", 2]], json: [["loads", 1], ["dumps", 1]],
  random: [["choice", 1], ["randint", 2], ["random", 0]], time: [["time", 0]],
};
/**
 * The names a program has, as they can be used in this step of it: { values, calls, parts, objects, keys }.
 *   values   names that stand for something, the nearest first: of the loops it is in, what this function was given and has set, then what the whole program has
 *   calls    what can be called, as [name, how many values it takes]: its functions and classes, what it imported, print, len and str
 *   parts    every name after a dot, in the same form, with null for one that is not called
 *   objects  names of which it is known which parts they have, each with those: self, super, the modules, and what was made from a class of the program
 *   keys     texts that name a place in something, as in item["price"]
 */
export function namesFor(program, id) {
  const near = [], values = [], calls = [], parts = new Map(), keys = new Set(), objects = new Map(), classes = program.body.filter((s) => s.t === "class"), has = new Map(classes.map((c) => [c, new Map()]));
  const plain = (s) => { const t = String(s ?? "").trim(); return isName(t) ? t : ""; }, add = (list, name) => { if (name && !list.includes(name)) list.push(name); };
  const many = (s) => String(s.params ?? "").split(",").map((x) => x.trim()).filter((x) => x && x !== "self" && x !== "this").length;
  const holds = (steps) => steps.some((s) => s.id === id || armsOf(s).some(([, arm]) => holds(arm)));
  // a class and those that it is made from, as far as the program has them
  const line = (c) => { const out = []; for (let one = c; one && !out.includes(one); one = classes.find((s) => s !== one && s.name.trim() === one.base.trim())) out.push(one); return out; };
  // how many values it takes: as many as its set-up, or that of the class that it is made from. An error takes one, which is what it says.
  const takes = (c) => { const all = line(c), setup = all.map((one) => one.body.find(isSetup)).find(Boolean); return setup ? many(setup) : all.some((one) => /^(Exception|Error)$/.test(one.base.trim())) ? 1 : 0; };
  for (const s of program.body) if (s.t === "import" && !s.names.trim()) { const key = s.module.trim(), n = plain(s.as) || plain(key.split(".").pop()); if (n) objects.set(n, isModule(key) ? MEMBERS[key] : []); }
  const modules = [...objects.keys()], isPart = (n) => n.k === "attr" && n.x.k !== "super" && !(n.x.k === "name" && modules.includes(n.x.name));      // what a module has is known, and nothing else has it
  // the trees in a step's fields
  const trees = (s) => ["target", "value", "fn", "cond", "list", "count"].flatMap((f) => (s[f] ? [readValue(s[f]).tree] : [])).concat(s.t === "call" ? readList(s.args).items || [] : []).filter(Boolean);
  const made = [];
  (function all(steps, cls) {
    for (const s of steps) {
      for (const tree of trees(s)) for (const n of nodesOf(tree)) {
        if (n.k === "index" && n.i.k === "str") keys.add(n.i.value);
        if (n.k === "dict") for (const [key] of n.pairs) if (key.k === "str") keys.add(key.value);
        if (isPart(n)) { if (!parts.has(n.name)) parts.set(n.name, null); if (n.x.k === "self" && cls && !has.get(cls).has(n.name)) has.get(cls).set(n.name, null); }
        if (n.k === "call" && isPart(n.f)) parts.set(n.f.name, n.args.length);
      }
      if (s.t === "call") { const f = readValue(s.fn).tree; if (f && isPart(f)) parts.set(f.name, (readList(s.args).items || []).length); }
      if (s.t === "set" && s.op === "=" && plain(s.target)) { const v = readValue(s.value).tree, c = v && v.k === "call" && v.f.k === "name" && classes.find((one) => one.name.trim() === v.f.name); if (c) made.push([plain(s.target), c]); }
      if (s.t === "fn" && cls && !isSetup(s) && plain(s.name)) { parts.set(plain(s.name), many(s)); has.get(cls).set(plain(s.name), many(s)); }
      for (const [, arm] of armsOf(s)) all(arm, s.t === "class" ? s : cls);
    }
  })(program.body, null);
  const partsOf = (all, only = () => true) => [...new Map([...all].reverse().flatMap((c) => [...has.get(c)].filter(only)))];      // where two have the same, the nearer one's counts
  for (const [name, c] of made) if (!objects.has(name)) objects.set(name, partsOf(line(c)));
  // names of the loops and caught errors that the step is in first, then those of its function, and those of the whole program after them
  const gather = (steps, list) => { for (const s of steps) {
    if (s.t === "fn" || s.t === "class") continue;
    if (s.t === "set" && s.op === "=") add(list, plain(s.target)); if (s.t === "loop" && s.kind !== "while") add(list, plain(s.item));
    for (const [, arm] of armsOf(s)) gather(arm, list);
  } };
  const inside = (steps) => { for (const s of steps) for (const [arm, list] of armsOf(s)) if (holds(list)) { inside(list); if (s.t === "loop" && s.kind !== "while") add(near, plain(s.item)); if (s.t === "try" && arm === "rescue") add(near, plain(s.error)); } };
  inside(program.body);
  const functions = program.body.flatMap((s) => (s.t === "class" ? s.body.filter((m) => m.t === "fn") : s.t === "fn" ? [s] : [])), mine = functions.find((f) => f.id === id || holds(f.body)), cls = mine && classes.find((c) => c.body.includes(mine));
  if (cls) {
    add(near, "self"); objects.set("self", partsOf(line(cls)));
    if (cls.base.trim()) {                                   // what the class it is made from does can be asked for as well
      const above = line(cls).slice(1), does = partsOf(above, ([, n]) => n !== null);
      if (isSetup(mine)) calls.push(["super", above.length ? takes(above[0]) : /^(Exception|Error)$/.test(cls.base.trim()) ? 1 : 0]);
      if (does.length) { add(near, "super"); objects.set("super", does); }
    }
  }
  if (mine) { for (const n of String(mine.params).split(",")) if (plain(n) !== "self") add(near, plain(n)); gather(mine.body, near); }
  gather(program.body, values);
  for (const s of program.body) {
    if (s.t === "fn" && plain(s.name)) calls.push([plain(s.name), many(s)]);
    if (s.t === "class" && plain(s.name)) calls.push([plain(s.name), takes(s)]);
    if (s.t !== "import") continue;
    const known = isModule(s.module.trim()) ? MEMBERS[s.module.trim()] : [];
    for (const n of s.names.split(",").map(plain).filter(Boolean)) { const got = known.find(([m]) => m === n); if (got && got[1] === null) add(values, n); else calls.push([n, got ? got[1] : 1]); }
  }
  for (const n of modules) add(values, n);
  parts.set("append", parts.get("append") ?? 1);
  return { values: [...near, ...values.filter((n) => !near.includes(n))], calls: [...calls, ...BUILT_IN.filter(([n]) => !calls.some(([m]) => m === n))], parts: [...parts], objects, keys: [...keys] };
}
