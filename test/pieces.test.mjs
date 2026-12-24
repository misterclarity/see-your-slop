// The pieces of a value in the motif editor: a value is taken apart into them, and put together by choosing them. Whatever
// is done, and in whatever order, a value must come out that can be read.
// Needs python3 and node on the path. Run from the repository root.
import { execFileSync } from 'child_process';
import { MEMBERS, SIGNS, chainOf, choicesAt, drop, goOn, hang, joined, namesFor, oneMore, piecesOf, put, signsAt, turn, wrap } from '../site/pieces.js';
import { MODULES, isModule, readList, readValue, writeValue } from '../site/expr.js';
import { blankStep, exampleProgram, shelfProgram, writeProgram } from '../site/emit.js';
import { drawInside, partGrid } from '../site/inside.js';
import { SEED_LIMIT, numberRows, repaintNumber } from '../site/pattern.js';

let fails = 0, checks = 0;
const eq = (got, want, what) => { checks++; if (JSON.stringify(got) !== JSON.stringify(want)) { fails++; console.log('FAIL', what, '\n   got ', JSON.stringify(got), '\n   want', JSON.stringify(want)); } };
const ok = (yes, what) => { checks++; if (!yes) { fails++; console.log('FAIL', what); } };

// ------------------------------------------------------------------ taking apart
const row = (typed, list = false) => { const { pieces, error } = piecesOf(typed, { list }); return error ? 'cannot be read' : pieces.map((p) => `${p.role} ${p.text}`).join(' | '); };
for (const [typed, want] of [
  ['', 'hole ?'],
  ['price * item["count"]', 'value price | sum * | value item | open [ | value "count" | close ]'],
  ['not a and -b', 'turn not | value a | sum and | turn - | value b'],
  ['a - -b', 'value a | sum - | turn - | value b'],
  ['new Shelf(3).rows', 'make new | value Shelf | open ( | value 3 | close ) | part .rows'],
  ['{"a": [1, 2.5], "b": None}', 'open { | key "a" | colon : | open [ | value 1 | comma , | value 2.5 | close ] | comma , | key "b" | colon : | value None | close }'],
  ['a && !b || c === null', 'value a | sum and | turn not | value b | sum or | value c | sum == | value None'],      // drawn as in Python, like the pattern
  ["this.name + 'it'", 'value self | part .name | sum + | value "it"'],
  ['a.b(c)[0]', 'value a | part .b | open ( | value c | close ) | open [ | value 0 | close ]'],
  // what stops too early gets its holes, so that it can be gone on with
  ['a +', 'value a | sum + | hole ?'], ['[1, ', 'open [ | value 1 | comma , | hole ? | close ]'], ['(a', 'open ( | value a | close )'], ['f(', 'value f | open ( | close )'], ['not', 'turn not | hole ?'],
  ['{"a": ', 'open { | key "a" | colon : | hole ? | close }'], ['x[', 'value x | open [ | hole ? | close ]'], ['()', 'open ( | hole ? | close )'], ['x[] + 1', 'value x | open [ | hole ? | close ] | sum + | value 1'],
  ['x.', 'cannot be read'], ['a b', 'cannot be read'], ['a = b', 'cannot be read'], ['"open', 'cannot be read'], ['class', 'cannot be read'],
]) eq(row(typed), want, `the pieces of ${typed || 'nothing'}`);
eq(row('', true), '', 'an empty list has no pieces'); eq(row('a, b', true), 'value a | comma , | value b', 'the pieces of a list');
{ // brackets know each other, and what they are; a piece knows the bracket it is in
  const { pieces } = piecesOf('f(a, [b])[(c)]');
  eq(pieces.map((p) => [p.text, p.what ?? '', p.pair ?? '', p.inside]), [['f', '', '', -1], ['(', 'call', 7, -1], ['a', '', '', 1], [',', '', '', 1], ['[', 'list', 6, 1], ['b', '', '', 4], [']', 'list', 4, 1], [')', 'call', 1, -1], ['[', 'index', 12, -1], ['(', 'brackets', 11, 8], ['c', '', '', 9], [')', 'brackets', 9, 8], [']', 'index', 8, -1]], 'brackets in pairs');
  eq(chainOf(pieces, 0), [0, 12], 'a value with all that hangs on it'); eq(chainOf(pieces, 12), [0, 12], 'the same from its end'); eq(chainOf(pieces, 5), [5, 5], 'and inside of it');
}
for (const v of ['price * count', 'item["a"][0].b(c, -1)', 'not (a and b) or c', '{"a": 1, "b": [2, 3]}', 'new Shelf(3).rows(2)', '-(a - -b)', '[]', '{}', 'f()', 'a.b.c', '((a))']) eq(joined(piecesOf(v).pieces), v, `${v} is put together as it was`);

// ------------------------------------------------------------------ changing it
const act = (typed, i, does, list = false) => { const { pieces } = piecesOf(typed, { list }), r = does(pieces, i, list); return [r.text, r.at]; };
const PUT = (...srcs) => (p, i) => put(p, i, srcs), HANG = (...srcs) => (p, i) => hang(p, i, srcs), ON = (sign) => (p, i) => goOn(p, i, sign), NOT = (p, i) => turn(p, i, 'not'), MINUS = (p, i) => turn(p, i, '-'), DROP = (p, i, list) => drop(p, i, { list });
for (const [what, typed, i, does, want, list] of [
  // [what is done, the value, the piece it is done to, how, [what comes out, the piece to go on with], whether it is a list]
  ['a name for a hole', '', 0, PUT('price'), ['price', 0]],
  ['a call for a hole, and its first hole is next', '?', 0, PUT('f', '(', '?', ',', '?', ')'), ['f(?, ?)', 2]],
  ['the last hole filled', 'a + ?', 2, PUT('2'), ['a + 2', 2]],
  ['a hole filled, and the next one is next', 'f(?, ?)', 2, PUT('a'), ['f(a, ?)', 4]], ['the holes of what is new come first', 'f(?, b)', 4, PUT('[', '?', ']'), ['f(?, [?])', 5]], ['after the last hole the first one', 'f(?, ?)', 4, PUT('a'), ['f(?, a)', 2]],
  ['a name for a whole list', '[1, 2] + a', 0, PUT('b'), ['b + a', 0]], ['the same by its end', '[1, 2] + a', 4, PUT('b'), ['b + a', 0]],
  ['another sign', 'a + b', 1, PUT('and'), ['a and b', 1]], ['another part', 'a.b', 1, PUT('.c'), ['a.c', 1]],
  ['the first of an empty list', '', 0, PUT('a'), ['a', 0], true],
  // what hangs on it stays, unless it would make no sense
  ['another function', 'total(stock) + 1', 0, PUT('low', '(', '?', ')'), ['low(stock) + 1', 0]], ['another class', 'new Shelf(3)', 1, PUT('Full', '(', '?', ')'), ['new Full(3)', 1]], ['another method', 'a.b(c)', 1, PUT('.d', '(', '?', ')'), ['a.d(c)', 1]], ['a method by its name', 'a.b(c)', 1, PUT('.d'), ['a.d(c)', 1]],
  ['another thing with the same part', 'item["price"] * 2', 0, PUT('name'), ['name["price"] * 2', 0]], ['self for a name', 'shelf.room', 0, PUT('self'), ['self.room', 0]], ['super for a name', 'shelf.put(a)', 0, PUT('super'), ['super.put(a)', 0]], ['a longer text', '"ab"[0]', 0, PUT('"abc"'), ['"abc"[0]', 0]],
  ['a number for all of it', 'item["price"] * 2', 0, PUT('3'), ['3 * 2', 0]], ['a word for a call', 'a and len(b.c)[0]', 2, PUT('True'), ['a and True', 2]], ['a name for a call', 'len(b)', 0, PUT('a'), ['a', 0]], ['a name for something new', 'new Shelf(3)', 1, PUT('a'), ['a', 0]], ['a list for all of it', 'f(a.b)', 2, PUT('[', '?', ']'), ['f([?])', 3]],
  ['a sign after a call, tapped on its name', 'a.b(c)', 0, ON('+'), ['a.b(c) + ?', 6]], ['after a value in a call', 'f(a)', 2, ON('*'), ['f(a * ?)', 4]], ['after a list', '[1, 2]', 0, ON('=='), ['[1, 2] == ?', 6]],
  ['a place in something', 'item', 0, HANG('[', '?', ']'), ['item[?]', 2]], ['a part that is called', 'names', 0, HANG('.append', '(', '?', ')'), ['names.append(?)', 3]], ['a part of what a call gives', 'f(a)', 3, HANG('.b'), ['f(a).b', 4]],
  ['one more in a call', 'f(a)', 2, oneMore, ['f(a, ?)', 4]], ['one more in a list', 'a', 0, oneMore, ['a, ?', 2], true], ['one more in a dictionary', '{"a": 1}', 3, oneMore, ['{"a": 1, "key": ?}', 5]], ['one more in the middle', '[a + b, c]', 1, oneMore, ['[a + b, ?, c]', 5]],
  ['brackets round it', 'a + b', 0, wrap, ['(a + b)', 4]], ['brackets up to the comma', 'f(a + b, c)', 3, wrap, ['f((a + b), c)', 6]],
  ['not, before the whole condition', 'a < b and c', 2, NOT, ['not a < b and c', 3]], ['not, after an and', 'a < b and c', 4, NOT, ['a < b and not c', 5]], ['not, taken back', 'not a < b', 1, NOT, ['a < b', 0]],
  ['minus, before the value', 'a * b.c', 2, MINUS, ['a * -b.c', 3]], ['minus, taken back', 'a * -b.c', 3, MINUS, ['a * b.c', 2]],
  ['the only value', 'a', 0, DROP, ['', 0]], ['a value leaves a hole', 'a + b', 0, DROP, ['? + b', 0]], ['a hole goes with its sign', 'a + ?', 2, DROP, ['a', 0]], ['a hole at the front', '? + a', 0, DROP, ['a', 0]],
  ['a sign goes with what follows', 'a + b.c(d) * e', 1, DROP, ['a * e', 0]], ['not', 'not a', 0, DROP, ['a', 0]], ['minus', '-a', 0, DROP, ['a', 0]], ['new', 'new Shelf(3)', 0, DROP, ['Shelf(3)', 0]],
  ['a part goes with its call', 'a.b(c).d', 1, DROP, ['a.d', 0]], ['a call', 'f(a, b)', 1, DROP, ['f', 0]], ['a comma goes with what follows', 'f(a, b)', 3, DROP, ['f(a)', 2]], ['a hole goes with its comma', 'f(a, ?)', 4, DROP, ['f(a)', 2]], ['the last hole of a call', 'f(?)', 2, DROP, ['f()', 1]],
  ['a whole list', '[1, 2]', 0, DROP, ['', 0]], ['brackets, and what was in them stays', '(a + b) * c', 0, DROP, ['a + b * c', 2]], ['a hole in brackets', '(?)', 1, DROP, ['?', 0]], ['a place', 'x[?]', 2, DROP, ['x', 0]],
  ['a name in a dictionary goes with its value', '{"a": 1, "b": 2}', 5, DROP, ['{"a": 1}', 3]], ['the last one', '{"a": 1}', 1, DROP, ['{}', 0]], ['what hangs on nothing', '?.b', 0, DROP, ['?', 0]],
  ['a value of a list', 'a, b', 2, DROP, ['a, ?', 2], true], ['a hole of a list', 'a, ?', 2, DROP, ['a', 0], true],
]) eq(act(typed, i, does, list), want, `${what}: ${typed || 'nothing'}`);
{ // a value put together from nothing, always going on with the piece that is next
  let v = { text: '', at: 0 };
  const go = (does, ...rest) => { v = does(piecesOf(v.text).pieces, v.at, ...rest); };
  go(put, ['item']); go(hang, ['[', '?', ']']); go(put, ['"price"']); eq(v, { text: 'item["price"]', at: 2 }, 'a place by its name');
  go(goOn, '*'); go(put, ['f', '(', '?', ',', '?', ')']); go(put, ['3']); go(put, ['count']); eq(v, { text: 'item["price" * f(3, count)]', at: 8 }, 'a sign goes on where one is');
}

// ------------------------------------------------------------------ what can be done with a piece
{
  const can = (typed, i, kind) => { const c = choicesAt(piecesOf(typed, { list: kind === 'list' }).pieces, i, kind); return Object.entries(c).filter(([, v]) => v).map(([k, v]) => (v === true ? k : `${k} ${v}`)).join(', '); };
  eq(can('a', 0), 'put value, after, hang, wrap, turn, drop', 'a name'); eq(can('3', 0), 'put value, after, wrap, turn, drop', 'nothing hangs on a number'); eq(can('', 0), 'put value, wrap, turn', 'a hole alone cannot be taken away');
  eq(can('a.b', 0), 'put value, after, wrap, turn, drop', 'only the last piece can be gone on with a part'); eq(can('a.b', 1), 'put part, after, hang, wrap, turn, drop', 'a part');
  eq(can('a + b', 1), 'put sum, wrap, drop', 'a sign'); eq(can('f(a, b)', 3), 'more, drop', 'a comma'); eq(can('{"a": 1}', 1), 'put key, more, drop', 'a key'); eq(can('{"a": 1}', 2), 'more', 'a colon');
  eq(can('a', 0, 'target'), 'put value, hang, drop', 'what is set is a name or a part of something'); eq(can('a[b]', 2, 'target'), 'put value, after, hang, wrap, turn, drop', 'any value can say which part');
  eq(can('print', 0, 'callee'), 'put value, hang, drop', 'what is called has a name'); eq(can('a', 0, 'list'), 'put value, after, hang, more, wrap, turn, drop', 'a value of a list'); eq(can('', 0, 'list'), 'more', 'an empty list');
  eq(can('new Shelf(3)', 1), 'put value, wrap, turn, drop', 'a class after new');
  eq(can('-(not a)', 1), 'put value, after, hang, wrap, turn', 'these brackets have to stay: a not cannot follow a minus');
  eq(signsAt(piecesOf('a + b').pieces, 1).length, SIGNS.length, 'every sign between two names'); eq(signsAt(piecesOf('a and not b').pieces, 1).map(([s]) => s), ['and', 'or'], 'before a not only and and or');
}

// ------------------------------------------------------------------ whatever is done, in whatever order
{
  let seed = 11, steps = 0, longest = 0;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor(seed / 4294967296 * n); }, pick = (l) => l[rnd(l.length)], did = new Set();
  const VALUES = [['a'], ['price'], ['3'], ['0.5'], ['"x"'], ['True'], ['None'], ['f', '(', '?', ')'], ['g', '(', '?', ',', '?', ')'], ['h', '(', ')'], ['[', '?', ']'], ['[', ']'], ['{', '"k"', ':', '?', '}'], ['(', '?', ')'], ['self'], ['?']];
  for (let run = 0; run < 1600; run++) {
    const kind = pick(['value', 'value', 'list', 'target', 'callee']), list = kind === 'list';
    let v = { text: '', at: 0 };
    for (let k = 0; k < 25; k++) {
      const { pieces } = piecesOf(v.text, { list }), i = rnd(3) ? v.at : rnd(pieces.length || 1), can = choicesAt(pieces, i, kind), does = [], add = (name, go) => does.push([name, go]);
      if (can.put === 'value') add('put', () => put(pieces, i, kind === 'value' || list || pieces[i].inside >= 0 ? pick(VALUES) : [pick(['a', 'b', 'self'])]));
      if (can.put === 'sum') add('sign', () => put(pieces, i, [pick(signsAt(pieces, i))[0]]));
      if (can.put === 'part') add('part', () => put(pieces, i, [pick(['.c', '.d'])]));
      if (can.put === 'key') add('key', () => put(pieces, i, ['"other"']));
      if (can.after) add('goOn', () => goOn(pieces, i, pick(SIGNS)[0]));
      if (can.hang) add('hang', () => hang(pieces, i, pick([['.b'], ['.append', '(', '?', ')'], ['.total', '(', ')'], ['[', '?', ']'], ['(', '?', ')'], ['(', ')']])));
      if (can.more) add('oneMore', () => oneMore(pieces, i));
      if (can.wrap && pieces.length < 40) add('wrap', () => wrap(pieces, i));
      if (can.turn) add('turn', () => turn(pieces, i, pick(['not', '-'])));
      if (can.drop) { add('drop', () => drop(pieces, i, { list })); add('drop', () => drop(pieces, i, { list })); }
      const [name, go] = pick(does), next = go(), read = list ? readList(next.text) : readValue(next.text), after = piecesOf(next.text, { list });
      steps++; did.add(name); longest = Math.max(longest, after.pieces.length);
      const wrong = read.error || after.error || (after.pieces.length && !after.pieces[next.at] ? 'no such piece' : '') || (next.text && joined(after.pieces) !== next.text ? 'spaced differently' : '');
      if (wrong) { fails++; console.log('FAIL', name, 'at', i, 'of', JSON.stringify(v.text), '->', JSON.stringify(next), wrong); break; }
      // and it means the same in both languages when it is read again
      if (!list && next.text && !next.text.includes('?')) for (const lang of ['python', 'javascript']) { const once = writeValue(readValue(next.text).tree, lang); if (writeValue(readValue(once).tree, lang) !== once) { fails++; console.log('FAIL', lang, next.text); } }
      v = next;
    }
  }
  ok(steps === 40000 && did.size === 10 && longest > 25, `many changes were tried (${steps}, ${did.size} kinds, up to ${longest} pieces)`);
}

// ------------------------------------------------------------------ what there is to choose from
{
  const list = (some) => some.map(([name, many]) => name + (many ?? '')).join(' ');
  const names = (program, id) => { const n = namesFor(program, id); return { values: n.values.join(' '), calls: list(n.calls), parts: list(n.parts), keys: n.keys.join(' '), objects: [...n.objects].map(([name, some]) => `${name}: ${Object.values(MEMBERS).includes(some) ? 'a module' : list(some)}`).join(', ') }; };
  eq(names(exampleProgram(), 'n6'), { values: 'item items total LOW_STOCK stock low name', calls: 'total_value1 low_stock1 print1 len1 str1', parts: 'append1', keys: 'price count name', objects: '' }, 'the names of the first example, in its first function');
  eq(names(exampleProgram(), 'n17').values, 'LOW_STOCK stock low name', 'and outside of any function');
  eq(names(shelfProgram(), 'n11'), { values: 'self thing shelf math', calls: 'Full1 Shelf1 print1 len1 str1', parts: 'room things put1 append1', keys: '', objects: 'math: a module, shelf: room things put1, self: room things put1' }, 'the names of the second example, in a method');
  eq(names(shelfProgram(), 'n18').values, 'error thing shelf math', 'where an error was caught it has a name'); eq(names(shelfProgram(), 'n16').values, 'thing shelf math', 'and before that it has none');
  let id = 0; const mk = (t, fields) => ({ ...blankStep(t), id: 'n' + ++id, ...fields });
  const more = { v: 1, next: 99, body: [
    mk('import', { module: 'random', as: 'luck' }), mk('import', { module: 'math', names: 'pi, floor' }), mk('import', { module: 'my.tools' }), mk('import', { module: 'numpy', names: 'array' }),
    mk('class', { name: 'Low', base: 'Exception' }), mk('class', { name: 'Lower', base: 'Low' }), mk('class', { name: 'Loop', base: 'Loop' }), mk('class', { name: 'Box', body: [mk('fn', { name: '__init__', params: 'self, w, h' })] }), mk('class', { name: 'Tin', base: 'Box' }),
    mk('fn', { name: 'two', params: 'a, b' }), mk('fn', { name: '2 many', params: '' }), mk('set', { target: 'x y', value: 'luck.choice(b.list)' }),
  ] };
  eq(names(more, 'n12'), { values: 'pi luck tools', calls: 'floor1 array1 Low1 Lower1 Loop0 Box2 Tin2 two2 print1 len1 str1', parts: 'list append1', keys: '', objects: 'luck: a module, tools: ' }, 'imports, classes made from others, and names that are none');
  eq(names({ v: 1, next: 99, body: [mk('class', { name: 'A', base: 'B' }), mk('class', { name: 'B', base: 'A' })] }, 'none').calls, 'A0 B0 print1 len1 str1', 'two classes that are made from each other lead nowhere');
  // a class made from another one has what that has, and can ask for it by super
  const [use, put_, start] = [mk('ret', { value: 'self.items' }), mk('set', { target: 'self.last', value: 'x' }), mk('note', { text: 'here' })], tin = { v: 1, next: 99, body: [
    mk('class', { name: 'Box', body: [mk('fn', { setup: true, params: 'w, h', body: [mk('set', { target: 'self.items', value: '[]' })] }), mk('fn', { name: 'put', params: 'x' }), mk('fn', { name: 'all', params: '' })] }),
    mk('class', { name: 'Tin', base: 'Box', body: [mk('fn', { setup: true, params: 'w', body: [start] }), mk('fn', { name: 'put', params: 'x, y', body: [put_] }), mk('fn', { name: 'list', params: '', body: [use] })] }),
    mk('class', { name: 'Leak', base: 'Exception', body: [mk('fn', { setup: true, params: '', body: [mk('note', { text: 'there' })] })] }), mk('set', { target: 'tin', value: 'new Tin(3)' }), mk('set', { target: 'box', value: 'Box(1, 2)' }),
  ] };
  eq(names(tin, put_.id), { values: 'self super x y tin box', calls: 'Box2 Tin1 Leak0 print1 len1 str1', parts: 'items put2 all0 last list0 append1', keys: '', objects: 'tin: items put2 all0 last list0, box: items put1 all0, self: items put2 all0 last list0, super: put1 all0' }, 'the parts of a class and of the one it is made from');
  eq(names(tin, start.id).calls.split(' ')[0], 'super2', 'a set-up can make ready what the class is made from'); eq(names(tin, tin.body[2].body[0].body[0].id), { ...names(tin, 'none'), values: 'self tin box', calls: 'super1 ' + names(tin, 'none').calls, objects: names(tin, 'none').objects + ', self: ' }, 'of an error too, which takes what it says');
  ok(!names(tin, 'none').values.includes('self') && !names(tin, 'none').objects.includes('super'), 'outside a class there is neither self nor super');
}

// ------------------------------------------------------------------ what the modules have is there in both languages
{
  eq(Object.keys(MEMBERS).sort(), Object.keys(MODULES).sort(), 'the same modules'); ok(Object.keys(MEMBERS).every(isModule), 'every one is a module'); ok(!isModule('toString') && !isModule('constructor') && !isModule('numpy'), 'and nothing else is');
  const WITH = { sqrt: ['16'], floor: ['2.5'], ceil: ['2.5'], sin: ['0'], cos: ['0'], hypot: ['3', '4'], loads: ['"[7]"'], dumps: ['7'], choice: ['[5]'], randint: ['4', '4'], random: [], time: [] };
  const IS = { pi: 'x > 3.14 and x < 3.15', sqrt: 'x == 4', floor: 'x == 2', ceil: 'x == 3', sin: 'x == 0', cos: 'x == 1', hypot: 'x == 5', loads: 'x[0] == 7', dumps: 'x == "7"', choice: 'x == 5', randint: 'x == 4', random: 'x >= 0 and x < 1', time: 'x > 1700000000' };
  let id = 0; const mk = (t, fields) => ({ ...blankStep(t), id: 'n' + ++id, ...fields }), say = (name) => mk('if', { cond: IS[name], then: [mk('call', { fn: 'print', args: `"${name} is right"` })], else: [mk('call', { fn: 'print', args: `"${name} is wrong"` })] });
  const every = Object.entries(MEMBERS).flatMap(([module, all]) => all.map(([name, many]) => [module, name, many]));
  for (const whole of [true, false]) {               // imported as a whole, and one by one
    const body = [...(whole ? Object.keys(MEMBERS).map((module) => mk('import', { module })) : Object.entries(MEMBERS).map(([module, all]) => mk('import', { module, names: all.map(([n]) => n).join(', ') })))];
    for (const [module, name, many] of every) { ok(many === null || WITH[name].length === many, `${name} takes ${many}`); body.push(mk('set', { target: 'x', value: `${whole ? module + '.' : ''}${name}${many === null ? '' : `(${WITH[name].join(', ')})`}` }), say(name)); }
    const program = { v: 1, next: 1, body }, py = execFileSync('python3', ['-c', writeProgram(program, 'python').code]).toString(), js = execFileSync('node', ['--input-type=module', '-e', writeProgram(program, 'javascript').code]).toString(), want = every.map(([, name]) => `${name} is right\n`).join('');
    eq(py, want, 'modules in Python'); eq(js, want, 'modules in JavaScript');
  }
}

// ------------------------------------------------------------------ how a piece is drawn, and a number that is painted
{
  const text = (g) => Array.from({ length: g.h }, (_, y) => [...g.cells.slice(y * g.w, (y + 1) * g.w)].map((c) => c || '.').join(''));
  const cut = (g) => { const lines = text(g).filter((line) => /[1-5]/.test(line)).map((line) => line.replace(/\.+$/, '')), left = Math.min(...lines.map((l) => l.search(/[1-5]/))); return lines.map((l) => l.slice(left)); };      // without the paper round it
  for (const parts of [[{ kind: 'name', text: 'price' }], [{ kind: 'text', text: '"a b"' }], [{ kind: 'word', text: 'and' }], [{ kind: 'number', text: '12' }]]) {
    eq(cut(partGrid(parts)), cut(drawInside(parts, 60)), `${parts.map((p) => p.text).join('')} is drawn as inside its motif`);
  }
  eq(partGrid([{ kind: 'sign', text: '.' }, { kind: 'name', text: 'rows' }]).w, partGrid([{ kind: 'sign', text: '.' }]).w + partGrid([{ kind: 'name', text: 'rows' }]).w - 1, 'a dot stands close to its name');
  { const both = text(partGrid([{ kind: 'number', text: '12' }, { kind: 'sign', text: '+' }])), ink = both.map((l, y) => (/1/.test(l.slice(13)) ? y : 0)).filter(Boolean); eq([Math.min(...ink), Math.max(...ink)], [7, 11], 'a sign stands on the same ground as a number'); }
  const long = partGrid([{ kind: 'name', text: 'a_very_long_name_that_goes_on' }]), short = partGrid([{ kind: 'name', text: 'twelve_signs' }]);
  ok(long.w === short.w && text(long).slice(-4)[0].endsWith('1.1.1.'), 'of a long one only the start is drawn, and dots');
  for (const value of [0n, 1n, 24n, 987654321n, SEED_LIMIT - 1n]) for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) {
    const was = numberRows(value), next = repaintNumber(value, y, x), rows = numberRows(next), moved = [];
    for (let a = 0; a < 9; a++) for (let b = 0; b < 9; b++) if (rows[a][b] !== was[a][b]) moved.push([a, b]);
    const mirrors = (a, b) => { const m = (n) => Math.min(n, 8 - n); return [m(a), m(b)].sort().join() === [m(y), m(x)].sort().join(); };
    if (!(moved.length && moved.every(([a, b]) => mirrors(a, b)) && moved.some(([a, b]) => a === y && b === x))) { fails++; console.log('FAIL painting', value, y, x, moved); }
    let round = value; for (let k = 0; k < 5; k++) round = repaintNumber(round, y, x);
    if (round !== value) { fails++; console.log('FAIL five times round', value, y, x); }
  }
}

console.log(fails ? `${fails} of the checks failed` : `pieces: all ${checks} checks passed, and 40,000 changes to values`);
process.exit(fails ? 1 : 0);
