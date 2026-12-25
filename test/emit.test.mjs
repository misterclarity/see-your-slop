// Values and programs: what is typed must be written correctly as Python and as
// JavaScript, and a program must print the same when run in both.
// Needs python3 and node on the path. Run from the repository root.
import fs from 'fs';
import { execFileSync } from 'child_process';
import { nodesOf, readValue, readList, writeValue, isName, tidyName } from '../site/expr.js';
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
// ---- values that go by what the program has: its classes, what it imported, and the errors it caught
const around = { classes: new Set(['Shelf']), modules: new Map([['math', 'math'], ['luck', 'random'], ['json', 'json'], ['time', 'time']]), errors: new Set(['error']) };
for (const [typed, py, js] of [
  ['Shelf(3)', 'Shelf(3)', 'new Shelf(3)'],
  ['new Shelf(3).rows(2)', 'Shelf(3).rows(2)', 'new Shelf(3).rows(2)'],
  ['new shop.Shelf(3)', 'shop.Shelf(3)', 'new shop.Shelf(3)'],
  ['self.items.append(this.name)', 'self.items.append(self.name)', 'this.items.push(this.name)'],
  ['super(name, 1)', 'super().__init__(name, 1)', 'super(name, 1)'],
  ['super().__init__(name)', 'super().__init__(name)', 'super(name)'],
  ['super().total() + super.total()', 'super().total() + super().total()', 'super.total() + super.total()'],
  ['math.floor(math.pi * 2)', 'math.floor(math.pi * 2)', 'Math.floor(Math.PI * 2)'],
  ['Math.floor(Math.PI)', 'math.floor(math.pi)', 'Math.floor(Math.PI)'],
  ['json.loads(text)[0]', 'json.loads(text)[0]', 'JSON.parse(text)[0]'],
  ['JSON.stringify(x)', 'json.dumps(x)', 'JSON.stringify(x)'],
  ['luck.choice(self.items)', 'luck.choice(self.items)', 'this.items[Math.floor(Math.random() * this.items.length)]'],
  ['luck.choice(f(x))', 'luck.choice(f(x))', '((list) => list[Math.floor(Math.random() * list.length)])(f(x))'],
  ['luck.randint(1, 6) * 2', 'luck.randint(1, 6) * 2', '(1 + Math.floor(Math.random() * 6)) * 2'],
  ['luck.randint(a, b)', 'luck.randint(a, b)', 'a + Math.floor(Math.random() * (b - a + 1))'],
  ['time.time() - start', 'time.time() - start', 'Date.now() / 1000 - start'],
  ['"no: " + str(error)', '"no: " + str(error)', '"no: " + error.message'],
  ['error.message + other.message', 'str(error) + other.message', 'error.message + other.message'],
  ['print("no", error, str(n))', 'print("no", error, str(n))', 'console.log("no", error.message, String(n))'],
  ['Error("x")', 'Exception("x")', 'new Error("x")'],
  ['f(?, 2) + ?', 'f(None, 2) + None', 'f(null, 2) + null'],
  ['constructor + toString', 'constructor + toString', 'constructor + toString'],
]) {
  const r = readValue(typed);
  if (!r.tree) { fails++; console.log('FAIL read', typed, r); continue; }
  eq(writeValue(r.tree, 'python', 0, around), py, 'py  ' + typed);
  eq(writeValue(r.tree, 'javascript', 0, around), js, 'js  ' + typed);
}
eq(nodesOf(readValue('f(a, {"k": b[c]})').tree).map((n) => n.k).join(' '), 'call name name dict str index name name', 'every node of a tree');

// ---- things that must be refused, with a message
for (const bad of ['new Shelf', 'new 3(1)', '? ?', 'a ?', 'a = b', '"open', 'a +', 'f(1, 2', 'x[1', '{name: 1}', 'a b', 'class', 'a ** b', '1 +* 2', 'a.', '@x', 'x ? 1 : 2']) {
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
// true is printed as True by one and as true by the other, so it is said in words
const yes = () => mk('fn', { name: 'yes', params: 'ok', body: [ mk('if', { cond: 'ok', then: [ mk('ret', { value: '"yes"' }) ] }), mk('ret', { value: '"no"' }) ] });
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
  // classes: a set-up, methods that call each other, a class made from another, and what the languages spell differently
  classes: { v: 1, body: [
    mk('import', { module: 'math' }), yes(),
    mk('class', { name: 'Shelf', body: [
      mk('note', { text: 'Holds a few things.' }),
      mk('fn', { setup: true, params: 'name, size', body: [ mk('set', { target: 'self.name', value: 'name' }), mk('set', { target: 'self.size', value: 'size' }), mk('set', { target: 'self.items', value: '[]' }) ] }),
      mk('fn', { name: 'append', params: 'self, item', body: [ mk('if', { cond: 'len(self.items) >= self.size', then: [ mk('raise', { value: 'self.name + " is full"' }) ] }), mk('call', { fn: 'self.items.append', args: 'item' }) ] }),
      mk('fn', { name: 'rows', params: 'wide', body: [ mk('ret', { value: 'math.ceil(len(this.items) / wide)' }) ] }),
      mk('fn', { name: '__str__', params: '', body: [ mk('ret', { value: 'self.name + ": " + str(len(self.items))' }) ] }),
      mk('fn', { name: 'label', params: '', body: [ mk('set', { target: 'text', value: '"shelf"' }), mk('ret', { value: 'text + " " + self.name' }) ] }),
    ] }),
    mk('class', { name: 'Drawer', base: 'Shelf', body: [
      mk('fn', { name: '__init__', params: 'name', body: [ mk('note', { text: 'A drawer is a small shelf.' }), mk('call', { fn: 'super', args: 'name, 2' }), mk('set', { target: 'self.open', value: 'false' }) ] }),
      mk('fn', { name: 'label', params: '', body: [ mk('ret', { value: '"drawer, a " + super.label()' }) ] }),
    ] }),
    mk('class', { name: 'Empty', body: [] }), mk('class', { name: 'Noted', body: [ mk('note', { text: 'Nothing here yet.' }) ] }),
    mk('set', { target: 'shelf', value: 'Shelf("top", 3)' }), mk('set', { target: 'drawer', value: 'new Drawer("left")' }),
    mk('loop', { kind: 'each', item: 'thing', list: '["thread", "needles", "hoop"]', body: [ mk('call', { fn: 'shelf.append', args: 'thing' }) ] }),
    mk('call', { fn: 'drawer.append', args: '"felt"' }),
    mk('call', { fn: 'print', args: 'str(shelf), shelf.rows(2), str(drawer), yes(drawer.open), drawer.label()' }),
    mk('set', { target: 'none', value: 'Empty()' }), mk('set', { target: 'none.size', value: '1' }), mk('call', { fn: 'print', args: 'none.size, yes(Noted() != None)' }),
  ] },
  // errors: raised, caught, told apart, passed on, and what is done in any case; and the ways out of a loop
  errors: { v: 1, body: [
    mk('class', { name: 'Low', base: 'Exception', body: [ mk('fn', { setup: true, params: 'what, left', body: [ mk('call', { fn: 'super', args: '"low on " + what' }), mk('set', { target: 'self.left', value: 'left' }) ] }) ] }),
    mk('fn', { name: 'take', params: 'what, count', body: [
      mk('if', { cond: 'count == 0', then: [ mk('raise', { value: '"no " + what' }) ] }),
      mk('if', { cond: 'count < 3', then: [ mk('raise', { value: 'Low(what, count)' }) ] }),
      mk('ret', { value: 'count - 1' }),
    ] }),
    mk('fn', { name: 'careful', params: 'what, count', body: [
      mk('try', { body: [ mk('set', { target: 'left', value: 'take(what, count)' }) ], error: 'problem', only: 'Low', rescue: [ mk('call', { fn: 'print', args: '"careful:", problem, problem.left' }), mk('set', { target: 'left', value: 'problem.left' }) ], finally: [ mk('call', { fn: 'print', args: '"looked at", what' }) ] }),
      mk('ret', { value: 'left' }),
    ] }),
    mk('call', { fn: 'print', args: 'careful("thread", 5), careful("felt", 2)' }),
    mk('try', { body: [ mk('call', { fn: 'careful', args: '"hoops", 0' }) ], error: 'error', rescue: [ mk('call', { fn: 'print', args: '"caught: " + str(error)' }), mk('try', { body: [ mk('raise', { value: 'error' }) ], error: 'again', rescue: [ mk('call', { fn: 'print', args: '"again", again.message, len(str(again))' }) ] }) ] }),
    mk('try', { body: [ mk('raise', { value: '"quietly"' }) ], rescue: [] }),
    mk('try', { body: [ mk('note', { text: 'nothing to do' }) ], only: 'Error', rescue: [ mk('note', { text: 'nothing went wrong' }) ], finally: [ mk('note', { text: 'nothing left' }) ] }),
    mk('set', { target: 'seen', value: '[]' }),
    mk('loop', { kind: 'each', item: 'n', list: '[1, 2, 3, 4, 5, 6, 7]', body: [
      mk('if', { cond: 'n % 2 == 0', then: [ mk('jump', { how: 'next' }) ] }),
      mk('if', { cond: 'n > 6', then: [ mk('jump', {}) ] }),
      mk('call', { fn: 'seen.append', args: 'n' }),
    ] }),
    mk('loop', { kind: 'while', cond: 'True', body: [ mk('try', { body: [ mk('call', { fn: 'take', args: '"x", len(seen)' }), mk('jump', {}) ], error: 'e', rescue: [ mk('call', { fn: 'print', args: 'e' }) ], finally: [ mk('call', { fn: 'seen.append', args: '9' }) ] }) ] }),
    mk('call', { fn: 'print', args: 'len(seen), seen[0], seen[1], seen[2], seen[3]' }),
  ] },
  // imports: the modules both languages have, by their name, by another, and only a few things from them
  imports: { v: 1, body: [
    mk('import', { module: 'math', as: 'm' }), mk('import', { module: 'json' }), mk('import', { module: 'random' }), mk('import', { module: 'time' }),
    mk('import', { module: 'math', names: 'floor, pi' }), mk('import', { module: 'random', names: 'randint, choice' }), mk('import', { module: 'json', names: 'loads' }), yes(),
    mk('set', { target: 'dice', value: 'random.randint(1, 6)' }), mk('set', { target: 'other', value: 'randint(3, 4)' }),
    mk('call', { fn: 'print', args: 'm.floor(m.pi * 100), floor(pi), yes(dice >= 1 and dice <= 6), yes(other == 3 or other == 4), m.ceil(1.2)' }),
    mk('call', { fn: 'print', args: 'json.loads("[1, 2, 3]")[1], loads("{\\"a\\": 5}")["a"], json.loads(json.dumps([7, 8]))[1], random.choice(["same", "same"]), choice([4, 4])' }),
    mk('call', { fn: 'print', args: 'yes(time.time() > 1000), yes(random.random() < 1)' }),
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
// ---- what is wrong with the new steps is said where it is, and the code stays whole
{
  const told = (body, lang = 'python') => writeProgram({ v: 1, body }, lang).problems.map((p) => `${p.field || '-'}:${p.kind}`).join(' '), py = (body) => writeProgram({ v: 1, body }, 'python').code, js = (body) => writeProgram({ v: 1, body }, 'javascript').code;
  const setup = (...body) => mk('class', { name: 'B', base: 'A', body: [ mk('fn', { setup: true, params: '', body }) ] });
  eq(told([ setup() ]) + ' | ' + py([ setup() ]), '-:empty | class B(A):\n    def __init__(self):\n        super().__init__()\n        pass\n', 'a set-up that forgets the class it is made from is given the call');
  eq(js([ setup() ]), 'class B extends A {\n  constructor() {\n    super();\n  }\n}\n', 'and so in JavaScript');
  eq(told([ setup(mk('set', { target: 'self.x', value: '1' }), mk('call', { fn: 'super' })) ]), '-:unread', 'super comes first');
  eq(told([ setup(mk('note', { text: 'first' }), mk('call', { fn: 'super' })) ]), '', 'a note may stand before it');
  eq(told([ mk('jump', {}), mk('loop', { kind: 'while', cond: 'x', body: [ mk('if', { cond: 'y', then: [ mk('jump', { how: 'next' }) ] }), mk('fn', { name: 'f', body: [ mk('jump', {}) ] }) ] }) ]), 'how:unread how:unread', 'break belongs in a loop');
  eq(py([ mk('jump', {}) ]) + js([ mk('jump', {}) ]), 'pass\n// break\n', 'and is written as nothing elsewhere');
  eq(told([ mk('set', { target: 'x', value: 'self.y' }), mk('set', { target: 'self.z', value: '1' }), mk('call', { fn: 'super', args: '' }), mk('call', { fn: 'print', args: 'super.x()' }) ]), 'value:unread target:unread fn:unread args:unread', 'self and super belong in a class');
  eq(told([ mk('class', { name: 'A', body: [ mk('fn', { name: 'f', body: [ mk('set', { target: 'x', value: 'super.f()' }) ] }) ] }) ]), 'value:unread', 'super needs a class to be made from');
  eq(told([ mk('class', { name: 'A', base: 'B', body: [ mk('fn', { name: 'f', body: [ mk('call', { fn: 'super', args: '1' }) ] }) ] }) ]), 'fn:unread', 'super(…) belongs in the set-up');
  eq(told([ mk('try', { only: 'ValueError', rescue: [] }) ]) + told([ mk('try', { only: '3' }) ]) + told([ mk('try', { only: 'Exception' }) ]), 'only:unreadonly:unread', 'only errors that both languages have');
  eq(told([ mk('import', {}), mk('import', { module: './x.js' }), mk('import', { module: 'os.path', names: 'join, 2x' }) ]), 'module:empty module:unread names:unread', 'what can be imported');
  eq(js([ mk('import', { module: 'os.path' }), mk('import', { module: 'numpy', as: 'np' }), mk('import', { module: 'shop', names: 'a, b' }) ]), 'import path from "os.path";\nimport np from "numpy";\nimport { a, b } from "shop";\n', 'other modules are imported in JavaScript too');
  eq(py([ mk('import', { module: 'numpy', as: 'np' }), mk('import', { module: 'shop', names: 'a, b', as: 'c' }) ]), 'import numpy as np\nfrom shop import a, b\n', 'and in Python');
  eq(told([ mk('raise', {}), mk('raise', { value: '?' }) ]) + py([ mk('raise', {}), mk('raise', { value: '?' }) ]), 'value:empty value:emptyraise Exception()\nraise Exception()\n', 'an error with nothing to say');
  eq(told([ mk('set', { target: '?', value: 'a + ?' }), mk('call', { fn: '?', args: '1, ?' }) ]) + py([ mk('set', { target: '?', value: 'a + ?' }), mk('call', { fn: '?', args: '1, ?' }) ]), 'target:empty value:empty fn:empty args:emptytodo = a + None\ntodo(1, None)\n', 'pieces that are missing');
  eq(py([ mk('fn', { name: 'f', body: [ mk('note', { text: 'later' }) ] }), mk('note', { text: 'end' }) ]), 'def f():\n    # later\n    pass\n# end\n', 'a note alone is no body in Python');
  eq([ mk('class', { name: 'A', base: 'B' }), mk('fn', { setup: true, params: 'x' }), mk('try', { error: 'e' }), mk('try', { only: 'Low' }), mk('raise', { value: '"x"' }), mk('jump', {}), mk('jump', { how: 'next' }), mk('import', { module: 'math', names: 'pi' }), mk('import', { module: 'math', as: 'm' }) ].map(summary).join(' | '),
    'A, made from B | set up(x) | and catch an error as e | and catch Low | raise "x" | leave the loop | go on with the next round | pi from math | math as m', 'summaries of the new steps');
}
console.log(fails ? `emit: ${fails} FAILED` : 'emit: all passed');
process.exit(fails ? 1 : 0);
