// Values and programs: what is typed must be written correctly as Python and as
// JavaScript, and a program must print the same when run in both.
// Needs python3 and node on the path. Run from the repository root.
import fs from 'fs';
import { execFileSync } from 'child_process';
import { readValue, readList, writeValue, isName, tidyName } from '../site/expr.js';
import { writeProgram, exampleProgram, blankStep, summary } from '../site/emit.js';

let fails = 0;
const eq = (got, want, what) => { if (got !== want) { fails++; console.log('FAIL', what, '\n   got ', JSON.stringify(got), '\n   want', JSON.stringify(want)); } };

// ---- values: typed -> [python, javascript]
const V = [
  ['price * count', 'price * count', 'price * count'],
  ['a and not b or c', 'a and not b or c', 'a && !b || c'],
  ['a && !b || c', 'a and not b or c', 'a && !b || c'],
  ['not a == b', 'not a == b', '!(a === b)'],
  ['!a == b', '(not a) == b', '!a === b'],
  ['x === None', 'x == None', 'x === null'],
  ['True != false', 'True != False', 'true !== false'],
  ['a < b < c', '(a < b) < c', '(a < b) < c'],
  ['a - (b - c)', 'a - (b - c)', 'a - (b - c)'],
  ['-x * -3', '-x * -3', '-x * -3'],
  ['- -x', '-(-x)', '-(-x)'],
  ['(a + b) * 2', '(a + b) * 2', '(a + b) * 2'],
  ['item["price"] * item[\'count\']', 'item["price"] * item["count"]', 'item["price"] * item["count"]'],
  ['len(items) > 0', 'len(items) > 0', 'items.length > 0'],
  ['items.length > 0', 'len(items) > 0', 'items.length > 0'],
  ['len(a + b)', 'len(a + b)', '(a + b).length'],
  ['str(n) + "px"', 'str(n) + "px"', 'String(n) + "px"'],
  ['String(n)', 'str(n)', 'String(n)'],
  ['[1, 2.5, "a",]', '[1, 2.5, "a"]', '[1, 2.5, "a"]'],
  ['{"name": "thread", "n": [1, 2]}', '{"name": "thread", "n": [1, 2]}', '{"name": "thread", "n": [1, 2]}'],
  ['json.loads(text)["items"][0].name', 'json.loads(text)["items"][0].name', 'json.loads(text)["items"][0].name'],
  ['"it\'s \\"ok\\"\\n"', '"it\'s \\"ok\\"\\n"', '"it\'s \\"ok\\"\\n"'],
  ['a % 2 == 0 or a >= 10', 'a % 2 == 0 or a >= 10', 'a % 2 === 0 || a >= 10'],
  ['f(g(1), h())', 'f(g(1), h())', 'f(g(1), h())'],
  ['.5 + 1', '.5 + 1', '.5 + 1'],
];
for (const [typed, py, js] of V) {
  const r = readValue(typed);
  if (!r.tree) { fails++; console.log('FAIL read', typed, r); continue; }
  eq(writeValue(r.tree, 'python'), py, 'py  ' + typed);
  eq(writeValue(r.tree, 'javascript'), js, 'js  ' + typed);
  // what was written must read back to the same thing
  for (const lang of ['python', 'javascript']) {
    const again = readValue(writeValue(r.tree, lang));
    if (!again.tree || writeValue(again.tree, lang) !== writeValue(r.tree, lang)) { fails++; console.log('FAIL reread', lang, typed); }
  }
}
// ---- things that must be refused, with a message
for (const bad of ['a = b', '"open', 'a +', 'f(1, 2', 'x[1', '{name: 1}', 'a b', 'class', 'a ** b', '1 +* 2', 'a.', '@x', 'x ? 1 : 2']) {
  const r = readValue(bad);
  if (!r.error) { fails++; console.log('FAIL should refuse', bad, JSON.stringify(r)); }
}
eq(JSON.stringify(readValue('   ')), '{"empty":true}', 'empty value');
eq(readList('').items.length, 0, 'empty list');
eq(readList('"a", b + 1, f(x, y)').items.length, 3, 'list of three');
eq(!!readList('a b').error, true, 'list needs commas');
eq(isName('total_value'), true, 'name ok'); eq(isName('class'), false, 'reserved'); eq(isName('2x'), false, 'digit first'); eq(isName('my var'), false, 'space');
eq(tidyName('my var'), 'my_var', 'tidy'); eq(tidyName('2x'), '_2x', 'tidy digit'); eq(tidyName('class'), 'class_', 'tidy reserved'); eq(tidyName('!!'), '', 'tidy nothing');

// ---- programs: both languages must print the same
let n = 0;
const mk = (t, f) => ({ ...blankStep(t), ...f, id: 't' + ++n });
const P = {
  example: exampleProgram(),
  scopes: { v: 1, body: [
    mk('fn', { name: 'grade', params: 'score, limit', body: [
      mk('if', { cond: 'score >= limit and not score > 100', then: [ mk('set', { target: 'label', value: '"pass"' }) ],
        else: [ mk('if', { cond: 'score < 0 || score > 100', then: [ mk('set', { target: 'label', value: '"bad"' }) ], else: [ mk('set', { target: 'label', value: '"fail"' }) ] }) ] }),
      mk('ret', { value: 'label' }),
    ] }),
    mk('set', { target: 'label', value: '"outside"' }),
    mk('call', { fn: 'print', args: 'grade(70, 50), grade(20, 50), grade(120, 50), label' }),
    mk('set', { target: 'n', value: '0' }),
    mk('set', { target: 'steps', value: '0' }),
    mk('loop', { kind: 'while', cond: 'n < 20', body: [ mk('set', { target: 'n', op: '+=', value: '7' }), mk('set', { target: 'steps', op: '+=', value: '1' }), mk('set', { target: 'last', value: 'n * 2' }) ] }),
    mk('call', { fn: 'print', args: 'n, steps, last' }),
    mk('set', { target: 'word', value: '""' }),
    mk('loop', { kind: 'times', count: 'steps + 1', body: [ mk('set', { target: 'word', op: '+=', value: '"ab"' }) ] }),
    mk('loop', { kind: 'times', count: '3', item: 'k', body: [ mk('set', { target: 'n', op: '-=', value: 'k' }), mk('set', { target: 'n', op: '*=', value: '2' }) ] }),
    mk('call', { fn: 'print', args: 'word, len(word), str(n) + "!", n % 5, 7 / 2, -n' }),
    mk('set', { target: 'box', value: '{"w": 2, "tags": []}' }),
    mk('set', { target: 'box["w"]', value: 'box["w"] * 10' }),
    mk('call', { fn: 'box["tags"].push', args: '"x"' }),
    mk('call', { fn: 'box["tags"].append', args: '"y"' }),
    mk('call', { fn: 'console.log', args: 'box["w"], box["tags"].length, box["tags"][1]' }),
    mk('fn', { name: 'empty', params: '', body: [] }),
    mk('fn', { name: 'early', params: 'x', body: [ mk('if', { cond: 'x', then: [ mk('ret', {}) ], else: null }), mk('call', { fn: 'print', args: '"not early"' }) ] }),
    mk('call', { fn: 'empty', args: '' }),
    mk('call', { fn: 'early', args: 'True' }), mk('call', { fn: 'early', args: 'false' }),
    mk('note', { text: 'two\nlines' }),
  ] },
};
fs.mkdirSync('out/emit', { recursive: true });
for (const [id, program] of Object.entries(P)) {
  const py = writeProgram(program, 'python'), js = writeProgram(program, 'javascript');
  fs.writeFileSync(`out/emit/${id}.py`, py.code); fs.writeFileSync(`out/emit/${id}.js`, js.code);
  if (py.problems.length || js.problems.length) { fails++; console.log('FAIL problems', id, py.problems, js.problems); }
  if (py.lines.length !== py.ids.length) { fails++; console.log('FAIL ids', id); }
  let a, b;
  try { a = execFileSync('python3', ['-I', `out/emit/${id}.py`], { encoding: 'utf8' }); } catch (e) { fails++; console.log('FAIL python run', id, String(e.stderr).slice(-400)); continue; }
  try { b = execFileSync('node', [`out/emit/${id}.js`], { encoding: 'utf8' }); } catch (e) { fails++; console.log('FAIL node run', id, String(e.stderr).slice(-400)); continue; }
  if (a !== b) { fails++; console.log('FAIL different output', id, '\n--- python\n' + a + '--- javascript\n' + b); }
  else console.log('same output:', id, JSON.stringify(a));
}
// ---- fields that are empty or cannot be read are reported, and stand-ins keep the code whole
{
  const prog = { v: 1, body: [ mk('fn', { name: 'my function', params: 'a, 2b', body: [ mk('set', { target: '', value: '' }), mk('set', { target: 'x + 1', value: 'a =' }), mk('ret', {}) ] }), mk('if', { cond: '', then: [], else: null }), mk('loop', { kind: 'each', item: '', list: '', body: [] }), mk('call', { fn: '', args: '1,' }), mk('note', { text: '' }) ] };
  const py = writeProgram(prog, 'python');
  eq(py.code, 'def my_function(a, _2b):\n    todo = None\n    x + 1 = a =\n    return\nif True:\n    pass\nfor todo in []:\n    pass\ntodo(1)\n#\n', 'stand-ins');
  eq(py.problems.map((p) => `${p.field}:${p.kind}`).join(' '), 'name:unread params:unread target:empty value:empty target:unread value:unread cond:empty item:empty list:empty fn:empty text:empty', 'problems');
  eq(prog.body.map(summary).join(' | '), 'my function(a, 2b) | if ? | for each ? in ? | ?(1,) | (empty note)', 'summaries');
  eq(writeProgram({ v: 1, body: [] }, 'python').code, '', 'an empty program writes nothing');
  eq(writeProgram({ v: 1, body: [] }, 'javascript').code, '', 'an empty program writes nothing (js)');
}
console.log(fails ? `emit: ${fails} FAILED` : 'emit: all passed');
process.exit(fails ? 1 : 0);
