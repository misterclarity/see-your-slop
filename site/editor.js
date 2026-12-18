// The motif editor: a program shown as an outline of steps, one motif a step.
// It owns the program and the markup under `root`. The page turns the program
// into code and a pattern, and tells the editor how each step is drawn.
import { SET_OPS, blankStep, armsOf, summary } from "./emit.js";

export const KINDS = {
  fn: { label: "Function", glyph: "fn" },
  set: { label: "Set", glyph: "assign", payload: "lit" },
  call: { label: "Call", glyph: "call" },
  if: { label: "If", glyph: "branch" },
  loop: { label: "Loop", glyph: "loop" },
  ret: { label: "Return", glyph: "ret" },
  note: { label: "Note", glyph: "comment" },
};
const ORDER = ["set", "call", "if", "loop", "ret", "note", "fn"];
const LOOP_KINDS = [["each", "For each"], ["while", "While"], ["times", "Repeat"]];
const UNDO_DEPTH = 30;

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
    else if (key === "else") s.else = Array.isArray(raw.else) ? cleanList(raw.else, used, counter) : null;
    else if (typeof raw[key] === "string") s[key] = raw[key];
  }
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
  (function scan(list) { for (const s of Array.isArray(list) ? list : []) { if (s && typeof s === "object") { const m = /^n(\d+)$/.exec(s.id || ""); if (m) counter.next = Math.max(counter.next, +m[1] + 1); for (const k of ["body", "then", "else"]) scan(s[k]); } } })(raw && raw.body);
  const body = cleanList(raw && raw.body, used, counter);
  return { v: 1, next: counter.next, body };
}

/**
 * createEditor(root, { paint, onChange, onSelect })
 *   paint(canvas, { glyph, cw, payload })  draws one motif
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
  const undoStack = [];

  // ---- finding things
  function find(id, list = program.body, key = "root", inFn = false) {
    for (let index = 0; index < list.length; index++) {
      const step = list[index];
      if (step.id === id) return { step, list, index, key, inFn };
      for (const [arm, inner] of armsOf(step)) {
        const hit = find(id, inner, `${step.id}:${arm}`, inFn || step.t === "fn");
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
  function insideFunction(key) {
    if (key === "root") return false;
    const hit = find(key.split(":")[0]);
    return !!hit && (hit.inFn || hit.step.t === "fn");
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
    const ol = el("ol", { class: "steps" });
    steps.forEach((s, i) => {
      if (adding && adding.key === key && adding.index === i) ol.append(paletteItem(key, i));
      ol.append(stepItem(s, key, i, steps.length));
    });
    if (adding && adding.key === key && adding.index === steps.length) ol.append(paletteItem(key, steps.length));
    else ol.append(el("li", { class: "slot" }, el("button", { type: "button", class: "add", "data-act": "add", "data-key": key, "data-index": steps.length }, steps.length ? "+ Add a step" : "+ Add a first step here")));
    return ol;
  }
  function stepItem(s, key, index, count) {
    const open = s.id === selected;
    const li = el("li", { class: "step" + (open ? " sel" : ""), "data-id": s.id, "data-t": s.t });
    li.append(el("button", { type: "button", class: "step-head", "aria-expanded": String(open), "data-act": "select" },
      el("canvas", { class: "motif", "aria-hidden": "true" }),
      el("span", { class: "what" }, el("span", { class: "kind" }, KINDS[s.t].label), el("span", { class: "sum" }, summary(s))),
      el("span", { class: "flag", hidden: true }, "needs a look")));
    if (open) li.append(form(s, key, index, count));
    for (const [arm, list] of armsOf(s)) {
      if (s.t === "if") li.append(el("p", { class: "arm" }, arm === "then" ? "then" : "otherwise"));
      const ol = renderList(list, `${s.id}:${arm}`);
      ol.classList.add("inner", "in-" + s.t);
      li.append(ol);
    }
    return li;
  }
  function paletteItem(key, index) {
    const top = key === "root", inFn = insideFunction(key);
    const group = el("div", { class: "palette", role: "group", "aria-label": "Choose a step to add" });
    for (const t of ORDER) {
      if (t === "fn" && !top) continue;          // functions sit at the top level
      if (t === "ret" && !inFn) continue;        // return only means something inside a function
      group.append(el("button", { type: "button", "data-act": "pick", "data-kind": t, "data-key": key, "data-index": index },
        el("canvas", { class: "motif", "aria-hidden": "true", "data-look": t }), KINDS[t].label));
    }
    group.append(el("button", { type: "button", class: "quiet", "data-act": "cancel" }, "Cancel"));
    return el("li", { class: "slot" }, group);
  }

  // ---- the form of the open step
  function form(s, key, index, count) {
    const box = el("div", { class: "step-form" });
    const text = (field, label, placeholder) => {
      const id = `f-${s.id}-${field}`;
      const input = el("input", { type: "text", id, placeholder, autocapitalize: "off", autocomplete: "off", autocorrect: "off", spellcheck: "false", "data-field": field, "aria-describedby": `e-${s.id}-${field}` });
      input.value = s[field] ?? "";
      box.append(el("div", { class: "field" }, el("label", { for: id }, label), input, el("p", { class: "err", id: `e-${s.id}-${field}`, "data-for": field, hidden: true })));
    };
    const choice = (field, label, options) => {
      const seg = el("div", { class: "seg" });
      options.forEach(([value, words], i) => {
        const id = `f-${s.id}-${field}-${i}`;
        const input = el("input", { type: "radio", name: `f-${s.id}-${field}`, id, value, "data-field": field });
        input.checked = s[field] === value;
        seg.append(input, el("label", { for: id }, words));
      });
      box.append(el("div", { class: "row", role: "radiogroup", "aria-label": label }, el("span", { class: "label" }, label), seg));
    };
    switch (s.t) {
      case "fn":
        text("name", "Name", "total_value");
        text("params", "Inputs, separated by commas (optional)", "items");
        break;
      case "set":
        text("target", "Name", "total");
        choice("op", "How:  = set   += add   -= take away   *= multiply", SET_OPS.map((op) => [op, op]));
        text("value", "Value", '0   "thread"   price * count');
        break;
      case "call":
        text("fn", "What to call", "print");
        text("args", "With, separated by commas (optional)", '"Total:", total');
        break;
      case "if":
        text("cond", "Condition", "count < 5 and price > 0");
        break;
      case "loop":
        choice("kind", "Kind of loop", LOOP_KINDS);
        if (s.kind === "while") text("cond", "Keep going while", "count > 0");
        else if (s.kind === "times") { text("count", "How many times", "3"); text("item", "Name for the counter (optional)", "i"); }
        else { text("item", "Name for each one", "item"); text("list", "From", "items"); }
        break;
      case "ret":
        text("value", "Value (optional)", "total");
        break;
      default:
        text("text", "Note", "What this part does");
    }
    const tools = el("div", { class: "row tools" });
    if (s.t === "if") tools.append(el("button", { type: "button", "data-act": s.else ? "else-remove" : "else-add" }, s.else ? "Remove otherwise" : "Add otherwise"));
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
        const p = mine.find((x) => x.field === err.dataset.for && x.kind === "unread");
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
    adding = null;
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
      selected = step.id; adding = null;
      render(firstField(step.id));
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
    } else if (act === "else-add") { hit.step.else = []; render(`li.step[data-id="${id}"] > .step-form [data-act="else-remove"]`); }
    else if (act === "else-remove") { hit.step.else = null; render(`li.step[data-id="${id}"] > .step-form [data-act="else-add"]`); }
    else { undoStack.pop(); return; }
    changed();
  });

  // Typing changes the step in place, without redrawing the outline, so the keyboard stays up.
  root.addEventListener("focusin", (e) => { if (e.target.matches('input[type="text"][data-field]')) pending = JSON.stringify(program); });
  root.addEventListener("input", (e) => {
    const input = e.target;
    if (!input.matches('input[type="text"][data-field]')) return;
    const li = input.closest("li.step"), hit = li && find(li.dataset.id);
    if (!hit) return;
    if (pending) { remember(pending); pending = null; }
    hit.step[input.dataset.field] = input.value;
    li.querySelector(":scope > .step-head .sum").textContent = summary(hit.step);
    changed();
  });
  root.addEventListener("change", (e) => {
    const input = e.target;
    if (!input.matches('input[type="radio"][data-field]') || !input.checked) return;
    const li = input.closest("li.step"), hit = li && find(li.dataset.id);
    if (!hit) return;
    remember();
    hit.step[input.dataset.field] = input.value;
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
      selected = null; adding = null; pending = null;
      render();
      changed(); onSelect(null);
    },
    undo() {
      if (!undoStack.length) return;
      program = cleanProgram(JSON.parse(undoStack.pop()));
      if (selected && !find(selected)) selected = null;
      adding = null; pending = null;
      render();
      changed(); onSelect(selected);
    },
    select,
    setLooks(map) { looks = map; repaint(); },
    setProblems(list) { problems = list; showProblems(); },
  };
}
