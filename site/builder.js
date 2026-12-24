// The pieces of a value in the motif editor: a row of small motifs under the field it is typed in, and, once one of them
// is tapped, everything that can be put there, in the same motifs. A tap puts it in, so a value can be built without
// typing: names are picked in their colours, a number is painted as a square, signs and brackets are chosen.
//
// The value stays what it is, a text in a field. What can be done with its pieces, and what comes of it, is in pieces.js.
import { SIGNS, chainOf, choicesAt, drop, goOn, hang, joined, oneMore, piecesOf, put, signsAt, turn, wrap } from "./pieces.js";
import { isName } from "./expr.js";
import { plainNumber } from "./inside.js";
import { repaintNumber, SEED_LIMIT } from "./pattern.js";

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== false && v != null) node.setAttribute(k, v === true ? "" : v);
  node.append(...children);
  return node;
}
// What a piece is drawn from: the parts that Look inside would make of it.
const partsOf = (p) => (p.role === "part" ? [{ kind: "sign", text: "." }, { kind: "name", text: p.text.slice(1) }] : [{ kind: p.kind, text: p.text }]);
// Texts are shown short under their motifs.
const short = (t) => (t.length > 18 ? t.slice(0, 17) + "…" : t);
const KIND = { name: "a name", word: "a word", number: "a number", text: "a text", sign: "a sign" };
/** Something to choose: a button with the motifs of these parts, and the words that say what they are. `title` says more, where the words are only a sign. */
export function chip(draw, parts, words, does, title) {
  const c = el("canvas", { "aria-hidden": "true" }), b = el("button", { type: "button", class: "chip", title: title || null, "aria-label": title ? `${words}: ${title}` : null }, c, el("span", {}, words));
  draw(c, { parts }); b.addEventListener("click", does);
  return b;
}

/**
 * The pieces of one field.
 *   read()              the value as it is
 *   write(text, again)  it has been changed here. `again`: letter by letter, and this is not the first one
 *   kind                what the field holds: "value", "list", "target" or "callee" (see choicesAt in pieces.js)
 *   label               what the field is called
 *   names()             what there is to choose from (namesFor in pieces.js)
 *   draw(canvas, look)  paints { parts }, side by side with the lines that say what they are, or { square }, that of a number
 *   at, opened(at)      which piece is chosen, or null if nothing is: from the start, and whenever that changes
 * Returns { el, show, close }: what goes under the field, a function that draws it again after the value was typed, and one that puts the choices away.
 */
export function createPieces({ read, write, kind, label, names, draw, at = null, opened = () => {} }) {
  const list = kind === "list", strip = el("div", { class: "strip", role: "group", "aria-label": `${label}, in pieces` }), choices = el("div", { class: "choices", hidden: true }), box = el("div", { class: "pieces" }, strip, choices);
  let chosen = at, asks = "";                          // which piece, and what else is asked about it: a new "name", a new "part", or what to put in its place, "other"
  const view = () => piecesOf(read(), { list });
  const choose = (i) => { chosen = i; asks = ""; opened(i); show(); };

  // ---- the row of pieces
  function piece(p, i) {
    const words = p.role === "hole" ? "A piece is missing here" : `${p.text}, ${p.role === "sum" ? SIGNS.find(([sign]) => sign === p.text)?.[1] ?? "a sign" : KIND[p.kind]}`;
    const b = el("button", { type: "button", class: `piece ${p.role}${p.text === '""' ? " fresh" : ""}`, "data-i": i, "aria-pressed": String(chosen === i), "aria-label": words });
    if (p.role === "hole") b.append("?"); else { const c = el("canvas", { "aria-hidden": "true" }); draw(c, { parts: partsOf(p) }); b.append(c, el("span", {}, short(p.text))); }
    return b;
  }
  function show() {
    const { pieces, error } = view();
    if (chosen !== null && chosen >= Math.max(1, pieces.length)) chosen = Math.max(0, pieces.length - 1);
    const pair = pieces[chosen]?.pair ?? -1;
    strip.replaceChildren(...pieces.map(piece));
    if (pair >= 0) strip.children[pair].classList.add("with");
    if (!pieces.length && !error) strip.append(el("button", { type: "button", class: "piece more", "data-i": 0, "aria-pressed": String(chosen === 0) }, "+ a value"));
    if (error) strip.append(el("span", { class: "hint" }, "What is typed here has no pieces yet."));
    if (error) chosen = null;
    choices.hidden = chosen === null;
    choices.replaceChildren(...(chosen === null ? [] : offers(pieces)));
  }
  // A change: the text goes to the field, and the next piece is chosen. For a new text its letters are asked for at once.
  function change({ text, at }) {
    chosen = at; asks = ""; write(text); opened(at); show();
    (strip.children[at]?.classList.contains("fresh") ? choices.querySelector("input.spell") : strip.children[at])?.focus({ preventScroll: true });
  }

  // ---- what can be chosen
  const pick = (srcs, parts, words, does, title) => chip(draw, parts, words, () => change(does(srcs)), title);
  const plain = (words, does, attrs = {}) => { const b = el("button", { type: "button", ...attrs }, words); b.addEventListener("click", does); return b; };
  const row = (title, ...chips) => (chips.length ? [el("div", { class: "offer" }, el("p", { class: "label" }, title), el("div", { class: "chips" }, ...chips))] : []);
  const callOf = (name, many) => (many === null ? [name] : [name, "(", ...Array.from({ length: many }, (_, i) => (i ? [",", "?"] : ["?"])).flat(), ")"]);
  const round = (many) => (many === null ? "" : many ? "(…)" : "()");
  // A field for something that has to be spelled out: a new name, or the letters of a text.
  function spell(title, value, does, { live = false, wrong = () => "" } = {}) {
    const input = el("input", { type: "text", class: "spell", "aria-label": title, autocapitalize: "off", autocomplete: "off", autocorrect: "off", spellcheck: "false" }), err = el("p", { class: "err", hidden: true });
    input.value = value;
    if (live) { let again = false; input.addEventListener("input", () => { does(input.value, again); again = true; }); return el("div", { class: "offer" }, el("p", { class: "label" }, title), input); }
    const go = () => { const no = wrong(input.value.trim()); err.textContent = no; err.hidden = !no; if (!no) does(input.value.trim()); };
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });
    return el("div", { class: "offer" }, el("p", { class: "label" }, title), el("div", { class: "row" }, input, plain("Put it in", go)), err);
  }
  const unfit = (name) => (isName(name) ? "" : name ? "A name uses letters, digits and _, does not begin with a digit, and cannot be a word of the language." : "Type a name first.");

  // A number: its square, to be painted, and the digits. After a point there is a 0, until a digit takes its place.
  let point = false;
  function number(pieces) {
    const text = pieces[chosen].src, set = (t) => { write(put(pieces, chosen, [t]).text); show(); }, open = point;
    point = false;
    const keys = el("div", { class: "keys" }, ...["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"].map((k, i) => plain(k, () => {
      if (k === "." && text.includes(".")) return;
      point = k === "."; set(k === "." ? text + ".0" : k === "⌫" ? text.slice(0, -1).replace(/\.$/, "") || "0" : (text === "0" || open ? text.slice(0, -1) : text) + k);
      choices.querySelector(".keys").children[i].focus({ preventScroll: true });
    }, k === "⌫" ? { "aria-label": "Take the last digit away" } : {})));
    if (!plainNumber(text)) return [el("div", { class: "offer number" }, el("p", { class: "label" }, "Tap its digits"), keys)];
    const c = el("canvas", { class: "square", role: "img", "aria-label": `The square of the number ${text}` });
    draw(c, { square: text });
    c.addEventListener("click", (e) => {
      const r = c.getBoundingClientRect(), x = Math.floor((e.clientX - r.left) / r.width * 11) - 1, y = Math.floor((e.clientY - r.top) / r.height * 11) - 1;
      if (x < 0 || y < 0 || x > 8 || y > 8) return;
      const next = repaintNumber(BigInt(text), y, x);
      if (next < SEED_LIMIT) set(String(next));
    });
    return [el("div", { class: "offer number" }, el("p", { class: "label" }, "Paint the number, or tap its digits"), c, keys)];
  }

  // The value that the chosen piece belongs to, as it is drawn.
  const textOf = (pieces) => { const [a, b] = chainOf(pieces, chosen); return joined(pieces.slice(a, b + 1).map((p) => ({ ...p, src: p.text }))); };
  // Everything for the piece that is chosen. What is done is done to the pieces as they are then: a text may have been spelled in the meantime.
  const now = () => view().pieces, does = (f) => (...rest) => f(now(), chosen, ...rest);
  function offers(pieces) {
    const p = pieces[chosen], can = choicesAt(pieces, chosen, kind), known = names(), out = [], top = !p || p.inside < 0;
    if (!p) return [...valuesFor(pieces, known, "Put here", true), el("div", { class: "row tools" }, done())];
    if (p.role === "value" && p.kind === "number") out.push(...number(pieces));
    if ((p.role === "value" || p.role === "key") && p.kind === "text") out.push(spell(p.role === "key" ? "The name of this place" : "The text", JSON.parse(p.text), (t, again) => { write(does(put)([JSON.stringify(t)]).text, again); strip.replaceChildren(...now().map(piece)); choices.querySelector(".offer code")?.replaceChildren(short(textOf(now()))); }, { live: true }));
    if (p.role === "key" || (p.role === "value" && p.kind === "text" && pieces[p.inside]?.what === "index")) out.push(...row("Used in this program", ...known.keys.map((k) => pick([JSON.stringify(k)], [{ kind: "text", text: JSON.stringify(k) }], k, does(put)))));
    if (can.put === "sum") out.push(...row("Instead of it", ...signs(signsAt(pieces, chosen), does(put))));
    if (can.put === "part") out.push(...partsFor(pieces, known, "Instead of it", put, top && kind === "target"));
    if (can.after && !asks) out.push(...row(el("span", {}, "After ", el("code", {}, short(textOf(pieces)))), ...signs(SIGNS, (srcs) => does(goOn)(srcs[0]))));
    if (can.hang) out.push(...partsFor(pieces, known, "A part of it", hang, top && kind === "target"));
    // for a hole everything that can fill it; for a value that is there, only when it is asked for
    const tools = [], fills = p.role === "hole" || asks === "other" || asks === "name";
    if (can.put === "value" && fills) out.push(...valuesFor(pieces, known, p.role === "hole" ? "Put here" : "Instead of it", kind === "value" || list || !top));
    if (can.put === "value" && !fills) tools.push(plain("Something else", () => { asks = "other"; show(); choices.querySelector(".chip")?.focus({ preventScroll: true }); }));
    if (can.more) tools.push(plain("One more", () => change(does(oneMore)())));
    if (can.turn) tools.push(plain("Not", () => change(does(turn)("not"))), plain("Minus", () => change(does(turn)("-"))));
    if (can.wrap) tools.push(plain("Brackets round it all", () => change(does(wrap)())));
    if (can.drop) tools.push(plain("Take away", () => change(does(drop)({ list }))));
    out.push(el("div", { class: "row tools" }, ...tools, done()));
    return out;
  }
  const done = () => plain("Done", () => { const was = chosen; choose(null); strip.children[was]?.focus({ preventScroll: true }); }, { class: "done" });
  const signs = (some, does) => some.map(([sign, words]) => pick([sign], [{ kind: /\w/.test(sign) ? "word" : "sign", text: sign }], sign, does, words));

  // Values: names, what can be called, and new things. `free`: any value will do, and not only the name of something.
  function valuesFor(pieces, known, title, free) {
    const puts = does(put), p = pieces[chosen], inIndex = p && p.inside >= 0 && pieces[p.inside].what === "index", word = (w) => pick([w], [{ kind: "word", text: w }], w, puts);
    if (asks === "name") return [spell("The new name", "", (t) => change(puts([t])), { wrong: unfit })];
    const out = [];
    if (p && p.role === "hole" && inIndex) out.push(...row("Used in this program", ...known.keys.map((k) => pick([JSON.stringify(k)], [{ kind: "text", text: JSON.stringify(k) }], k, puts))));
    const call = kind === "callee" && !free;              // in the field for what is called: its name, or something that has a part to call
    if (call) out.push(...row(title, ...known.calls.map(([n]) => pick([n], [{ kind: "name", text: n }], n, puts))));
    out.push(...row(call ? "Or a part of one of these" : title, ...known.values.map((n) => pick([n], [{ kind: "name", text: n }], n, puts)), plain("New name", () => { asks = "name"; show(); choices.querySelector("input.spell")?.focus(); }, { class: "chip new" })));
    if (!free) return out;
    out.push(...row("What a function gives back", ...known.calls.filter(([n]) => n !== "print").map(([n, many]) => pick(callOf(n, many), [{ kind: "name", text: n }], n + round(many), puts))));
    const fresh = (srcs, words, parts) => pick(srcs, parts, words, puts);
    out.push(...row("Something new",
      fresh(["0"], "Number", [{ kind: "number", text: "0" }]), fresh(['""'], "Text", [{ kind: "text", text: '""' }]), word("True"), word("False"), word("None"),
      fresh(["[", "?", "]"], "List", [{ kind: "sign", text: "[" }, { kind: "sign", text: "]" }]), fresh(["{", '"key"', ":", "?", "}"], "Dictionary", [{ kind: "sign", text: "{" }, { kind: "sign", text: "}" }]), fresh(["(", "?", ")"], "Brackets", [{ kind: "sign", text: "(" }, { kind: "sign", text: ")" }])));
    return out;
  }
  // What can come after a dot, a place in brackets, or a call. `how`: hang it on the piece that is chosen, or put it in the place of that piece.
  // Which parts are offered goes by what stands before the dot. `bare`: something is set to it, so it is not called.
  function partsFor(pieces, known, title, how, bare) {
    const p = pieces[chosen], act = does(how), hangs = how === hang, of = p.role === "part" ? pieces[chosen - 1] : p, next = pieces[chosen + 1], called = !hangs && next?.role === "open" && next.what === "call";
    const some = of.role !== "value" ? known.parts : of.kind !== "name" ? [] : known.objects.get(of.text) ?? known.parts;
    if (hangs && ((asks && asks !== "part") || (of.role === "value" && of.kind === "name" && !known.values.includes(of.text) && known.calls.some(([n]) => n === of.text)))) return [];      // a function has no parts
    if (asks === "part") return [spell("The name after the dot", "", (t) => change(act(["." + t])), { wrong: unfit })];
    const callee = kind === "callee" && p.inside < 0 && !(next?.role === "part" || next?.what === "index"), fit = some.filter(([, many]) => (bare ? many === null : called ? many !== null : true));
    const name = ([n, many]) => { const takes = callee || called ? null : many; return pick(callOf("." + n, takes), [{ kind: "sign", text: "." }, { kind: "name", text: n }], "." + n + round(takes), act); };
    const more = hangs ? [pick(["[", "?", "]"], [{ kind: "sign", text: "[" }, { kind: "sign", text: "]" }], "[…]", act, "a place in it"), ...(bare || callee || p.kind !== "name" || p.text === "self" ? [] : [pick(["(", "?", ")"], [{ kind: "sign", text: "(" }, { kind: "sign", text: ")" }], "(…)", act, "call it")])] : [];
    return row(title, ...fit.map(name), ...more, plain("New part", () => { asks = "part"; show(); choices.querySelector("input.spell")?.focus(); }, { class: "chip new" }));
  }

  strip.addEventListener("click", (e) => { const b = e.target.closest("[data-i]"), i = b && +b.dataset.i; if (b) { choose(chosen === i ? null : i); strip.children[i]?.focus({ preventScroll: true }); } });
  show();
  return { el: box, show, close() { if (chosen !== null) { chosen = null; asks = ""; show(); } } };
}
