// Looking inside a motif: the statement is taken apart with nothing left out,
// and the picture drawn from the parts can be read back into the same characters.
// Run from the repository root.
import { parser as python } from '@lezer/python';
import { parser as javascript } from '@lezer/javascript';
import { buildPattern, ALPHABET, letterRows, numberRows } from '../site/pattern.js';
import { SAMPLES } from '../site/samples.js';
import { writeProgram, exampleProgram } from '../site/emit.js';
import { makeParsers, readCode } from '../site/read.js';
import { FIXTURES } from './fixtures.mjs';
import { partsAt, drawInside, shortCode, tilesOf, plainNumber, SIGNS, BLOCK_TILE } from '../site/inside.js';
import fs from 'fs';

const parsers = makeParsers(python, javascript);
let fails = 0;
const check = (ok, what, got) => { if (!ok) { fails++; console.log('FAIL', what, got === undefined ? '' : `\n   got ${JSON.stringify(got)}`); } };

// ---- the tiles: every picture stands for one character only
const shape = (rows) => rows.join('').replace(/[^.]/g, '#');
const LETTER = new Map([...ALPHABET].map((ch) => [shape(letterRows(ch)), ch]));
const SIGN = new Map(Object.entries(SIGNS).map(([ch, rows]) => [shape(rows), ch]));
check(LETTER.size === ALPHABET.length, 'two letters share a tile');
check(SIGN.size === Object.keys(SIGNS).length, 'two signs share a picture');
check(Object.values(SIGNS).every((rows) => rows.length === 5 && rows.every((r) => /^[.#]{5}$/.test(r))), 'a sign is not 5 by 5');
for (const ch of '!"#$%&\'()*+,-./:;<=>?@[\\]^`{|}~ \n\t') check(SIGNS[ch], `no picture for the sign ${JSON.stringify(ch)}`);
{
  const seen = new Set();
  for (let v = 0n; v < 12000n; v++) seen.add(numberRows(v).join(''));
  for (const v of [0x1F600n, 0x10FFFFn, 30517578124n]) seen.add(numberRows(v).join(''));
  check(seen.size === 12003, 'two numbers share a seed');
}

// Read one drawing back: the characters of each part, from the cells alone and the kind of the part.
// A coloured 5 by 5 tile is a letter or digit. A black one is a letter in a word, and a sign anywhere else.
function readBack(parts, d) {
  const out = parts.map(() => '');
  for (const t of d.tiles) {
    const part = parts[t.part];
    let rows = [], ink = 0;
    for (let y = t.y; y < t.y + t.h; y++) { let r = ''; for (let x = t.x; x < t.x + t.w; x++) { const c = d.cells[y * d.w + x]; if (c) ink = ink || c; r += c ? '#' : '.'; } rows.push(r); }
    if (part.kind === 'block') { out[t.part] += shape(rows) === shape(BLOCK_TILE) && ink === 5 ? '' : '?'; continue; }
    if (t.h === 5) { out[t.part] += (ink !== 1 || part.kind === 'word' ? LETTER : SIGN).get(shape(rows)) ?? '?'; continue; }
    // an 11 by 11 square: compare with the square this character or number must have
    const want = tilesOf(part.kind === 'number' && plainNumber(part.text) ? part : { kind: part.kind, text: t.ch })[0].rows;
    out[t.part] += shape(rows) === shape(want) ? t.ch : '?';
  }
  return out;
}

// ---- every motif of every sample, in each style it can be tapped in
const cases = {
  ...Object.fromEntries(Object.entries(SAMPLES).map(([id, s]) => [id, { lang: s.lang, code: s.code }])),
  ...FIXTURES,
  'example program': { lang: 'python', code: writeProgram(exampleProgram(), 'python').code },
  'archetypal_brain.py': { lang: 'python', code: fs.readFileSync('site/sources/archetypal_brain.py.txt', 'utf8') },
  'pattern.js': { lang: 'javascript', code: fs.readFileSync('site/pattern.js', 'utf8') },
  'editor.js': { lang: 'javascript', code: fs.readFileSync('site/editor.js', 'utf8') },
};
let statements = 0, tilesDrawn = 0;
for (const [id, { lang, code }] of Object.entries(cases)) {
  const { tree, ir } = readCode(parsers, code, lang);
  const ats = new Set();
  for (const style of ['plain', 'chart']) for (const b of buildPattern(ir, { width: 80, style }).boxes) ats.add(b.at);
  for (const at of ats) {
    const s = partsAt(tree, code, at), where = `${id} @${at} ${JSON.stringify(code.slice(at, at + 30))}`;
    statements++;
    check(s.parts.length > 0 && s.from <= at && s.to > at, `${where}: no statement found`);
    // nothing is left out: the parts are the text in order, and what lies between them is blank
    let pos = s.from, ok = true;
    for (const p of s.parts) {
      if (p.at < pos || /\S/.test(code.slice(pos, p.at))) ok = false;
      if (p.kind === 'block') pos = p.to;
      else { if (code.slice(p.at, p.at + p.text.length) !== p.text || !p.text) ok = false; pos = p.at + p.text.length; }
    }
    check(ok && !/\S/.test(code.slice(pos, s.to)), `${where}: something of the statement is left out or out of order`, s.parts.map((p) => p.text));
    // the blanks that were dropped lie between parts of the code, never inside text or a comment
    let end = s.from, lost = null;
    for (const p of [...s.parts, { at: s.to, text: '' }]) {
      for (let i = end; i < p.at && !lost; i++) { const n = tree.resolveInner(i, 1); if (/^(String|FormatString|TemplateString|RegExp|FormatSpec|Escape)$|Comment$/.test(n.name)) lost = [i, n.name]; }
      end = p.kind === 'block' ? p.to : p.at + p.text.length;
    }
    check(!lost, `${where}: a blank inside text or a comment was dropped`, lost);
    check(s.parts.every((p) => ['name', 'word', 'number', 'text', 'note', 'sign', 'block'].includes(p.kind) && p.depth >= 0), `${where}: a part has no kind`);
    check(s.parts.every((p) => p.kind === 'text' || p.kind === 'note' || p.kind === 'block' || !/\s/.test(p.text)), `${where}: a part other than text holds a space`, s.parts.filter((p) => /\s/.test(p.text)));
    for (const width of [54, 84]) {
      const d = drawInside(s.parts, { width });
      tilesDrawn += d.tiles.length;
      check(d.cells.length === d.w * d.h && d.tiles.every((t) => t.x >= 1 && t.y >= 1 && t.x + t.w <= d.w - 1 && t.y + t.h <= d.h - 1), `${where}: a tile lies outside the picture (${width})`);
      const back = readBack(s.parts, d);
      check(s.parts.every((p, i) => back[i] === p.text), `${where}: the picture does not read back (${width})`, s.parts.map((p, i) => [p.text, back[i]]).filter(([a, b]) => a !== b).slice(0, 3));
    }
  }
}
check(statements > 800 && tilesDrawn > 50000, `too little was tried (${statements} statements, ${tilesDrawn} tiles)`);

// ---- particular statements
const parts = (lang, code, at = code.search(/\S/)) => partsAt(readCode(parsers, code, lang).tree, code, at);
const brief = (s) => s.parts.map((p) => `${p.kind}${p.depth || ''}:${p.text}`).join(' ');
{
  const code = 'total = total + item["qty"] * item["price"]\n', s = parts('python', code);
  check(brief(s) === 'name:total sign:= name:total sign:+ name:item sign1:[ text1:"qty" sign1:] sign:* name:item sign1:[ text1:"price" sign1:]', 'python: an assignment is taken apart', brief(s));
  const d = drawInside(s.parts, { width: 72 });
  check(d.tiles.length === 37 && d.w === 72, 'python: 37 characters make 37 tiles', d.tiles.length);
}
{
  const code = 'if a > 3:\n    b = f(a, "x y")\nelif c:\n    pass\nelse:\n    d = 0.25\n', s = parts('python', code);
  check(brief(s) === 'word:if name:a sign:> number:3 sign:: block: word:elif name:c sign:: block: word:else sign:: block:', 'python: an if shows all its arms, and a mark for each block', brief(s));
  check(shortCode(code, s) === 'if a > 3:\n    …\nelif c:\n    …\nelse:\n    …', 'python: the code is shown with its blocks shortened', shortCode(code, s));
  const nested = 'def f():\n    if a:\n        b = 1\n    else:\n        b = 2\n';
  check(shortCode(nested, parts('python', nested, 13)) === 'if a:\n    …\nelse:\n    …', 'python: a statement further in is shown from the left margin', shortCode(nested, parts('python', nested, 13)));
  check(brief(parts('python', code, 14)) === 'name:b sign:= name:f sign1:( name1:a sign1:, text1:"x y" sign1:)', 'python: a statement inside the if is found by where it starts', brief(parts('python', code, 14)));
  const text = parts('python', code, 14).parts.find((p) => p.kind === 'text');
  check(tilesOf(text).map((t) => t.ch).join('') === '"x y"' && tilesOf(text)[2].rows === SIGNS[' '], 'python: a space in text has its own tile');
}
{
  const code = '@cache\ndef go(x: int = 0x1F, *rest) -> str:\n    """Doc here."""\n    return f"{x!r} and {rest[0]:>4}"\n';
  check(brief(parts('python', code, 7)) === 'sign:@ name:cache word:def name:go sign1:( name1:x sign1:: name1:int sign1:= number1:0x1F sign1:, sign1:* name1:rest sign1:) sign:-> name:str sign:: block:',
    'python: a function keeps its decorator, and its number is kept as written', brief(parts('python', code, 7)));
  check(brief(parts('python', code, 68)) === 'word:return text:f" sign1:{ name1:x sign1:! word1:r sign1:} text: and  sign1:{ name1:rest sign2:[ number2:0 sign2:] sign1:: text1:>4 sign1:} text:"',
    'python: text with values in it keeps its spaces and its values', brief(parts('python', code, 68)));
  check(brief(parts('python', code, 48)) === 'text:"""Doc here."""', 'python: a docstring is one text', brief(parts('python', code, 48)));
  const spelled = tilesOf({ kind: 'number', text: '0x1F', depth: 0 }), square = tilesOf({ kind: 'number', text: '2026', depth: 0 });
  check(spelled.length === 4 && spelled.every((t) => t.rows.length === 5) && square.length === 1 && square[0].rows.length === 11, 'a plain whole number is one square; any other number is spelled out');
  check(!plainNumber('007') && !plainNumber('1_000') && !plainNumber('2.50') && !plainNumber('30517578125') && plainNumber('30517578124') && plainNumber('0'), 'which numbers are plain');
}
{
  const code = 'x = 1  # set it\n# Read the file.\n';
  check(brief(parts('python', code, 7)) === 'note:# set it' && brief(parts('python', code, 16)) === 'note:# Read the file.', 'python: a comment is spelled out with its spaces', brief(parts('python', code, 16)));
}
{
  const code = 'items.forEach((it) => { total += it.qty; });\nconst label = `${it.name}: ${n * 2}`;\nclass K { #p = 1; go(x) { return x?.y ?? 2; } }';
  check(brief(parts('javascript', code, 0)) === 'name:items sign:. name:forEach sign1:( sign2:( name2:it sign2:) sign1:=> sign2:{ block2: sign2:} sign1:) sign:;', 'javascript: a call with a function in it marks the block', brief(parts('javascript', code, 0)));
  check(brief(parts('javascript', code, 45)) === 'word:const name:label sign:= text:` sign1:${ name1:it sign1:. name1:name sign1:} text::  sign1:${ name1:n sign1:* number1:2 sign1:} text:` sign:;', 'javascript: a template keeps its text and its values', brief(parts('javascript', code, 45)));
  check(brief(parts('javascript', code, 83)) === 'word:class name:K sign1:{ block1: sign1:}', 'javascript: a class marks its body', brief(parts('javascript', code, 83)));
  check(brief(parts('javascript', code, 93)) === 'sign:# name:p sign:= number:1 sign:;', 'javascript: a private field', brief(parts('javascript', code, 93)));
  check(brief(parts('javascript', code, 109)) === 'word:return name:x sign:?. name:y sign:?? number:2 sign:;', 'javascript: signs of several characters stay together', brief(parts('javascript', code, 109)));
}
{
  const code = 'function f<T>(a: T[], b?: number): Promise<void> { return; }';
  check(brief(parts('typescript', code)) === 'word:function name:f sign:< name:T sign:> sign1:( name1:a sign1:: name1:T sign2:[ sign2:] sign1:, name1:b sign1:? sign1:: name1:number sign1:) sign:: name:Promise sign:< word:void sign:> sign1:{ block1: sign1:}',
    'typescript: types are kept', brief(parts('typescript', code)));
}
{
  // text with escapes in it is still one text, spaces and all
  const py = 'say("a b\\n c", \'it\\\'s\')\n', js = 'say("a b\\n c", `x\\ty ${z} w`, /a b/g);';
  check(brief(parts('python', py)) === 'name:say sign1:( text1:"a b\\n c" sign1:, text1:\'it\\\'s\' sign1:)', 'python: text with escapes stays whole', brief(parts('python', py)));
  check(brief(parts('javascript', js)) === 'name:say sign1:( text1:"a b\\n c" sign1:, text1:`x\\ty  sign2:${ name2:z sign2:} text1: w` sign1:, text1:/a b/g sign1:) sign:;', 'javascript: text with escapes stays whole', brief(parts('javascript', js)));
  // characters outside the alphabet and the signs: a dotted square with the number of the character
  const code = 'name = "café ✓\\t"\n', s = parts('python', code), d = drawInside(s.parts, { width: 84 });
  const text = s.parts.find((p) => p.kind === 'text'), tiles = tilesOf(text);
  check(tiles.map((t) => t.ch).join('') === '"café ✓\\t"' && tiles[4].rows.length === 11 && tiles[6].rows.length === 11 && tiles[4].rows[0] === '#.#.#.#.#.#', 'any other character is a dotted square');
  check(readBack(s.parts, d).join('|') === s.parts.map((p) => p.text).join('|'), 'such a statement reads back', readBack(s.parts, d));
  // a long text wraps inside the page and keeps every character
  const long = 'msg = "' + 'word and space '.repeat(30) + '"\n', ls = parts('python', long), ld = drawInside(ls.parts, { width: 54 });
  check(ld.tiles.length === 3 + 1 + 2 + 450 && readBack(ls.parts, ld)[2].length === 452, 'a long text wraps and keeps every character', ld.tiles.length);
  // brackets inside brackets: one more line under the tiles for each level
  const deep = 'x = f(g(h([1])))\n', ds = parts('python', deep), dd = drawInside(ds.parts, { width: 84 });
  const one = dd.tiles.find((t) => t.ch === '1'), under = (row) => dd.cells[row * dd.w + one.x + 5];
  check(Math.max(...ds.parts.map((p) => p.depth)) === 4, 'depth counts the brackets', ds.parts.map((p) => p.depth));
  check([0, 1, 2, 3].map((k) => under(one.y + one.h + 3 + k)).join() === '1,2,4,5' && !under(one.y + one.h + 7), 'four brackets deep: four lines under the tile, black, red, green, orange', [0, 1, 2, 3, 4].map((k) => under(one.y + one.h + 3 + k)));
}

console.log(fails ? `inside: ${fails} FAILED` : `inside: all passed (${statements} statements, ${tilesDrawn} tiles read back)`);
process.exit(fails ? 1 : 0);
