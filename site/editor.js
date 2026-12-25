// The motif editor: a program shown as an outline of steps, one motif a step.
// It owns the program and the markup under `root`. The page turns the program
// into code and a pattern, and tells the editor how each step is drawn. A value
// is typed, or put together from pieces that are drawn as motifs (builder.js).
import { SET_OPS, blankStep, armsOf, isSetup, summary } from "./emit.js";
import { MEMBERS, namesFor } from "./pieces.js";
import { chip, createPieces } from "./builder.js";

export const KINDS = {
  fn: { label: "Function", glyph: "fn" },
  set: { label: "Set", glyph: "assign", payload: "lit" },
  call: { label: "Call", glyph: "call" },
  if: { label: "If", glyph: "branch" },
  loop: { label: "Loop", glyph: "loop" },
  jump: { label: "Break", glyph: "jump" },
  ret: { label: "Return", glyph: "ret" },
  try: { label: "Try", glyph: "guard" },
  raise: { label: "Raise", glyph: "raise" },
  class: { label: "Class", glyph: "class" },
  import: { label: "Import", glyph: "import" },
  note: { label: "Note", glyph: "comment" },
};
const ORDER = ["set", "call", "if", "loop", "jump", "ret", "try", "raise", "note", "fn", "class", "import"];
const LOOP_KINDS = [["each", "For each"], ["while", "While"], ["times", "Repeat"]], WAYS_OUT = [["break", "Leave the loop"], ["next", "Next round"]];
const ARM_WORDS = { then: "then", else: "otherwise", rescue: "if that fails", finally: "in any case" };
const ARMS = ["body", "then", "else", "rescue", "finally"];
const UNDO_DEPTH = 100;           // a value that is built or a number that is painted takes a step for every tap

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...children);
  return node;
}

// Whatever was stored is rebuilt field by field, so a damaged draft cannot break the page.
function cleanStep(raw, used, counter) {
  if (!raw || typeof raw !== "object" || !(raw.t in KINDS)) return null;
  const s = blankStep(raw.t);
  for (const key of Object.keys(s)) {
    if (key === "t") continue;
    if (Array.isArray(s[key])) s[key] = cleanList(raw[key], used, counter);
    else if (key === "else" || key === "finally") s[key] = Array.isArray(raw[key]) ? cleanList(raw[key], used, counter) : null;
    else if (typeof raw[key] === typeof s[key]) s[key] = raw[key];
  }
  if (s.t === "jump" && !WAYS_OUT.some(([k]) => k === s.how)) s.how = "break";
  if (s.t === "set" && !SET_OPS.includes(s.op)) s.op = "=";
  if (s.t === "loop" && !LOOP_KINDS.some(([k]) => k === s.kind)) s.kind = "each";
  let id = typeof raw.id === "string" && /^n\d+$/.test(raw.id) && !used.has(raw.id) ? raw.id : null;
  if (!id) { do id = "n" + counter.next++; while (used.has(id)); }
  used.add(id);
  s.id = id;
  return s;
}
function cleanList(raw, used, counter) {
  return (Array.isArray(raw) ? raw : []).map((x) => cleanStep(x, used, counter)).filter(Boolean);
}
function cleanProgram(raw) {
  const used = new Set(), counter = { next: 1 };
  (function scan(list) { for (const s of Array.isArray(list) ? list : []) { if (s && typeof s === "object") { const m = /^n(\d+)$/.exec(s.id || ""); if (m) counter.next = Math.max(counter.next, +m[1] + 1); for (const k of ARMS) scan(s[k]); } } })(raw && raw.body);
  const body = cleanList(raw && raw.body, used, counter);
  return { v: 1, next: counter.next, body };
}

/**
 * createEditor(root, { paint, onChange, onSelect })
 *   paint(canvas, { glyph, cw, payload })  draws one motif; { parts } the pieces of a value, { square } a number's square
 *   onChange()                             the program changed
 *   onSelect(id or null)                   another step was opened or closed
 */
export function createEditor(root, { paint, onChange, onSelect }) {
  let program = { v: 1, next: 1, body: [] };
  let selected = null;          // id of the open step
  let adding = null;            // { key, index }: where the palette is open
  let looks = new Map();        // id -> how the pattern draws that step
  let problems = [];
  let pending = null;           // the program as it was when a field got focus
  let building = null;          // { id, field, at }: the piece of a value that is chosen
  const boxes = new Map();      // the pieces under the fields of the open step, by field
  let live = [];                // what else in its form has to follow when one of its fields changes
  const undoStack = [];

  // ---- finding things
  // A step, with the list it is in, and what it is inside of: in a function, in a loop of that function, directly in a class.
  const within = (step, { inFn, inLoop }) => (step.t === "fn" ? { inFn: true, inLoop: false, inClass: false } : { inFn, inLoop: inLoop || step.t === "loop", inClass: step.t === "class" });
  function find(id, list = program.body, key = "root", around = { inFn: false, inLoop: false, inClass: false }) {
    for (let index = 0; index < list.length; index++) {
      const step = list[index];
      if (step.id === id) return { step, list, index, key, ...around };
      for (const [arm, inner] of armsOf(step)) {
        const hit = find(id, inner, `${step.id}:${arm}`, within(step, around));
        if (hit) return hit;
      }
    }
    return null;
  }
  function listFor(key) {
    if (key === "root") return program.body;
    const [id, arm] = key.split(":"), hit = find(id);
    return hit && Array.isArray(hit.step[arm]) ? hit.step[arm] : null;
  }
  // What the steps of a list are inside of.
  function placeOf(key) {
    const hit = key === "root" ? null : find(key.split(":")[0]);
    return hit ? within(hit.step, hit) : { inFn: false, inLoop: false, inClass: false };
  }

  // ---- undo
  const remember = (text = JSON.stringify(program)) => { undoStack.push(text); if (undoStack.length > UNDO_DEPTH) undoStack.shift(); };
  function changed() { onChange(); }

  // ---- drawing the outline
  function render(focus) {
    root.replaceChildren(renderList(program.body, "root"));
    repaint();
    showProblems();
    if (focus) { const target = typeof focus === "string" ? root.querySelector(focus) : focus(); if (target) target.focus({ preventScroll: false }); }
  }
  function renderList(steps, key) {
    const ol = el("ol", { class: "steps" }), what = placeOf(key).inClass ? "a method" : "a step";
    steps.forEach((s, i) => {
      if (adding && adding.key === key && adding.index === i) ol.append(paletteItem(key, i));
      ol.append(stepItem(s, key, i, steps.length));
    });
    if (adding && adding.key === key && adding.index === steps.length) ol.append(paletteItem(key, steps.length));
    else ol.append(el("li", { class: "slot" }, el("button", { type: "button", class: "add", "data-act": "add", "data-key": key, "data-index": steps.length }, steps.length ? `+ Add ${what}` : what === "a step" ? "+ Add a first step here" : "+ Add a first method here")));
    return ol;
  }
  function stepItem(s, key, index, count) {
    const open = s.id === selected;
    const li = el("li", { class: "step" + (open ? " sel" : ""), "data-id": s.id, "data-t": s.t });
    li.append(el("button", { type: "button", class: "step-head", "aria-expanded": String(open), "data-act": "select" },
      el("canvas", { class: "motif", "aria-hidden": "true" }),
      el("span", { class: "what" }, el("span", { class: "kind" }, s.t === "fn" && placeOf(key).inClass ? "Method" : KINDS[s.t].label), el("span", { class: "sum" }, summary(s))),
      el("span", { class: "flag", hidden: true }, "needs a look")));
    if (open) li.append(form(s, key, index, count));
    for (const [arm, list] of armsOf(s)) {
      if (ARM_WORDS[arm]) li.append(el("p", { class: "arm" }, ARM_WORDS[arm]));
      const ol = renderList(list, `${s.id}:${arm}`);
      ol.classList.add("inner", "in-" + s.t);
      li.append(ol);
    }
    return li;
  }
  function paletteItem(key, index) {
    const top = key === "root", { inFn, inLoop, inClass } = placeOf(key);
    const group = el("div", { class: "palette", role: "group", "aria-label": "Choose a step to add" });
    for (const t of inClass ? ["fn", "note"] : ORDER) {
      if (!inClass && (t === "fn" || t === "class" || t === "import") && !top) continue;      // a class holds its methods; functions, classes and imports sit at the top level
      if ((t === "ret" && !inFn) || (t === "jump" && !inLoop)) continue;        // they only mean something inside a function, or a loop
      group.append(el("button", { type: "button", "data-act": "pick", "data-kind": t, "data-key": key, "data-index": index },
        el("canvas", { class: "motif", "aria-hidden": "true", "data-look": t }), t === "fn" && inClass ? "Method" : KINDS[t].label));
    }
    group.append(el("button", { type: "button", class: "quiet", "data-act": "cancel" }, "Cancel"));
    return el("li", { class: "slot" }, group);
  }

  // ---- the form of the open step
  function form(s, key, index, count) {
    const box = el("div", { class: "step-form" }), { inClass } = placeOf(key);
    boxes.clear(); live = [];
    box.append(el("p", { class: "err", "data-for": "", hidden: true }));      // what is wrong with the step as a whole
    // A field to type in. With `kind`, the pieces of its value are drawn below it, and can be tapped to change it (createPieces).
    const text = (field, label, placeholder, kind) => {
      const id = `f-${s.id}-${field}`;
      const input = el("input", { type: "text", id, placeholder, autocapitalize: "off", autocomplete: "off", autocorrect: "off", spellcheck: "false", "data-field": field, "aria-describedby": `e-${s.id}-${field}` });
      input.value = s[field] ?? "";
      const cell = el("div", { class: "field" }, el("label", { for: id }, label), input, el("p", { class: "err", id: `e-${s.id}-${field}`, "data-for": field, hidden: true }));
      if (kind) {
        const pieces = createPieces({
          kind, label, read: () => s[field] ?? "", names: () => namesFor(program, s.id), draw: paint, at: building && building.id === s.id && building.field === field ? building.at : null,
          write: (value, again) => { if (!again) remember(); input.value = value; setField(input, value); },
          opened: (at) => { building = at === null ? null : { id: s.id, field, at }; if (at !== null) for (const [other, one] of boxes) if (other !== field) one.close(); },
        });
        boxes.set(field, pieces); cell.append(pieces.el);
      }
      box.append(cell);
      return cell;
    };
    // Names that can be tapped instead of typed, below a field that is there already. `many`: the field holds several, and a tap adds one or takes it away.
    const offer = (cell, field, title, names, many = false) => {
      const chips = el("div", { class: "chips" }), words = el("p", { class: "label" }, title), under = el("div", { class: "offer" }, words, chips), input = cell.querySelector("input"), listed = () => String(s[field] ?? "").split(",").map((n) => n.trim()).filter(Boolean);
      const show = () => {
        const some = names();
        under.hidden = !some.length;
        chips.replaceChildren(...some.map((n) => {
          const has = listed().includes(n), b = chip(paint, [{ kind: "name", text: n }], n, () => {
            remember();
            input.value = many ? (has ? listed().filter((x) => x !== n) : [...listed(), n]).join(", ") : has ? "" : n;
            setField(input, input.value); chips.children[names().indexOf(n)]?.focus({ preventScroll: true });
          });
          b.setAttribute("aria-pressed", String(has));
          return b;
        }));
      };
      cell.append(under); live.push(show); show();
    };
    // The classes that errors can be made from: Exception, and what the program made from it.
    const errorClasses = () => { const out = ["Exception"]; for (let more = true; more;) { more = false; for (const c of program.body) if (c.t === "class" && c.name.trim() && out.includes(c.base.trim()) && !out.includes(c.name.trim())) { out.push(c.name.trim()); more = true; } } return out; };
    const choice = (field, label, options) => {
      const seg = el("div", { class: "seg" });
      options.forEach(([value, words], i) => {
        const id = `f-${s.id}-${field}-${i}`;
        const input = el("input", { type: "radio", name: `f-${s.id}-${field}`, id, value: String(value), "data-field": field });
        input.checked = s[field] === value;
        seg.append(input, el("label", { for: id }, words));
      });
      box.append(el("div", { class: "row", role: "radiogroup", "aria-label": label }, el("span", { class: "label" }, label), seg));
    };
    switch (s.t) {
      case "fn":
        if (inClass) choice("setup", "What it does", [[false, "Something with the object"], [true, "Sets a new one up"]]);
        if (!isSetup(s)) text("name", "Name", inClass ? "rows" : "total_value");
        text("params", "Inputs, separated by commas (optional)", inClass ? "wide" : "items");
        break;
      case "set":
        text("target", "Name", "total", "target");
        choice("op", "How:  = set   += add   -= take away   *= multiply", SET_OPS.map((op) => [op, op]));
        text("value", "Value", '0   "thread"   price * count', "value");
        break;
      case "call":
        text("fn", "What to call", "print", "callee");
        text("args", "With, separated by commas (optional)", '"Total:", total', "list");
        break;
      case "if":
        text("cond", "Condition", "count < 5 and price > 0", "value");
        break;
      case "loop":
        choice("kind", "Kind of loop", LOOP_KINDS);
        if (s.kind === "while") text("cond", "Keep going while", "count > 0", "value");
        else if (s.kind === "times") { text("count", "How many times", "3", "value"); text("item", "Name for the counter (optional)", "i"); }
        else { text("item", "Name for each one", "item"); text("list", "From", "items", "value"); }
        break;
      case "jump":
        choice("how", "What to do", WAYS_OUT);
        break;
      case "ret":
        text("value", "Value (optional)", "total", "value");
        break;
      case "try":
        text("error", "Name for the error (optional)", "error");
        offer(text("only", "Only errors of this class (optional)", "Full"), "only", "Errors this program has", () => errorClasses().slice(1));
        break;
      case "raise":
        text("value", "What went wrong", '"The shelf is full"', "value");
        break;
      case "class":
        text("name", "Name", "Shelf");
        offer(text("base", "Made from this class (optional)", "Exception"), "base", "There are", () => [...program.body.filter((c) => c.t === "class" && c !== s && c.name.trim()).map((c) => c.name.trim()), "Exception"]);
        break;
      case "import":
        offer(text("module", "What to import", "math"), "module", "Both languages have", () => Object.keys(MEMBERS));
        offer(text("names", "Only these things from it, separated by commas (optional)", "floor, pi"), "names", "It has", () => (Object.hasOwn(MEMBERS, s.module.trim()) ? MEMBERS[s.module.trim()].map(([n]) => n) : []), true);
        { const cell = text("as", "Another name for it here (optional)", "m"), show = () => { cell.hidden = !!String(s.names).trim(); }; live.push(show); show(); }      // what is taken out of it has names of its own
        break;
      default:
        text("text", "Note", "What this part does");
    }
    const tools = el("div", { class: "row tools" });
    if (s.t === "if") tools.append(el("button", { type: "button", "data-act": s.else ? "else-remove" : "else-add" }, s.else ? "Remove otherwise" : "Add otherwise"));
    if (s.t === "try") tools.append(el("button", { type: "button", "data-act": s.finally ? "finally-remove" : "finally-add" }, s.finally ? "Remove “in any case”" : "Add “in any case”"));
    tools.append(
      el("button", { type: "button", "data-act": "up", disabled: index === 0 }, "Move up"),
      el("button", { type: "button", "data-act": "down", disabled: index === count - 1 }, "Move down"),
      el("button", { type: "button", "data-act": "below" }, "Add below"),
      el("button", { type: "button", "data-act": "delete" }, "Delete"));
    box.append(tools);
    return box;
  }

  // ---- motifs and problems are painted onto the outline that is already there
  function repaint() {
    for (const canvas of root.querySelectorAll("canvas.motif")) {
      const kind = canvas.dataset.look, li = canvas.closest("li.step");
      const base = KINDS[kind || (li && li.dataset.t)];
      const look = (!kind && li && looks.get(li.dataset.id)) || { glyph: base.glyph, payload: base.payload };
      paint(canvas, look);
    }
  }
  function showProblems() {
    const byStep = new Map();
    for (const p of problems) { if (!byStep.has(p.id)) byStep.set(p.id, []); byStep.get(p.id).push(p); }
    for (const li of root.querySelectorAll("li.step")) {
      const mine = byStep.get(li.dataset.id) || [];
      li.classList.toggle("bad", mine.length > 0);
      li.querySelector(":scope > .step-head .flag").hidden = !mine.length;
      for (const err of li.querySelectorAll(":scope > .step-form .err")) {
        const p = mine.find((x) => x.field === err.dataset.for && (x.kind === "unread" || !x.field));
        const words = p ? p.message : "";
        if (err.textContent !== words) err.textContent = words;
        err.hidden = !p;
      }
    }
  }

  // ---- actions
  const firstField = (id) => () => root.querySelector(`li.step[data-id="${id}"] > .step-form input[type="text"]`);
  const headOf = (id) => () => root.querySelector(`li.step[data-id="${id}"] > .step-head`);

  function select(id, { scroll = false, focus = null } = {}) {       // focus: the step whose heading takes the focus
    selected = id && find(id) ? id : null;
    adding = null; building = null;
    render(focus ? headOf(focus) : undefined);
    if (scroll && selected) root.querySelector(`li.step[data-id="${selected}"]`)?.scrollIntoView({ block: "center" });
    onSelect(selected);
  }

  root.addEventListener("click", (e) => {
    const button = e.target.closest("[data-act]");
    if (!button || !root.contains(button)) return;
    const act = button.dataset.act, li = button.closest("li.step"), id = li && li.dataset.id;
    if (act === "select") { select(selected === id ? null : id, { focus: id }); return; }
    if (act === "add") { adding = { key: button.dataset.key, index: +button.dataset.index }; render(".palette button"); return; }
    if (act === "cancel") { adding = null; render(); return; }
    if (act === "pick") {
      const list = listFor(button.dataset.key);
      if (!list) return;
      remember();
      const step = { ...blankStep(button.dataset.kind), id: "n" + program.next++ };
      list.splice(Math.min(+button.dataset.index, list.length), 0, step);
      selected = step.id; adding = null; building = null;
      // On a touch screen the first value opens with its pieces, or there are names to tap, and the keyboard stays away.
      const li = () => root.querySelector(`li.step[data-id="${step.id}"]`), touch = matchMedia("(pointer: coarse)").matches;
      render(); const first = li().querySelector(".step-form .field"), hole = touch && first && first.querySelector(".piece");
      if (hole) { hole.click(); li().querySelector('.strip [aria-pressed="true"]')?.focus(); } else if (!touch || !first?.querySelector(".offer:not([hidden])")) firstField(step.id)()?.focus();
      changed(); onSelect(selected);
      return;
    }
    const hit = id && find(id);
    if (!hit) return;
    if (act === "below") { adding = { key: hit.key, index: hit.index + 1 }; render(".palette button"); return; }
    remember();
    if (act === "delete") {
      hit.list.splice(hit.index, 1);
      selected = null;
      const next = hit.list[hit.index] || hit.list[hit.index - 1];
      render(next ? headOf(next.id) : `[data-act="add"][data-key="${hit.key}"]`);
      changed(); onSelect(null);
      return;
    }
    if (act === "up" || act === "down") {
      const to = hit.index + (act === "up" ? -1 : 1);
      if (to < 0 || to >= hit.list.length) { undoStack.pop(); return; }
      hit.list.splice(hit.index, 1); hit.list.splice(to, 0, hit.step);
      render(() => { const b = root.querySelector(`li.step[data-id="${id}"] > .step-form [data-act="${act}"]`); return b && !b.disabled ? b : headOf(id)(); });
    } else if (/^(else|finally)-(add|remove)$/.test(act)) {
      const [arm, what] = act.split("-");
      hit.step[arm] = what === "add" ? [] : null; render(`li.step[data-id="${id}"] > .step-form [data-act="${arm}-${what === "add" ? "remove" : "add"}"]`);
    } else { undoStack.pop(); return; }
    changed();
  });

  // Typing changes the step in place, without redrawing the outline, so the keyboard stays up.
  root.addEventListener("focusin", (e) => { if (e.target.matches('input[type="text"][data-field]')) pending = JSON.stringify(program); });
  function setField(input, value) {
    const li = input.closest("li.step"), hit = li && find(li.dataset.id);
    if (!hit) return;
    hit.step[input.dataset.field] = value;
    li.querySelector(":scope > .step-head .sum").textContent = summary(hit.step);
    for (const show of live) show();
    changed();
  }
  root.addEventListener("input", (e) => {
    const input = e.target;
    if (!input.matches('input[type="text"][data-field]')) return;
    if (pending) { remember(pending); pending = null; }
    setField(input, input.value);
    boxes.get(input.dataset.field)?.show();                  // what is typed is drawn below as it is typed
  });
  root.addEventListener("change", (e) => {
    const input = e.target;
    if (!input.matches('input[type="radio"][data-field]') || !input.checked) return;
    const li = input.closest("li.step"), hit = li && find(li.dataset.id);
    if (!hit) return;
    remember();
    hit.step[input.dataset.field] = typeof hit.step[input.dataset.field] === "boolean" ? input.value === "true" : input.value;
    building = null;
    render(`#${input.id}`);          // a loop's fields depend on its kind
    changed();
  });

  return {
    get program() { return program; },
    get selected() { return selected; },
    get canUndo() { return undoStack.length > 0; },
    find: (id) => { const hit = find(id); return hit ? hit.step : null; },
    /** Replace the whole program. keep: false leaves the undo list alone (first load). */
    load(raw, { keep = true } = {}) {
      if (keep) remember();
      program = cleanProgram(raw);
      selected = null; adding = null; pending = null; building = null;
      render();
      changed(); onSelect(null);
    },
    undo() {
      if (!undoStack.length) return;
      program = cleanProgram(JSON.parse(undoStack.pop()));
      if (selected && !find(selected)) selected = null;
      adding = null; pending = null;                          // a chosen piece stays chosen: createPieces sees to it that it is there
      render();
      changed(); onSelect(selected);
    },
    select,
    setLooks(map) { looks = map; repaint(); },
    setProblems(list) { problems = list; showProblems(); },
  };
}
