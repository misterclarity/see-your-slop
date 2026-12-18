// Links and listings: what a pasted GitHub link means, which files of a
// repository are shown, and what is said when GitHub refuses.
// GitHub itself is not called: the answers are made up here.
import { parseLink, rawUrl, languageOf, isBorrowed, listRepo, fetchFile } from '../site/github.js';
import { makeParsers, readCode } from '../site/read.js';
import { parser as python } from '@lezer/python';
import { parser as javascript } from '@lezer/javascript';
import { FIXTURES } from './fixtures.mjs';
import { SAMPLES } from '../site/samples.js';

let fails = 0;
const eq = (got, want, what) => { if (JSON.stringify(got) !== JSON.stringify(want)) { fails++; console.log('FAIL', what, '\n   got ', JSON.stringify(got), '\n   want', JSON.stringify(want)); } };
const link = (text) => { const r = parseLink(text); return r.ok ? `${r.kind} ${r.owner}/${r.repo} ${r.ref ?? '-'} ${r.path || '-'}` : 'refused'; };

// ---- links
for (const [text, want] of [
  ['https://github.com/misterclarity/Archetypal', 'repo misterclarity/Archetypal - -'],
  ['  github.com/misterclarity/Archetypal/  ', 'repo misterclarity/Archetypal - -'],
  ['http://www.github.com/a/b.git', 'repo a/b - -'],
  ['a-1/b_2.js', 'repo a-1/b_2.js - -'],
  ['https://github.com/a/b/tree/main', 'repo a/b main -'],
  ['https://github.com/a/b/tree/v1.2/src/lib', 'repo a/b v1.2 src/lib'],
  ['https://github.com/a/b/issues/12', 'repo a/b - -'],
  ['https://github.com/a/b?tab=readme-ov-file#usage', 'repo a/b - -'],
  ['https://github.com/misterclarity/Archetypal/blob/master/brain/archetypal_brain.py', 'file misterclarity/Archetypal master brain/archetypal_brain.py'],
  ['https://github.com/a/b/blob/main/src/my%20file.py?plain=1#L10', 'file a/b main src/my file.py'],
  ['https://raw.githubusercontent.com/a/b/main/x/y.js', 'file a/b main x/y.js'],
  ['https://raw.githubusercontent.com/a/b/refs/heads/dev/x.ts', 'file a/b dev x.ts'],
  ['<https://github.com/a/b>', 'repo a/b - -'],
  ['', 'refused'], ['hello', 'refused'], ['https://example.com/a/b', 'refused'], ['https://github.com/a', 'refused'],
  ['https://gist.github.com/a/123', 'refused'], ['https://github.com/a/b c', 'refused'], ['example.com/b', 'refused'],
]) eq(link(text), want, 'link ' + text);
eq(rawUrl({ owner: 'a', repo: 'b', ref: null }, 'src/my file.py'), 'https://raw.githubusercontent.com/a/b/HEAD/src/my%20file.py', 'raw address, default branch');
eq(rawUrl({ owner: 'a', repo: 'b', ref: 'feat/x' }, 'a.js'), 'https://raw.githubusercontent.com/a/b/feat/x/a.js', 'raw address, branch with a slash');

// ---- which files count
eq(['a.py', 'b.JS', 'c.mjs', 'd.tsx', 'e.d.ts', 'f.md', 'Makefile', 'g.pyc'].map(languageOf), ['python', 'javascript', 'javascript', 'typescript', 'typescript', null, null, null], 'languages by ending');
eq(['src/a.js', 'node_modules/x/a.js', 'web/dist/app.js', 'lib/jquery.min.js', 'types/a.d.ts', 'builder/a.py', 'venv/lib/a.py'].map(isBorrowed), [false, true, true, true, true, false, true], 'borrowed code');

// ---- listings, with GitHub's answers made up
const answer = (status, body, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, json: async () => body, text: async () => body });
const tree = { sha: 'abc', truncated: false, tree: [
  { path: 'src', type: 'tree' }, { path: 'src/z10.py', type: 'blob', size: 30 }, { path: 'src/z2.py', type: 'blob', size: 20 },
  { path: 'README.md', type: 'blob', size: 5 }, { path: 'app.ts', type: 'blob', size: 9 }, { path: 'node_modules/x/i.js', type: 'blob', size: 1 },
  { path: 'web/main.jsx', type: 'blob', size: 7 }, { path: 'web/dist/bundle.js', type: 'blob', size: 900000 }, { path: 'LICENSE', type: 'blob', size: 3 },
] };
{
  let asked;
  const got = await listRepo({ owner: 'a', repo: 'b', ref: null }, { fetch: async (url) => { asked = url; return answer(200, tree); } });
  eq(asked, 'https://api.github.com/repos/a/b/git/trees/HEAD?recursive=1', 'one request lists the repository');
  eq(got.files.map((f) => `${f.path}:${f.lang}`), ['app.ts:typescript', 'src/z2.py:python', 'src/z10.py:python', 'web/main.jsx:javascript'], 'code files in path order');
  eq([got.borrowed.map((f) => f.path), got.others, got.partial], [['node_modules/x/i.js', 'web/dist/bundle.js'], 2, false], 'borrowed and other files are counted');
  const folder = await listRepo({ owner: 'a', repo: 'b', ref: 'dev', path: 'src' }, { fetch: async (url) => { asked = url; return answer(200, { ...tree, truncated: true }); } });
  eq([asked, folder.files.map((f) => f.path), folder.partial, folder.path], ['https://api.github.com/repos/a/b/git/trees/dev?recursive=1', ['src/z2.py', 'src/z10.py'], true, 'src'], 'a folder link lists only that folder');
}
const refusal = async (status, headers, fn = listRepo) => { try { await fn({ owner: 'a', repo: 'b', ref: null }, 'x.py', { fetch: async () => answer(status, {}, headers), now: () => 1_000_000 }); return 'no error'; } catch (e) { return e.shown ? e.kind : 'unexpected: ' + e.message; } };
const listRefusal = async (status, headers) => { try { await listRepo({ owner: 'a', repo: 'b', ref: null }, { fetch: async () => answer(status, {}, headers), now: () => 1_000_000 }); return 'no error'; } catch (e) { return e.shown ? `${e.kind}: ${e.message}` : 'unexpected: ' + e.message; } };
eq((await listRefusal(404, {})).split(':')[0], 'missing', 'a private or mistyped repository');
eq((await listRefusal(409, {})).split(':')[0], 'empty', 'an empty repository');
eq((await listRefusal(500, {})).split(':')[0], 'other', 'another error');
eq((await listRefusal(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(1000 + 25 * 60) })).includes('about 25 minutes'), true, 'the limit says when to come back');
eq((await listRefusal(403, { 'x-ratelimit-remaining': '12' })).split(':')[0], 'other', 'a 403 that is not the limit');
{
  let msg = ''; try { await listRepo({ owner: 'a', repo: 'b' }, { fetch: async () => { throw new TypeError('offline'); } }); } catch (e) { msg = e.kind; }
  eq(msg, 'network', 'no connection');
  eq(await fetchFile({ owner: 'a', repo: 'b', ref: null }, 'x.py', { fetch: async () => answer(200, 'a = 1\r\nb = 2\r\n') }), 'a = 1\nb = 2\n', 'line ends are made plain');
  eq(await refusal(404, {}, fetchFile), 'missing', 'a missing file');
}

// ---- reading: the right language is found without being told
{
  const parsers = makeParsers(python, javascript);
  const guess = (code) => { const r = readCode(parsers, code, 'auto'); return `${r.lang} ${r.bad < 0.005 ? 'clean' : 'unclean'}`; };
  eq(guess(SAMPLES['tidy-python'].code), 'python clean', 'auto: Python');
  eq(guess(SAMPLES['tidy-javascript'].code), 'javascript clean', 'auto: JavaScript');
  eq(guess(FIXTURES['class-javascript'].code), 'javascript clean', 'auto: JavaScript with a class');
  eq(guess(FIXTURES['class-typescript'].code), 'typescript clean', 'auto: TypeScript');
  eq(guess(FIXTURES['tags-typescript'].code), 'typescript clean', 'auto: TypeScript with tags');
  eq(readCode(parsers, FIXTURES['tags-typescript'].code, 'typescript').bad, 0, 'TypeScript with tags reads cleanly when chosen');
  eq(readCode(parsers, FIXTURES['class-typescript'].code, 'typescript').ir.filter((n) => n.t === 'fn' || n.t === 'class').length, 3, 'TypeScript: a class and two functions at the top level');
}

console.log(fails ? `github: ${fails} FAILED` : 'github: all passed');
process.exit(fails ? 1 : 0);
