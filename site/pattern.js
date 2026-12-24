// See Your Slop — code to pattern converter (core, no DOM).
//
// Pipeline:  source text --parser--> syntax tree --toIR--> shared tree (IR)
//            IR --buildPattern--> grid of colour indices --renderPixels--> RGBA pixels
//
// The IR is the same for Python and JavaScript. The picture is one-way:
// shapes come from statement kinds, colours from hashed names. Most of the
// text is not stored: the chart style spells function and class names and
// draws numbers given to a name, and nothing else of the names, strings and
// numbers can be read back.

// ---------------------------------------------------------------- palette
// Six colours, as recommended in the catalogue: ground, black and four inks.
export const PALETTE = [
  [248, 246, 241], // 0 ground (paper)
  [40, 38, 40],    // 1 black
  [198, 50, 43],   // 2 red
  [233, 196, 56],  // 3 yellow
  [40, 124, 78],   // 4 green
  [224, 116, 40],  // 5 orange
];
const INKS = [2, 3, 4, 5];

// Ordered triples of distinct inks. Red-led triples are listed twice so red
// stays the commonest main colour, as it is in the source charts.
const COLOURWAYS = (() => {
  const out = [];
  for (const a of INKS) for (const b of INKS) for (const c of INKS) {
    if (a === b || b === c || a === c) continue;
    out.push([a, b, c]);
    if (a === 2) out.push([a, b, c]);
  }
  return out;
})();
const DEFAULT_CW = [2, 3, 4];

function hashName(name) {
  // Case and underscores are ignored, so load_items and loadItems match.
  const s = String(name).toLowerCase().replace(/[^a-z0-9]/g, "");
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
function hashText(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export function colourway(name) {
  if (!name) return DEFAULT_CW;
  return COLOURWAYS[hashName(name) % COLOURWAYS.length];
}

// ----------------------------------------------------------------- glyphs
// '.' ground, 'O' black outline, 'A' 'B' 'C' colourway slots, 'X' payload ink.
export const GLYPHS = {
  assign: [ // square (S02); the 3x3 centre is replaced by a payload
    "OOOOOOOOO",
    "OAAAAAAAO",
    "OABBBBBAO",
    "OAB...BAO",
    "OAB...BAO",
    "OAB...BAO",
    "OABBBBBAO",
    "OAAAAAAAO",
    "OOOOOOOOO",
  ],
  call: [ // ring (S06)
    "..OOOOO..",
    ".OAAAAAO.",
    "OAABBBAAO",
    "OAB...BAO",
    "OAB.C.BAO",
    "OAB...BAO",
    "OAABBBAAO",
    ".OAAAAAO.",
    "..OOOOO..",
  ],
  branch: [ // diamond (S01)
    "....O....",
    "...OAO...",
    "..OABAO..",
    ".OAB.BAO.",
    "OAB.C.BAO",
    ".OAB.BAO.",
    "..OABAO..",
    "...OAO...",
    "....O....",
  ],
  loop: [ // square spiral (S02/S08), handed
    "AAAAAAAAA",
    "BBBBBBBBA",
    "AAAAAAABA",
    "ABBBBBABA",
    "ABAACBABA",
    "ABABBBABA",
    "ABAAAAABA",
    "ABBBBBBBA",
    "AAAAAAAAA",
  ],
  guard: [ // T-mark (S07): try / with
    "OOOOOOOOO",
    "OAAAAAAAO",
    "OABBBBBAO",
    "OOOABAOOO",
    "..OABAO..",
    "..OABAO..",
    "..OABAO..",
    "..OACAO..",
    "..OOOOO..",
  ],
  ret: [ // tooth pointing onward (S09)
    "OO.......",
    "OAOO.....",
    "OAAAOO...",
    "OABAAAOO.",
    "OABCBAAAO",
    "OABAAAOO.",
    "OAAAOO...",
    "OAOO.....",
    "OO.......",
  ],
  raise: [ // X (S05)
    "AO.....OA",
    "OAO...OAO",
    ".OAO.OAO.",
    "..OABAO..",
    "...BCB...",
    "..OABAO..",
    ".OAO.OAO.",
    "OAO...OAO",
    "AO.....OA",
  ],
  expr: [ // cross (S03)
    "...OOO...",
    "...OAO...",
    "...OAO...",
    "OOOOBOOOO",
    "OAABCBAAO",
    "OOOOBOOOO",
    "...OAO...",
    "...OAO...",
    "...OOO...",
  ],
  fn: [ // eight-pointed star (S04): start of a function
    "O...A...O",
    ".O..A..O.",
    "..OAAAO..",
    "..AABAA..",
    "AAABCBAAA",
    "..AABAA..",
    "..OAAAO..",
    ".O..A..O.",
    "O...A...O",
  ],
  reassign: [ // hollow square: a name that was already written (detail style)
    "OOOOOOOOO",
    "O.......O",
    "O.AAAAA.O",
    "O.A...A.O",
    "O.A...A.O",
    "O.A...A.O",
    "O.AAAAA.O",
    "O.......O",
    "OOOOOOOOO",
  ],
  branch2: [ // diamond with a plus: a condition joined by and / or (detail style)
    "....O....",
    "...OAO...",
    "..OABAO..",
    ".OABCBAO.",
    "OABCCCBAO",
    ".OABCBAO.",
    "..OABAO..",
    "...OAO...",
    "....O....",
  ],
  ret0: [ // hollow tooth: return with no value (detail style)
    "OO.......",
    "O.OO.....",
    "O...OO...",
    "O.....OO.",
    "O.......O",
    "O.....OO.",
    "O...OO...",
    "O.OO.....",
    "OO.......",
  ],
  jump: [ // dot (S15): pass / break / continue
    "...",
    "...",
    "...",
    "OOO",
    "OAO",
    "OOO",
    "...",
    "...",
    "...",
  ],
  comment: [ // checker (S10)
    "O.O.O", ".O.O.", "O.O.O", ".O.O.", "O.O.O", ".O.O.", "O.O.O", ".O.O.", "O.O.O",
  ],
  doc: [ // diagonal hatch (S10): docstring
    "O..O.", ".O..O", "..O..", "O..O.", ".O..O", "..O..", "O..O.", ".O..O", "..O..",
  ],
};
// The 3x3 centre of a square or a ring.
const PAYLOADS = {
  none: ["...", "...", "..."],                              // declared, no value
  lit: ["...", ".C.", "..."], num: ["...", ".C.", "..."],   // a plain value; a number
  str: ["...", "CCC", "..."],                               // text
  coll: ["C.C", "...", "C.C"],                              // a list, dict, tuple or set
  call: ["XXX", "X.X", "XXX"],                              // result of a call, in the callee's colour
  expr: [".C.", "CCC", ".C."],                              // a calculation
  fn: ["C.C", ".C.", "C.C"],                                // a function
  args0: ["...", "...", "..."], args1: ["...", ".C.", "..."], args2: [".C.", "...", ".C."],
  args3: [".C.", ".C.", ".C."], args4: ["C.C", "...", "C.C"], args5: ["C.C", ".C.", "C.C"],
};
const IMPORT_MARK = [".A.", "AAA", ".O.", ".O."];
const ASYNC_MARK = ["A.A", ".A.", ".O.", ".O."];

// Frame line colour by block kind.
export const FRAME_INK = { branch: 1, loop: 2, guard: 4, fn: 5 };

// --------------------------------------------------- syntax tree helpers
const kids = (n) => { const a = []; for (let c = n.firstChild; c; c = c.nextSibling) a.push(c); return a; };
const IDENT = new Set(["VariableName", "PropertyName", "VariableDefinition", "PropertyDefinition"]);

function firstIdent(n, code) {
  if (!n) return "";
  if (IDENT.has(n.name)) return code.slice(n.from, n.to);
  for (const c of kids(n)) { const r = firstIdent(c, code); if (r) return r; }
  return "";
}
function lastIdent(n, code) {
  if (!n) return "";
  if (IDENT.has(n.name)) return code.slice(n.from, n.to);
  if (n.name === "MemberExpression") {
    const ks = kids(n);
    for (let i = ks.length - 1; i >= 0; i--) if (IDENT.has(ks[i].name)) return code.slice(ks[i].from, ks[i].to);
  }
  return firstIdent(n, code);
}
function calleeName(call, code) {
  const callee = call.firstChild;
  if (!callee) return "";
  if (callee.name === "CallExpression") return calleeName(callee, code);
  if (callee.name === "new") return lastIdent(callee.nextSibling, code);
  return lastIdent(callee, code);
}
function countParams(fnNode) {
  const pl = kids(fnNode).find((k) => k.name === "ParamList");
  if (!pl) return IDENT.has(fnNode.firstChild?.name) ? 1 : 0; // x => ...
  const ks = kids(pl).filter((k) => k.name !== "(" && k.name !== ")");
  if (!ks.length) return 0;
  return ks.filter((k) => k.name === ",").length + 1;
}
const isExprNode = (n) => /Expression|Name$|^Number$|String|^Boolean|^None$|^null$|Literal|RegExp|^this$|^super$|^ArrowFunction$|Lambda/.test(n.name);

const LIT = /^(Number|String|TemplateString|FormatString|ContinuedString|BooleanLiteral|Boolean|None|null|RegExp|ArrayExpression|ObjectExpression|DictionaryExpression|TupleExpression|SetExpression)$/;
const FNEXPR = new Set(["ArrowFunction", "FunctionExpression"]);

function classify(n, code) {
  if (!n) return { rhs: "expr" };
  if (n.name === "AwaitExpression") return classify(kids(n).find(isExprNode), code);
  if (n.name === "CallExpression") return { rhs: "call", rhsName: calleeName(n, code) };
  if (n.name === "NewExpression") return { rhs: "call", rhsName: lastIdent(kids(n).find((k) => k.name !== "new"), code) };
  if (FNEXPR.has(n.name)) return { rhs: "fn" };
  if (LIT.test(n.name)) {
    const text = code.slice(n.from, n.to);
    if (/Number/.test(n.name)) return { rhs: "lit", lit: "num", numText: text };
    if (/String/.test(n.name)) return { rhs: "lit", lit: "str", strLen: Math.max(0, text.replace(/^[a-zA-Z]*('{3}|"{3}|['"`])/, "").length - 1), strHash: hashText(text) };
    return { rhs: "lit", lit: /Array|Object|Dictionary|Tuple|Set/.test(n.name) ? "coll" : "lit" };
  }
  if (n.name === "UnaryExpression") {           // a negative number
    const num = kids(n).find((k) => k.name === "Number");
    if (num && code.slice(n.from, n.to).trim().startsWith("-")) return { rhs: "lit", lit: "num", numText: "-" + code.slice(num.from, num.to) };
  }
  return { rhs: "expr" };
}

// How much syntax one statement holds, not counting the blocks under it.
const BLOCKY = new Set(["Body", "Block", "ClassBody", "SwitchBody"]);
function weigh(n) {
  let count = 0;
  (function walk(x) { for (const k of kids(x)) { if (BLOCKY.has(k.name)) continue; if (/^[A-Z]/.test(k.name)) count++; walk(k); } })(n);
  return count;
}
function countArgs(call) {
  const list = call && kids(call).find((k) => k.name === "ArgList");
  if (!list) return 0;
  const ks = kids(list).filter((k) => k.name !== "(" && k.name !== ")");
  return ks.length ? ks.filter((k) => k.name === ",").length + 1 : 0;
}
const isCompound = (n, code) => !!n && /\b(and|or)\b|&&|\|\|/.test(code.slice(n.from, n.to));
const hasAsync = (n) => kids(n).some((k) => k.name === "async");
// Also notes where each statement starts in the text ("at"), so a motif can be traced back to its line.
const setWeights = (out, from, n) => {
  let w;
  for (let i = from; i < out.length; i++) {
    if (out[i].weight === undefined) out[i].weight = w ??= weigh(n);
    if (out[i].at === undefined) out[i].at = n.from;
  }
};

// ------------------------------------------------------ Python tree -> IR
function pyBody(bodyNode, code, top) {
  return bodyNode ? pyStmts(kids(bodyNode), code, top) : [];
}
function pyStmts(nodes, code, top) {
  const out = [];
  let first = true;
  for (const n of nodes) {
    const k = kids(n), mark = out.length;
    const pushStmt = (x) => { out.push(x); first = false; };
    switch (n.name) {
      case "Comment": out.push({ t: "comment", len: n.to - n.from }); break;
      case "ImportStatement": {
        const txt = code.slice(n.from, n.to);
        const m = txt.match(/^\s*from\s+([.\w]+)\s+import/);
        if (m) pushStmt({ t: "import", name: m[1] });
        else for (const part of txt.replace(/^\s*import\s+/, "").split(",")) {
          const nm = part.trim().split(/\s+/)[0];
          if (nm) pushStmt({ t: "import", name: nm });
        }
        break;
      }
      case "DecoratedStatement":
        for (const x of pyStmts(k.filter((c) => c.name !== "Decorator"), code, top)) {
          if (x.t === "fn" || x.t === "class") x.decorators = k.filter((c) => c.name === "Decorator").length;
          pushStmt(x);
        }
        break;
      case "FunctionDefinition":
        pushStmt({ t: "fn", name: firstIdent(k.find((c) => c.name === "VariableName"), code),
          params: countParams(n), nested: !top, isAsync: hasAsync(n), body: pyBody(k.find((c) => c.name === "Body"), code, false) });
        break;
      case "ClassDefinition":
        pushStmt({ t: "class", name: firstIdent(k.find((c) => c.name === "VariableName"), code),
          body: pyBody(k.find((c) => c.name === "Body"), code, true) });
        break;
      case "IfStatement": case "MatchStatement": {
        const arms = [];
        const collect = (m) => { for (const c of kids(m)) { if (c.name === "Body") arms.push(pyBody(c, code, false)); else if (/Match(Body|Clause)/.test(c.name)) collect(c); } };
        collect(n);
        pushStmt({ t: "branch", name: firstIdent(k[1], code), compound: isCompound(k[1], code), arms });
        break;
      }
      case "ForStatement": {
        const iIn = k.findIndex((c) => c.name === "in");
        pushStmt({ t: "loop", name: firstIdent(k[iIn + 1] || k[1], code), arms: [pyBody(k.find((c) => c.name === "Body"), code, false)] });
        break;
      }
      case "WhileStatement":
        pushStmt({ t: "loop", name: firstIdent(k[1], code), arms: [pyBody(k.find((c) => c.name === "Body"), code, false)] });
        break;
      case "TryStatement":
        pushStmt({ t: "guard", name: "try", arms: k.filter((c) => c.name === "Body").map((b) => pyBody(b, code, false)) });
        break;
      case "WithStatement": {
        const c1 = k.find((c) => c.name === "CallExpression");
        pushStmt({ t: "guard", name: c1 ? calleeName(c1, code) : firstIdent(k[1], code), arms: [pyBody(k.find((c) => c.name === "Body"), code, false)] });
        break;
      }
      case "ReturnStatement": case "YieldStatement":
        pushStmt({ t: "ret", name: firstIdent(k[1], code), hasValue: k.length > 1 }); break;
      case "RaiseStatement":
        pushStmt({ t: "raise", name: firstIdent(k[1], code) }); break;
      case "PassStatement": case "BreakStatement": case "ContinueStatement":
        pushStmt({ t: "jump", name: n.name }); break;
      case "AssignStatement": case "UpdateStatement": {
        const exprs = k.filter(isExprNode), aug = n.name === "UpdateStatement";
        const bare = !aug && !k.some((c) => c.name === "AssignOp");      // a declaration such as  name: str
        pushStmt({ t: "assign", name: lastIdent(k[0], code), aug, ...(bare ? { rhs: "none" } : classify(exprs[exprs.length - 1], code)) });
        break;
      }
      case "ExpressionStatement": {
        let e = k[0];
        if (e && e.name === "AwaitExpression") e = kids(e).find(isExprNode) || e;
        if (e && /String/.test(e.name)) {
          if (first) out.push({ t: "doc", len: e.to - e.from }); else pushStmt({ t: "expr", name: "" });
        } else if (e && e.name === "CallExpression") pushStmt({ t: "call", name: calleeName(e, code), args: countArgs(e) });
        else pushStmt({ t: "expr", name: firstIdent(e, code) });
        break;
      }
      default:
        if (/Statement$|Definition$/.test(n.name)) pushStmt({ t: "expr", name: firstIdent(n, code) });
    }
    setWeights(out, mark, n);
  }
  return out;
}

// -------------------------------------------------- JavaScript tree -> IR
function jsParams(fnNode) { return countParams(fnNode); }
function jsFnBody(fnNode, code) {
  const block = kids(fnNode).find((c) => c.name === "Block");
  return block ? jsStmts(kids(block), code, false) : [];
}
// Function expressions with a block body found inside an expression.
function jsClosures(n, code, out = []) {
  if (!n) return out;
  for (const c of kids(n)) {
    if (FNEXPR.has(c.name)) {
      if (kids(c).some((x) => x.name === "Block")) out.push({ t: "fn", name: "", params: jsParams(c), nested: true, isAsync: hasAsync(c), body: jsFnBody(c, code) });
    } else if (c.name !== "Block" && c.name !== "ClassBody") jsClosures(c, code, out);
  }
  return out;
}
function jsArm(stmt, code) {
  if (!stmt) return [];
  return stmt.name === "Block" ? jsStmts(kids(stmt), code, false) : jsStmts([stmt], code, false);
}
const JS_STMT = /Statement$|Declaration$|^Block$/;

function jsStmts(nodes, code, top) {
  const out = [];
  for (const n of nodes) {
    const k = kids(n), mark = out.length;
    switch (n.name) {
      case "LineComment": case "BlockComment": out.push({ t: "comment", len: n.to - n.from }); break;
      case "ImportDeclaration": {
        const s = k.find((c) => c.name === "String");
        out.push({ t: "import", name: s ? code.slice(s.from + 1, s.to - 1) : firstIdent(n, code) });
        break;
      }
      case "ExportDeclaration": {
        const inner = k.filter((c) => JS_STMT.test(c.name));
        if (inner.length) out.push(...jsStmts(inner, code, top));
        else {
          const f = k.find((c) => FNEXPR.has(c.name));
          if (f && top) out.push({ t: "fn", name: "default", params: jsParams(f), nested: false, body: jsFnBody(f, code) });
          else { out.push({ t: "expr", name: "export" }); out.push(...jsClosures(n, code)); }
        }
        break;
      }
      case "FunctionDeclaration":
        out.push({ t: "fn", name: firstIdent(k.find((c) => c.name === "VariableDefinition"), code),
          params: jsParams(n), nested: !top, isAsync: hasAsync(n), body: jsFnBody(n, code) });
        break;
      case "ClassDeclaration": {
        const body = [];
        const cb = k.find((c) => c.name === "ClassBody");
        for (const m of cb ? kids(cb) : []) {
          const mk = kids(m), first = body.length;
          const nm = firstIdent(mk.find((c) => c.name === "PropertyDefinition" || c.name === "PrivatePropertyDefinition"), code) || code.slice(m.from, Math.min(m.to, m.from + 12));
          if (m.name === "MethodDeclaration") body.push({ t: "fn", name: nm, params: jsParams(m), nested: false, isAsync: hasAsync(m), body: jsFnBody(m, code) });
          else if (m.name === "PropertyDeclaration") {
            const f = mk.find((c) => FNEXPR.has(c.name));
            if (f) body.push({ t: "fn", name: nm, params: jsParams(f), nested: false, body: jsFnBody(f, code) });
            else { const ex = mk.filter(isExprNode); body.push({ t: "assign", name: nm, ...classify(ex[ex.length - 1], code) }); }
          } else if (/Comment$/.test(m.name)) body.push({ t: "comment", len: m.to - m.from });
          setWeights(body, first, m);          // members are read here, not by the loop above, so they are placed here too
        }
        out.push({ t: "class", name: firstIdent(k.find((c) => c.name === "VariableDefinition"), code), body });
        break;
      }
      case "VariableDeclaration": {
        // Split into declarators: target [= value]
        let target = null, value = null, seenEq = false;
        const flush = () => {
          if (!target) return;
          const nm = firstIdent(target, code);
          if (value && FNEXPR.has(value.name)) {
            if (top) out.push({ t: "fn", name: nm, params: jsParams(value), nested: false, isAsync: hasAsync(value), body: jsFnBody(value, code) });
            else { out.push({ t: "assign", name: nm, rhs: "fn" }); out.push({ t: "fn", name: nm, params: jsParams(value), nested: true, isAsync: hasAsync(value), body: jsFnBody(value, code) }); }
          } else if (value && value.name === "CallExpression" && calleeName(value, code) === "require") {
            const s = firstString(value, code);
            out.push({ t: "import", name: s || nm });
          } else {
            out.push({ t: "assign", name: nm, ...classify(value, code) });
            if (value) out.push(...jsClosures(value, code));
          }
          target = null; value = null; seenEq = false;
        };
        for (const c of k) {
          if (c.name === "const" || c.name === "let" || c.name === "var" || c.name === ";") continue;
          if (c.name === ",") { flush(); continue; }
          if (c.name === "Equals") { seenEq = true; continue; }
          if (!seenEq) { if (!target) target = c; } else if (!value) value = c;
        }
        flush();
        break;
      }
      case "ExpressionStatement": {
        let e = k[0];
        if (!e) break;
        if (e.name === "AwaitExpression") e = kids(e).find(isExprNode) || e;
        if (e.name === "AssignmentExpression") {
          const ek = kids(e), rhsNode = ek[ek.length - 1], nm = lastIdent(ek[0], code);
          if (FNEXPR.has(rhsNode.name) && top) out.push({ t: "fn", name: nm, params: jsParams(rhsNode), nested: false, isAsync: hasAsync(rhsNode), body: jsFnBody(rhsNode, code) });
          else { out.push({ t: "assign", name: nm, aug: ek.some((c) => c.name === "UpdateOp"), ...classify(rhsNode, code) }); out.push(...jsClosures(e, code)); }
        } else if (e.name === "CallExpression") {
          out.push({ t: "call", name: calleeName(e, code), args: countArgs(e) }); out.push(...jsClosures(e, code));
        } else if (e.name === "PostfixExpression" || (e.name === "UnaryExpression" && /^(\+\+|--)/.test(code.slice(e.from, e.to)))) {
          out.push({ t: "assign", name: firstIdent(e, code), aug: true, rhs: "expr" });
        } else if (e.name === "String") out.push({ t: "doc", len: e.to - e.from });
        else { out.push({ t: "expr", name: firstIdent(e, code) }); out.push(...jsClosures(e, code)); }
        break;
      }
      case "IfStatement": {
        const arms = []; let name = "";
        let cur = n;
        const compound = isCompound(k.find((c) => c.name === "ParenthesizedExpression"), code);
        while (cur) {
          const ck = kids(cur);
          if (!name) name = firstIdent(ck[1], code);
          const stmts = ck.filter((c) => JS_STMT.test(c.name));
          arms.push(jsArm(stmts[0], code));
          const iElse = ck.findIndex((c) => c.name === "else");
          const alt = iElse >= 0 ? ck[iElse + 1] : null;
          if (alt && alt.name === "IfStatement") cur = alt;
          else { if (alt) arms.push(jsArm(alt, code)); cur = null; }
        }
        out.push({ t: "branch", name, compound, arms });
        break;
      }
      case "SwitchStatement": {
        const arms = []; let cur = null;
        const sb = k.find((c) => c.name === "SwitchBody");
        for (const c of sb ? kids(sb) : []) {
          if (c.name === "CaseLabel" || c.name === "DefaultLabel") { cur = []; arms.push(cur); }
          else if (cur && (JS_STMT.test(c.name) || /Comment$/.test(c.name))) cur.push(...jsStmts([c], code, false));
        }
        out.push({ t: "branch", name: firstIdent(k[1], code), arms });
        break;
      }
      case "ForStatement": {
        const spec = k.find((c) => /^For(Of|In)?Spec$/.test(c.name));
        let name = "";
        if (spec) { const sk = kids(spec).filter(isExprNode); name = spec.name === "ForSpec" ? firstIdent(spec, code) : firstIdent(sk[sk.length - 1], code); }
        const body = k.filter((c) => JS_STMT.test(c.name)).pop();
        out.push({ t: "loop", name, arms: [jsArm(body, code)] });
        break;
      }
      case "WhileStatement": case "DoStatement": {
        const body = k.find((c) => JS_STMT.test(c.name));
        out.push({ t: "loop", name: firstIdent(k.find((c) => c.name === "ParenthesizedExpression"), code), arms: [jsArm(body, code)] });
        break;
      }
      case "TryStatement": {
        const arms = [];
        for (const c of k) {
          if (c.name === "Block") arms.push(jsArm(c, code));
          else if (c.name === "CatchClause" || c.name === "FinallyClause") arms.push(jsArm(kids(c).find((x) => x.name === "Block"), code));
        }
        out.push({ t: "guard", name: "try", arms });
        break;
      }
      case "ReturnStatement":
        out.push({ t: "ret", name: firstIdent(k[1], code), hasValue: k.some(isExprNode) }); out.push(...jsClosures(n, code)); break;
      case "ThrowStatement":
        out.push({ t: "raise", name: firstIdent(k[1], code) }); break;
      case "BreakStatement": case "ContinueStatement": case "DebuggerStatement":
        out.push({ t: "jump", name: n.name }); break;
      case "Block": out.push(...jsStmts(k, code, false)); break;
      case "LabeledStatement": out.push(...jsStmts(k.filter((c) => JS_STMT.test(c.name)), code, top)); break;
      default:
        if (JS_STMT.test(n.name) && n.to > n.from + 1) out.push({ t: "expr", name: firstIdent(n, code) });
    }
    setWeights(out, mark, n);
  }
  return out;
}
function firstString(n, code) {
  if (n.name === "String") return code.slice(n.from + 1, n.to - 1);
  for (const c of kids(n)) { const r = firstString(c, code); if (r) return r; }
  return "";
}

/** Syntax tree (Lezer) -> shared IR. lang is "python" or "javascript". */
export function toIR(tree, code, lang) {
  const top = kids(tree.topNode);
  return lang === "python" ? pyStmts(top, code, true) : jsStmts(top, code, true);
}

/** Share of the tree the parser could not understand (0..1). */
export function errorShare(tree, code) {
  let bad = 0;
  tree.iterate({ enter: (n) => { if (n.type.isError) bad += Math.max(1, n.to - n.from); } });
  return code.length ? Math.min(1, bad / code.length) : 0;
}

/** Guess the language from the text. */
export function guessLanguage(code) {
  const py = (code.match(/^\s*(def |elif |except|from \w[\w.]* import |import \w+\s*$|class \w+.*:\s*$)|:\s*$|\bself\b|\bNone\b|\bTrue\b|\bFalse\b/gm) || []).length;
  const js = (code.match(/\b(function|const|let|var)\b|=>|;\s*$|[{}]\s*$|\bnull\b|\bundefined\b|===/gm) || []).length;
  return py > js ? "python" : "javascript";
}

// ------------------------------------------------------------------- seeds
// A value is written into one eighth of a square and mirrored eight ways, so
// every letter and number becomes its own small four-fold motif.
//   letter  5x5, six free cells, one ink: 63 characters and blank
//   number  9x9, fifteen free cells, each empty or one of four inks: base 5,
//           lowest digit at the centre, so a bigger number reaches further out
const ORBITS5 = [[2, 2], [1, 2], [0, 2], [1, 1], [0, 1], [0, 0]];
const ORBITS9 = [[4, 4], [3, 4], [3, 3], [2, 4], [2, 3], [2, 2], [1, 4], [1, 3], [1, 2], [0, 4], [0, 3], [1, 1], [0, 2], [0, 1], [0, 0]];
export const SEED_LIMIT = 5n ** 15n;          // numbers below this are drawn exactly

function seedRows(size, orbits, digits, chars, blank = ".") {
  const g = Array.from({ length: size }, () => Array(size).fill(blank)), m = size - 1;
  orbits.forEach(([r, c], i) => {
    const d = digits[i] || 0;
    if (!d) return;
    for (const [a, b] of [[r, c], [c, r]]) for (const y of [a, m - a]) for (const x of [b, m - b]) g[y][x] = chars[d];
  });
  return g.map((row) => row.join(""));
}
/** a-z are 1 to 26, A-Z 27 to 52, 0-9 53 to 62, everything else 63. */
export const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_";
export function letterRows(ch) {
  const at = ALPHABET.indexOf(ch), v = at < 0 ? 63 : at + 1;
  return seedRows(5, ORBITS5, ORBITS5.map((_, i) => (v >> i) & 1), [".", "A"]);
}
const CUT_MARK = [".....", "..A..", ".....", "..A..", "....."];   // a name too long for its rail ends here
const INK_CHARS = [".", "2", "3", "4", "5"];                       // digit 1 red, 2 yellow, 3 green, 4 orange
function base5(value) { const d = []; for (let v = value; v > 0n; v /= 5n) d.push(Number(v % 5n)); return d; }

/** Read a number as written. Decimals keep their digits and are flagged. */
export function parseNumber(text) {
  let t = String(text).replace(/_/g, "").toLowerCase(), negative = false;
  if (t.startsWith("-")) { negative = true; t = t.slice(1); }
  t = t.replace(/[nlj]$/, "");
  let value = null, decimal = false;
  try {
    if (/^0[xob][0-9a-f]+$/.test(t) || /^\d+$/.test(t)) value = BigInt(t);
    else { decimal = true; value = BigInt(t.replace(/[^0-9]/g, "") || "0"); }
  } catch { value = null; }
  return { value, negative, decimal };
}
/** 9x9 seed of a number; null when it is too large to draw exactly. */
export function numberRows(value, blank = ".") {
  if (value === null || value < 0n || value >= SEED_LIMIT) return null;
  return seedRows(9, ORBITS9, base5(value), blank === "." ? INK_CHARS : [blank, ...INK_CHARS.slice(1)], blank);
}
/** The number whose square has the next colour in row y and column x of its seed, and in the cells that mirror it; after the last colour comes none. */
export function repaintNumber(value, y, x) {
  const a = Math.min(y, 8 - y), b = Math.min(x, 8 - x), unit = 5n ** BigInt(ORBITS9.findIndex(([r, c]) => r === Math.min(a, b) && c === Math.max(a, b))), digit = (value / unit) % 5n;
  return value + ((digit + 1n) % 5n - digit) * unit;
}
function hashRows(h1, h2) {                   // a seed that stands for a value without spelling it
  return seedRows(9, ORBITS9, base5(((BigInt(h1) << 32n) | BigInt(h2)) % SEED_LIMIT), INK_CHARS);
}
// Chart style: a number is a square holding its seed. The outline takes the
// name's colour; a decimal has open corners; a negative sits on black.
function numberSquare(text) {
  const { value, negative, decimal } = parseNumber(text);
  const inner = numberRows(value, negative ? "1" : ".") || hashRows(hashText(text), hashText(text + "#"));
  const edge = decimal ? ".AAAAAAAAA." : "AAAAAAAAAAA";
  return [edge, ...inner.map((r) => "A" + r + "A"), edge];
}
// Chart style: text is a dotted square holding a hashed seed, with a bar
// above and below, one cell for every four characters.
function textSquare(hash, length) {
  const n = Math.max(1, Math.min(11, Math.ceil(length / 4))), pad = (11 - n) >> 1;
  const bar = ".".repeat(pad) + "1".repeat(n) + ".".repeat(11 - n - pad), gap = "...........";
  const inner = hashRows(hash, hashText(String(hash)));
  const edge = "A.A.A.A.A.A";
  return [bar, gap, edge, ...inner.map((r, i) => (i % 2 ? "A" : ".") + r + (i % 2 ? "A" : ".")), edge, gap, bar];
}

// ------------------------------------------------------------------ layout
/**
 * Drawing styles.
 *   plain   structure only: one motif per statement, frames for nesting.
 *   detail  more of the code is drawn: statement weight, centre details,
 *           first use against reuse, complexity rails, repeated code on black.
 *   chart   composed like the source charts: mirrored left to right, short
 *           functions folded into medallions, classes on a filled ground.
 */
export const STYLES = ["plain", "detail", "chart"];

const COMPOUND = new Set(["branch", "loop", "guard"]);
const LEAF_GLYPH = { assign: "assign", call: "call", ret: "ret", raise: "raise", expr: "expr", jump: "jump", comment: "comment", doc: "doc" };
const SCALABLE = new Set(["assign", "call", "ret", "raise", "expr"]);
const HEAVY = 20;        // syntax nodes in one statement from which its motif is drawn double size (detail)
const norm = (name) => String(name || "").toLowerCase().replace(/[^a-z0-9.]/g, "");

function glyphAtom(glyph, cw, frames, extra = {}) {
  const scale = extra.scale || 1, rows = extra.rows;
  if (rows) return { kind: "glyph", glyph, cw, w: rows[0].length + 1, half: rows.length >> 1, frames, ...extra };
  return { kind: "glyph", glyph, cw, w: GLYPHS[glyph][0].length * scale + 1, half: scale === 2 ? 9 : 4, frames, ...extra };
}
const reach = (a) => (a.half || 4) + (a.rep ? 1 : 0);      // how far an atom extends above and below the row's axis

// A glyph's rows with its centre payload, if it has one.
function rowsOf(a) {
  if (a.rows) return a.rows;
  const rows = GLYPHS[a.glyph];
  if (!a.payload) return rows;
  const p = PAYLOADS[a.payload] || PAYLOADS.expr;
  return rows.map((s, r) => (r >= 3 && r <= 5 ? s.slice(0, 3) + p[r - 3] + s.slice(6) : s));
}

// Flatten a statement list into unbreakable atoms. Each atom carries the
// stack of frames that enclose it; frames are drawn as lines above and below.
function flatten(nodes, frames, atoms, ctx, depth) {
  const detail = ctx.style === "detail";
  for (const n of nodes) {
    if (n.t === "import") continue;
    if (n.t === "class") { flatten(n.body, frames, atoms, ctx, depth); continue; }   // a class inside a function is drawn in line
    if (COMPOUND.has(n.t) || n.t === "fn") {
      const kind = n.t, arms = kind === "fn" ? [n.body] : n.arms;
      ctx.stats.statements++;
      if (kind === "fn") ctx.stats.closures++;
      ctx.complexity += arms.length;
      const head = kind === "branch" && detail && n.compound ? "branch2" : kind;
      atoms.push(glyphAtom(head, colourway(n.name), frames, { head: true, at: n.at, weight: n.weight }));
      for (const arm of arms) {
        const f = { kind, ink: FRAME_INK[kind], half: 0 }, inner = frames.concat([f]);
        atoms.push({ kind: "open", w: 2, frames: inner, f });
        const before = atoms.length;
        ctx.stats.maxDepth = Math.max(ctx.stats.maxDepth, depth + 1);
        flatten(arm, inner, atoms, ctx, depth + 1);
        if (atoms.length === before) atoms.push({ kind: "blank", w: 3, frames: inner });
        atoms.push({ kind: "close", w: 2, frames: inner, f });
      }
      continue;
    }
    let glyph = LEAF_GLYPH[n.t];
    if (!glyph) continue;
    if (n.t === "comment") ctx.stats.comments++; else if (n.t !== "doc") ctx.stats.statements++;
    const extra = { at: n.at, weight: n.weight };
    if (n.t === "assign") {
      extra.payload = detail && n.rhs === "lit" ? n.lit || "lit" : n.rhs || "expr";
      extra.payloadInk = colourway(n.rhsName)[0];
      if (detail) {                       // a name written before in this function is drawn hollow
        const key = norm(n.name);
        if (n.aug || ctx.seen.has(key)) glyph = "reassign";
        ctx.seen.add(key);
      }
    }
    if (ctx.style === "chart" && n.t === "assign" && n.rhs === "lit") {
      if (n.lit === "num") { extra.rows = numberSquare(n.numText); extra.square = "number"; }
      else if (n.lit === "str") { extra.rows = textSquare(n.strHash, n.strLen); extra.square = "text"; }
    }
    if (detail) {
      if (n.t === "call") extra.payload = "args" + Math.min(5, n.args || 0);
      if (n.t === "ret" && !n.hasValue) glyph = "ret0";
      if (SCALABLE.has(n.t) && n.weight >= HEAVY) extra.scale = 2;
    }
    // The signature used to find repeated code is the same in every style.
    extra.sig = [n.t, colourway(n.name).join(""), n.rhs || "", n.rhs === "call" ? extra.payloadInk : ""].join(":");
    atoms.push(glyphAtom(glyph, colourway(n.name), frames, extra));
  }
}

// Frame half-heights: a frame sits 2 cells outside the tallest thing in it.
function sizeFrames(atoms) {
  const open = [];
  const grow = (h) => { if (open.length) open[open.length - 1].half = Math.max(open[open.length - 1].half, h + 2); };
  for (const a of atoms) {
    if (a.kind === "open") { a.f.half = 6; open.push(a.f); }
    else if (a.kind === "close") grow(open.pop().half);
    else grow(reach(a));
  }
}

function wrapAtoms(atoms, avail) {
  // Rows should not start or end on a stub, so atoms are placed in glued runs.
  // Strong glue: never break right after a frame opens or just before it
  // closes. Weak glue: keep a block header with its frame. A run too long for
  // a row falls back from weak glue to strong glue, then to single atoms.
  const at = (j) => j > 0 && j < atoms.length;
  const strong = (j) => at(j) && (atoms[j].kind === "close" || atoms[j - 1].kind === "open");
  const weak = (j) => strong(j) || (at(j) && atoms[j - 1].head && atoms[j].kind === "open");
  const run = (i, glue) => { let w = atoms[i].w, j = i + 1; for (; glue(j); j++) w += atoms[j].w; return [w, j]; };
  const rows = [[]];
  let x = 0;
  for (let i = 0; i < atoms.length;) {
    let [w, end] = run(i, weak);
    if (w > avail) [w, end] = run(i, strong);
    if (w > avail) [w, end] = [atoms[i].w, i + 1];
    if (rows[rows.length - 1].length && x + w > avail) { rows.push([]); x = 0; }
    for (; i < end; i++) rows[rows.length - 1].push(atoms[i]);
    x += w;
  }
  return rows;
}

class Grid {
  constructor(w) { this.w = w; this.rows = []; }
  ensure(h) { while (this.rows.length < h) this.rows.push(new Uint8Array(this.w)); }
  set(x, y, c) { if (x < 0 || x >= this.w || y < 0) return; this.ensure(y + 1); this.rows[y][x] = c; }
  get h() { return this.rows.length; }
}

// Stamp glyph rows onto the grid. dark: on a black ground the outline is drawn
// white. ground: an ink equal to the ground colour is drawn white, so it shows.
function stamp(grid, rows, x, y, cw, { payloadInk = 0, scale = 1, dark = false, ground = 0, flipV = false } = {}) {
  const H = rows.length, W = rows[0].length;
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const ch = rows[flipV ? H - 1 - r : r][c];
    if (ch === ".") continue;
    let ink = ch === "O" ? (dark ? 0 : 1) : ch === "A" ? cw[0] : ch === "B" ? cw[1] : ch === "C" ? cw[2] : ch >= "0" && ch <= "9" ? +ch : payloadInk;
    if (ground && ink === ground) ink = 0;
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) grid.set(x + c * scale + dx, y + r * scale + dy, ink);
  }
}

// ---- rails: rows outermost first; each maps a column to an ink, or -1 for none
const solid = (ink) => () => ink;
const dotted = (ink) => (i) => (i % 2 ? -1 : ink);
function railFor(sec, style) {
  if (!sec.fn) return [dotted(1)];                         // code outside any function
  const [A, B] = sec.cw;
  if (style === "detail") {                                // teeth grow with the number of branches, loops and handlers
    const c = sec.complexity;
    if (c <= 2) return [solid(1), solid(A), dotted(B)];
    if (c <= 7) return [solid(1), solid(A), (i) => (i % 4 < 3 ? B : -1), (i) => (i % 4 === 1 ? B : -1)];
    return [solid(1), solid(A), (i) => (i % 6 < 5 ? B : -1), (i) => (i % 6 > 0 && i % 6 < 4 ? B : -1), (i) => (i % 6 === 2 ? B : -1)];
  }
  if (style === "chart") {                                 // a black line, room for the name in 5x5 letters, a dotted line
    const none = () => -1;
    return [solid(1), none, none, none, none, none, none, none, dotted(B)];
  }
  return [solid(1), solid(A), dotted(B)];
}

// Draw one band: a function, or a run of loose statements. Returns the next y.
// A function is a closed panel: rails above and below, spines at the sides.
// When it is too long for the page it wraps into several rows inside the panel.
// toAxis (chart): the band runs to the right edge, which is the mirror line, and
// short rows are pushed against it; the mirror image closes the panel.
function drawBand(grid, x0, y0, avail, sec, { toAxis = false, ground = 0, labels = null, boxes = null } = {}) {
  const atoms = sec.atoms, rail = sec.rail, R = rail.length;
  const paint = (ink) => (ground && ink === ground ? 0 : ink);
  sizeFrames(atoms);
  const rows = wrapAtoms(atoms, avail - 4);
  const widthOf = (row) => row.reduce((s, a) => s + a.w, 0);
  let bandW = rows.length === 1 ? widthOf(rows[0]) + (toAxis ? 2 : 3) : avail;
  const named = toAxis && sec.fn && sec.name;          // chart style: the rails spell the function's name
  if (named) bandW = Math.min(avail, Math.max(bandW, Math.ceil((lettersThatFit(sec.name, 2 * avail - 4) * 6 + 3) / 2)));
  const left = toAxis ? x0 + avail - bandW : x0;
  let y = y0;
  if (sec.marks && sec.marks.length) {                     // sprigs standing on the top rail
    sec.marks.forEach((m, i) => stamp(grid, m, left + 2 + i * 4, y, sec.cw, { ground }));
    y += 4;
  }
  const top = y;
  y += R;
  for (const row of rows) {
    let half = 4;
    for (const a of row) { half = Math.max(half, reach(a)); for (const f of a.frames) half = Math.max(half, f.half); }
    const axis = y + 1 + half;
    let x = toAxis ? left + bandW - widthOf(row) : left + 2;
    for (const a of row) {
      for (let c = 0; c < a.w; c++) for (const f of a.frames) {
        if (a.kind === "close" && f === a.f && c === 1) continue;    // the gap after the frame
        grid.set(x + c, axis - f.half, paint(f.ink)); grid.set(x + c, axis + f.half, paint(f.ink));
      }
      if (a.kind === "open" || a.kind === "close") {
        for (let r = -a.f.half; r <= a.f.half; r++) grid.set(x, axis + r, paint(a.f.ink));
      } else if (a.kind === "glyph") {
        if (a.rep) for (let c = 0; c < a.w; c++) for (let r = -reach(a); r <= reach(a); r++) grid.set(x + c, axis + r, 1);
        stamp(grid, rowsOf(a), x, axis - a.half, a.cw, { payloadInk: a.payloadInk || a.cw[2], scale: a.scale || 1, dark: !!a.rep, ground });
        if (boxes && a.at !== undefined) boxes.push({ at: a.at, glyph: a.square || a.glyph, x, y: axis - reach(a), w: a.w - 1, h: 2 * reach(a) + 1 });
      } else if (a.kind === "params") {
        const n = a.n, ys = n === 1 ? [0] : n === 2 ? [-2, 2] : n === 3 ? [-3, 0, 3] : n === 4 ? [-3, -1, 1, 3] : [-4, -2, 0, 2, 4];
        for (const dy of ys) grid.set(x, axis + dy, paint(a.cw[1]));
      }
      x += a.w;
    }
    y = axis + half + 3;           // clear row, gap row, then the next row
  }
  y -= 1;                          // first row of the bottom rail
  const bottom = y + R - 1;
  for (let i = 0; i < bandW; i++) for (let r = 0; r < R; r++) {
    const ink = rail[r](i);
    if (ink < 0) continue;
    grid.set(left + i, top + r, paint(ink)); grid.set(left + i, bottom - r, paint(ink));
  }
  if (sec.fn) for (let r = top; r <= bottom; r++) { grid.set(left, r, 1); if (!toAxis) grid.set(left + bandW - 1, r, 1); }
  if (named && labels) for (const y of [top + 2, bottom - 6]) labels.push({ text: sec.name, y, span: 2 * bandW - 4, ink: sec.cw[0], ground });
  if (boxes && sec.at !== undefined) boxes.push({ at: sec.at, glyph: "panel", x: left, y: top, w: bandW, h: bottom - top + 1, band: true });
  return bottom + 1;
}
const lettersThatFit = (name, cells) => Math.min([...name].length, Math.max(1, Math.floor((cells + 1) / 6)));

// Chart style: a function of one to three plain statements is folded into a
// four-fold medallion on the mirror line, with its name spelled above and
// below. Only the left half is drawn here; the mirror supplies the right half.
function drawMedallion(grid, axisX, y0, sec, { ground = 0, labels = null, span = 44, boxes = null } = {}) {
  const cw = sec.cw, L = sec.medallion;
  const slots = L.length === 1 ? { top: L[0], side: L[0] } : { top: L[0], side: L[1], corner: L[2] };
  const m0 = y0 + 6, xOut = axisX - 20, xIn = axisX - 10, r0 = m0 + 3;
  const put = (a, x, y, flipV) => {
    const rows = rowsOf({ glyph: a.glyph, payload: a.payload });      // always the 9x9 form, so it fits its slot
    stamp(grid, rows, x + ((9 - rows[0].length) >> 1), y, a.cw, { payloadInk: a.payloadInk || a.cw[2], ground, flipV });
    if (boxes && a.at !== undefined) boxes.push({ at: a.at, glyph: a.glyph, x, y, w: 9, h: 9 });
  };
  const star = { glyph: "fn", cw, at: sec.at };
  for (const [flipV, yEdge, yMid] of [[false, r0, r0 + 10], [true, r0 + 31, r0 + 21]]) {
    put(star, xIn, yMid, flipV);
    put(slots.top, xIn, yEdge, flipV);
    put(slots.side, xOut, yMid, flipV);
    if (slots.corner) put(slots.corner, xOut, yEdge, flipV);
  }
  const left = axisX - 23, bottom = m0 + 45, inner = ground && cw[0] === ground ? 0 : cw[0];
  for (let x = left; x < axisX; x++) {
    if ((x - left) % 2 === 0) { grid.set(x, m0, 1); grid.set(x, bottom, 1); }
    if (x > left) { grid.set(x, m0 + 1, inner); grid.set(x, bottom - 1, inner); }
  }
  for (let y = m0; y <= bottom; y++) {
    if ((y - m0) % 2 === 0) grid.set(left, y, 1);
    if (y > m0 && y < bottom) grid.set(left + 1, y, inner);
  }
  grid.ensure(bottom + 7);
  if (labels && sec.name) for (const y of [y0, bottom + 2]) labels.push({ text: sec.name, y, span, ink: cw[0], ground });
  if (boxes && sec.at !== undefined) boxes.push({ at: sec.at, glyph: "medallion", x: left, y: y0, w: axisX - left, h: bottom + 7 - y0, band: true });
  return bottom + 7;
}

// ---- planning: turn the tree into sections (bands, classes) before drawing
function plan(nodes, ctx) {
  const out = [], seen = new Set();          // names already assigned by loose statements at this level
  let loose = [];
  const flush = () => {
    if (!loose.length) return;
    const atoms = [], c = { style: ctx.style, stats: ctx.stats, seen, complexity: 0 };
    flatten(loose, [], atoms, c, 0);
    loose = [];
    if (atoms.length) out.push({ atoms, cw: DEFAULT_CW, fn: false, name: "", complexity: c.complexity });
  };
  for (const n of nodes) {
    if (n.t === "import") continue;
    if (n.t === "fn" && !n.nested) {
      flush();
      ctx.stats.functions++; ctx.stats.statements++;
      const cw = colourway(n.name), atoms = [glyphAtom("fn", cw, [], { head: true, at: n.at })];
      if (n.params > 0) atoms.push({ kind: "params", w: 2, n: Math.min(5, n.params), cw, frames: [] });
      const c = { style: ctx.style, stats: ctx.stats, seen: new Set(), complexity: 0 };
      flatten(n.body, [], atoms, c, 0);
      out.push({ atoms, cw, fn: true, name: n.name, at: n.at, complexity: c.complexity, decorators: n.decorators || 0, isAsync: !!n.isAsync });
    } else if (n.t === "class") {
      flush();
      ctx.stats.classes++; ctx.stats.statements++;
      out.push({ cls: true, cw: colourway(n.name), name: n.name, at: n.at, sections: plan(n.body, ctx) });
    } else loose.push(n);
  }
  flush();
  return out;
}
const bandsOf = (secs) => secs.flatMap((s) => (s.cls ? bandsOf(s.sections) : [s]));

// Motifs that sit in a run of four which occurs more than once are "repeated".
// A run is four statements in a row inside one block: block headers, frame
// edges and the end of a function all end it. Comments do not.
const RUN = 4;
function markRepeats(bands, flag) {
  const seqs = [];
  for (const b of bands) {
    let cur = [];
    for (const a of b.atoms) {
      if (a.kind === "glyph" && !a.head) { if (a.glyph !== "comment" && a.glyph !== "doc") cur.push(a); }
      else if (a.kind !== "params" && cur.length) { seqs.push(cur); cur = []; }
    }
    if (cur.length) seqs.push(cur);
  }
  const seen = new Map();
  const keyAt = (s, i) => s.slice(i, i + RUN).map((a) => a.sig).join("|");
  for (const s of seqs) for (let i = 0; i + RUN <= s.length; i++) seen.set(keyAt(s, i), (seen.get(keyAt(s, i)) || 0) + 1);
  let total = 0, rep = 0;
  for (const s of seqs) {
    const mark = new Uint8Array(s.length);
    for (let i = 0; i + RUN <= s.length; i++) if (seen.get(keyAt(s, i)) > 1) mark.fill(1, i, i + RUN);
    s.forEach((a, i) => { if (mark[i]) { rep++; if (flag) a.rep = true; } });
    total += s.length;
  }
  return total ? rep / total : 0;
}

function drawSections(grid, secs, x0, y, avail, o) {
  const chart = o.style === "chart";
  for (const sec of secs) {
    if (sec.cls) {
      const cw = sec.cw, top = y;
      if (chart) {
        // A class is a filled field with its name in white at the top and the
        // bottom. Measure it on a scratch grid, fill, then draw.
        const inner = { ...o, ground: cw[0] };
        const end = drawSections(new Grid(grid.w), sec.sections, x0 + 3, y + 9, avail - 3, { ...inner, labels: null, boxes: null });
        const bottom = end + 6;
        for (let r = top; r <= bottom; r++) for (let x = x0; x < x0 + avail; x++) grid.set(x, r, r === top || r === bottom || x === x0 ? 1 : cw[0]);
        drawSections(grid, sec.sections, x0 + 3, y + 9, avail - 3, inner);
        if (o.labels && sec.name) for (const ly of [top + 2, end]) o.labels.push({ text: sec.name, y: ly, span: 2 * avail - 6, ink: 0, ground: cw[0] });
        if (o.boxes && sec.at !== undefined) o.boxes.push({ at: sec.at, glyph: "class", x: x0, y: top, w: avail, h: bottom - top + 1, band: true });
        y = bottom + 4;
      } else {
        const bottom = drawSections(grid, sec.sections, x0 + 3, y + 3, avail - 6, o);
        for (let i = 0; i < avail; i++) {      // panel frame: black outside, the class colour inside
          grid.set(x0 + i, top, 1); grid.set(x0 + i, bottom, 1);
          if (i > 0 && i < avail - 1) { grid.set(x0 + i, top + 1, cw[0]); grid.set(x0 + i, bottom - 1, cw[0]); }
        }
        for (let r = top; r <= bottom; r++) {
          grid.set(x0, r, 1); grid.set(x0 + avail - 1, r, 1);
          if (r > top && r < bottom) { grid.set(x0 + 1, r, cw[0]); grid.set(x0 + avail - 2, r, cw[0]); }
        }
        if (o.boxes && sec.at !== undefined) o.boxes.push({ at: sec.at, glyph: "class", x: x0, y: top, w: avail, h: bottom - top + 1, band: true });
        y = bottom + 4;
      }
    } else if (chart && sec.medallion) y = drawMedallion(grid, x0 + avail, y, sec, { ground: o.ground || 0, labels: o.labels, span: 2 * avail - 4, boxes: o.boxes }) + 2;
    else y = drawBand(grid, x0, y, avail, sec, { toAxis: chart, ground: o.ground || 0, labels: o.labels, boxes: o.boxes }) + 2;
  }
  return y;
}

/**
 * IR -> pattern grid.
 * options: width in cells; style, one of STYLES.
 * Returns { w, h, cells (Uint8Array, row-major colour indices), stats, boxes }.
 * boxes: where each statement was drawn, as { at, glyph, x, y, w, h } in cells,
 * with "at" the statement's position in the text and "glyph" the motif drawn
 * there. band: true marks a whole function (glyph "panel" or "medallion") or
 * a whole class (glyph "class").
 */
export function buildPattern(ir, { width = 80, style = "plain" } = {}) {
  const chart = style === "chart", detail = style === "detail";
  const W = chart ? Math.max(80, width) & ~1 : width;      // the chart style is mirrored: it needs an even width and room
  const gw = chart ? W / 2 : W, grid = new Grid(gw), margin = 2;
  const avail = chart ? gw - margin : gw - 2 * margin;
  const stats = { statements: 0, functions: 0, classes: 0, closures: 0, comments: 0, maxDepth: 0, imports: [] };

  const secs = plan(ir, { style, stats });
  const bands = bandsOf(secs);
  stats.repeatShare = markRepeats(bands, detail);
  for (const b of bands) {
    b.rail = railFor(b, style);
    if (detail && b.fn) b.marks = [...Array(Math.min(6, b.decorators)).fill(IMPORT_MARK), ...(b.isAsync ? [ASYNC_MARK] : [])];
    if (chart && b.fn) {
      const leaves = b.atoms.filter((a) => a.kind === "glyph" && !a.head && a.glyph !== "comment" && a.glyph !== "doc");
      if (leaves.length >= 1 && leaves.length <= 3 && !b.atoms.some((a) => a.kind === "open")) b.medallion = leaves;
    }
  }

  // Imports are a fringe of sprigs standing on a line at the top of the page.
  const imports = ir.filter((n) => n.t === "import"), boxes = [];
  stats.imports = imports.map((n) => n.name);
  let y = margin;
  if (imports.length) {
    const perRow = Math.max(1, Math.floor((avail - 1) / 4));
    for (let i = 0; i < imports.length; i += perRow) {
      const row = imports.slice(i, i + perRow), start = chart ? margin + avail - row.length * 4 : margin + 1;
      row.forEach(({ name, at }, j) => { stamp(grid, IMPORT_MARK, start + j * 4, y, colourway(name)); boxes.push({ at, glyph: "import", x: start + j * 4, y, w: 3, h: 4 }); });
      y += 4;
      const len = Math.min(avail, row.length * 4 + 1);
      for (let k = 0; k < len; k++) grid.set(chart ? margin + avail - 1 - k : margin + k, y, 1);
      y += 2;
    }
    y += 1;
  }
  const labels = [];                      // names, spelled after mirroring so they read left to right
  drawSections(grid, secs, margin, y, avail, { style, ground: 0, labels, boxes });
  if (chart) for (const b of [...boxes]) boxes.push({ ...b, x: W - b.x - b.w });    // the mirrored half

  const h = Math.max(grid.h + margin, margin * 2 + 9);
  const cells = new Uint8Array(W * h);
  grid.rows.forEach((row, r) => {
    cells.set(row, r * W);
    if (chart) for (let x = 0; x < gw; x++) cells[r * W + W - 1 - x] = row[x];
  });
  for (const label of labels) {           // centred on the mirror line; a name too long is cut and marked
    const fit = Math.max(1, Math.floor((label.span + 1) / 6)), chars = [...label.text];
    const glyphs = (chars.length > fit ? chars.slice(0, fit - 1) : chars).map(letterRows);
    if (chars.length > fit) glyphs.push(CUT_MARK);
    const ink = label.ground && label.ink === label.ground ? 0 : label.ink;
    let x = (W >> 1) - ((glyphs.length * 6 - 1) >> 1);
    for (const g of glyphs) {
      for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) if (g[r][c] !== "." && label.y + r < h) cells[(label.y + r) * W + x + c] = ink;
      x += 6;
    }
  }
  return { w: W, h, cells, stats, boxes };
}

/**
 * The same program as strands, for 3D (strand.js): its functions, and the loose code between them, in the order they are
 * read. The motifs are those of the "detail" style. Returns { stats, strands }, each strand being
 * { fn, name, at, cw, cls, params, items }: whether it is a function, the three colours of its name, and `cls`, the class
 * it belongs to, as { name, at, cw }. The items of a strand, in order:
 *   { kind: "sign", glyph, at, cw, rows, level, twice }   a statement: its three colours, its motif as rows of inks, how much
 *                                there is in it, from 0 to 3, and whether it is in a run of statements that occurs more than once
 *   { kind: "sprig", at, cw, rows }   an import
 *   { kind: "open", block }, { kind: "close", block }   a block begins and ends: { kind, ink }, ink as in FRAME_INK
 */
export function strandsOf(ir) {
  const imports = ir.filter((n) => n.t === "import"), stats = { statements: 0, functions: 0, classes: 0, closures: 0, comments: 0, maxDepth: 0, imports: imports.map((n) => n.name) }, found = [];
  (function walk(secs, cls) { for (const s of secs) if (s.cls) walk(s.sections, { name: s.name, at: s.at, cw: s.cw }); else found.push({ band: s, cls }); })(plan(ir, { style: "detail", stats }), null);
  stats.repeatShare = markRepeats(found.map(({ band }) => band), true);
  const drawn = (rows, cw, how) => { const g = new Grid(rows[0].length); g.ensure(rows.length); stamp(g, rows, 0, 0, cw, how); return g.rows; };
  const strands = found.map(({ band, cls }) => ({
    fn: band.fn, name: band.name, at: band.at, cw: band.cw, cls, params: band.atoms.find((a) => a.kind === "params")?.n || 0,
    items: band.atoms.slice(band.fn ? 1 : 0).flatMap((a) => a.kind === "glyph" ? [{ kind: "sign", glyph: a.glyph, at: a.at, cw: a.cw, level: WEIGHTS.filter((w) => (a.weight || 0) >= w).length, twice: !!a.rep, rows: drawn(rowsOf(a), a.cw, { payloadInk: a.payloadInk || a.cw[2] }) }]
      : a.kind === "open" || a.kind === "close" ? [{ kind: a.kind, block: a.f }] : []),
  }));
  if (imports.length) {
    const sprigs = imports.map(({ name, at }) => ({ kind: "sprig", at, cw: colourway(name), rows: drawn(IMPORT_MARK, colourway(name), {}) }));
    if (strands.length && !strands[0].fn && !strands[0].cls) strands[0].items.unshift(...sprigs); else strands.unshift({ fn: false, name: "", at: undefined, cw: DEFAULT_CW, cls: null, params: 0, items: sprigs });
  }
  return { stats, strands };
}
const WEIGHTS = [5, 10, HEAVY];              // from how many syntax nodes a statement counts as soft, strong and loud

/**
 * The functions and classes that are drawn as a panel of their own, in order:
 * [{ name, at, kind: "fn" | "class" }]. A method is named Class · method.
 */
export function outline(ir) {
  const out = [];
  (function walk(nodes, prefix) {
    for (const n of nodes) {
      if (n.t === "class") { out.push({ name: prefix + (n.name || "(no name)"), at: n.at, kind: "class" }); walk(n.body, prefix + (n.name || "?") + " · "); }
      else if (n.t === "fn" && !n.nested) out.push({ name: prefix + (n.name || "(no name)"), at: n.at, kind: "fn" });
    }
  })(ir, "");
  return out;
}

/** The statement drawn at a cell: the smallest box around it, or null. */
export function boxAt(boxes, x, y) {
  let best = null;
  for (const b of boxes) {
    if (x < b.x - 1 || x > b.x + b.w || y < b.y - 1 || y > b.y + b.h) continue;      // one cell of slack for fingers
    if (!best || b.w * b.h < best.w * best.h) best = b;
  }
  return best;
}

// ---------------------------------------------------------------- pixels
/**
 * Grid -> RGBA pixels drawn like a printed chart: cells, a thin line per cell
 * and a bold line every 10 cells. Line widths grow with the cell size.
 * Pass { grid: false } for bare cells (used by the legend).
 */
export function renderPixels({ w, h, cells }, cell = 10, { grid = true } = {}) {
  const t = grid ? Math.max(1, Math.round(cell / 12)) : 0;
  const tb = grid ? Math.max(t, Math.round(cell / 6)) : 0;
  const W = w * cell + t, H = h * cell + t, ten = cell * 10;
  const data = new Uint8ClampedArray(W * H * 4);
  const thin = cell >= 6 ? [222, 219, 212] : PALETTE[0], bold = [150, 146, 140];
  for (let y = 0; y < H; y++) {
    const cy = Math.min(h - 1, (y / cell) | 0), onRow = y % cell < t, boldRow = y % ten < tb;
    for (let x = 0; x < W; x++) {
      let c;
      if (boldRow || x % ten < tb) c = bold;
      else if (onRow || x % cell < t) c = thin;
      else c = PALETTE[cells[cy * w + Math.min(w - 1, (x / cell) | 0)]];
      const i = (y * W + x) * 4;
      data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
    }
  }
  return { width: W, height: H, data };
}

// ------------------------------------------------------------- PNG output
// Patterns from real files are far taller than a canvas can hold, so the page
// writes PNG files itself: 8-bit palette images, any height, very small.

/** The six pattern colours, then the thin and the bold grid line. */
export const IMAGE_PALETTE = [...PALETTE, [222, 219, 212], [150, 146, 140]];

/**
 * Rows [from, to) of the grid as PNG scanlines of palette indices. Each line
 * starts with the PNG filter byte 0. Draws the same picture as renderPixels.
 */
export function renderIndexed({ w, h, cells }, cell = 10, { from = 0, to = h, close = false } = {}) {
  const t = lineWidth(cell), tb = Math.max(t, Math.round(cell / 6));
  // The closing grid line belongs to the last rows; `close` adds it to rows that are saved as a picture of their own.
  const W = w * cell + t, H = (to - from) * cell + (to >= h || close ? t : 0), ten = cell * 10, stride = W + 1;
  const THIN = cell >= 6 ? 6 : 0, BOLD = 7;
  const raw = new Uint8Array(stride * H);
  const boldLine = new Uint8Array(stride).fill(BOLD); boldLine[0] = 0;
  const thinLine = new Uint8Array(stride), line = new Uint8Array(stride);
  for (let x = 0; x < W; x++) thinLine[x + 1] = x % ten < tb ? BOLD : THIN;
  let built = -1;
  for (let y = 0; y < H; y++) {
    const gy = from * cell + y;                       // y in the whole picture
    let src = line;
    if (gy % ten < tb) src = boldLine;
    else if (gy % cell < t) src = thinLine;
    else {
      const cy = Math.min(h - 1, (gy / cell) | 0);
      if (cy !== built) {
        for (let x = 0; x < W; x++) line[x + 1] = x % ten < tb ? BOLD : x % cell < t ? THIN : cells[cy * w + Math.min(w - 1, (x / cell) | 0)];
        built = cy;
      }
    }
    raw.set(src, y * stride);
  }
  return { width: W, height: H, raw };
}

// ---- saving ----------------------------------------------------------------
// A saved picture is drawn with larger cells than the one on screen, so that it stays sharp when zoomed
// into. A long pattern would then be too large for one image, so it is saved as several.
const lineWidth = (cell) => Math.max(1, Math.round(cell / 12));
export const SAVE_CELL = 40;        // pixels a cell where the pattern is short enough
export const SHARP_CELL = 16;       // never fewer: a motif of nine cells is then 144 pixels across
export const SAVE_PIXELS = 36e6;    // most pixels in one image, which phones and tablets open without trouble
export const SAVE_SIDE = 30000;     // longest side of one image; some viewers stop at 32,767

/**
 * How to save a pattern as PNG images: { cell, width, parts: [{ from, to, height }] }, sizes in pixels and
 * from/to in rows. One image where its cells can be SHARP_CELL pixels or more; otherwise several at
 * SHARP_CELL, cut in an empty row between two panels where there is one, else between two rows of motifs.
 */
export function saveParts({ w, h, cells, boxes = [] }, { pixels = SAVE_PIXELS, side = SAVE_SIDE } = {}) {
  const size = (cell, from, to) => ({ from, to, height: (to - from) * cell + lineWidth(cell) });
  const whole = Math.min(SAVE_CELL, Math.floor(Math.sqrt(pixels / (w * h))), Math.floor(side / h));
  if (whole >= SHARP_CELL) return { cell: whole, width: w * whole + lineWidth(whole), parts: [size(whole, 0, h)] };

  const cell = SHARP_CELL, most = Math.max(20, Math.min(Math.floor(pixels / (w * cell * cell)), Math.floor(side / cell)));
  // A cut at row r puts row r first in the next image. It harms nothing next to an empty row,
  // and little where no motif lies across it (a frame's side lines carry on in the next image).
  const empty = new Uint8Array(h + 1), across = new Uint8Array(h + 1);
  for (let r = 0; r < h; r++) { let x = 0; while (x < w && !cells[r * w + x]) x++; empty[r] = x === w ? 1 : 0; }
  for (const b of boxes) if (!b.band) for (let r = b.y + 1; r < Math.min(h, b.y + b.h); r++) across[r] = 1;
  const nearest = (ok, low, high, aim) => {
    for (let d = 0; aim - d >= low || aim + d <= high; d++) {
      if (aim - d >= low && aim - d <= high && ok(aim - d)) return aim - d;
      if (d && aim + d <= high && aim + d >= low && ok(aim + d)) return aim + d;
    }
    return 0;
  };
  const parts = [];
  for (let from = 0; from < h;) {
    const left = h - from, aim = from + Math.ceil(left / Math.ceil(left / most));    // even shares of what is left
    let to = h;
    if (aim < h) {
      const high = Math.min(h - 1, from + most);
      to = nearest((r) => empty[r] || empty[r - 1], from + Math.ceil((aim - from) / 2), high, aim)
        || nearest((r) => !across[r], from + 1, high, aim) || aim;
    }
    parts.push(size(cell, from, to));
    from = to;
  }
  return { cell, width: w * cell + lineWidth(cell), parts };
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  return table;
})();
function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < 8 + data.length; i++) crc = CRC_TABLE[(crc ^ out[i]) & 255] ^ (crc >>> 8);
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
  return out;
}
/** Indexed scanlines -> PNG Blob. Needs CompressionStream (all current browsers, Node 18+). */
export async function encodePNG({ width, height, raw }, palette = IMAGE_PALETTE) {
  const head = new Uint8Array(13), view = new DataView(head.buffer);
  view.setUint32(0, width); view.setUint32(4, height);
  head[8] = 8; head[9] = 3;                           // 8 bits per pixel, palette colour
  const zipped = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk("IHDR", head),
    pngChunk("PLTE", new Uint8Array(palette.flat())), pngChunk("IDAT", zipped), pngChunk("IEND", new Uint8Array(0))], { type: "image/png" });
}

// Small grids for the legend: one letter, and a number or text square as the chart style draws it.
function gridOf(rows, cw) {
  const w = rows[0].length + 2, h = rows.length + 2, g = new Grid(w);
  g.ensure(h);
  stamp(g, rows, 1, 1, cw);
  const cells = new Uint8Array(w * h);
  g.rows.forEach((row, r) => cells.set(row, r * w));
  return { w, h, cells };
}
export function letterGrid(ch, ink = 2) { return gridOf(letterRows(ch), [ink, ink, ink]); }
export function squareGrid(text, kind = "number", cw = [2, 3, 4]) {
  return gridOf(kind === "text" ? textSquare(hashText(text), text.length) : numberSquare(text), cw);
}

// A class is a panel with panels in it, and has no motif in a pattern. In the outline of the editor it is a small one: the double frame, and a star for its methods.
const CLASS_MARK = ["OOOOOOOOO", "OAAAAAAAO", "OA..B..AO", "OA.BCB.AO", "OABC.CBAO", "OA.BCB.AO", "OA..B..AO", "OAAAAAAAO", "OOOOOOOOO"];
/** A single glyph as a small grid, for the legend. options: scale 2, dark (black ground). */
export function glyphGrid(glyph, cw = DEFAULT_CW, payload, { scale = 1, dark = false } = {}) {
  const rows = glyph === "import" ? IMPORT_MARK : glyph === "async" ? ASYNC_MARK : glyph === "class" ? CLASS_MARK : rowsOf({ glyph, payload });
  const w = rows[0].length * scale + 2, h = rows.length * scale + 2, g = new Grid(w);
  g.ensure(h);
  if (dark) for (const row of g.rows) row.fill(1);
  stamp(g, rows, 1, 1, cw, { payloadInk: cw[2], scale, dark });
  const cells = new Uint8Array(w * h);
  g.rows.forEach((row, r) => cells.set(row, r * w));
  return { w, h, cells };
}
