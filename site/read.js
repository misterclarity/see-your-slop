// Choosing how to read a piece of code: which language, and for TypeScript
// which of its two dialects. No DOM. The page and the tests both use this.
import { errorShare, guessLanguage, toIR } from "./pattern.js";

export const LANGUAGE_NAMES = { python: "Python", javascript: "JavaScript", typescript: "TypeScript" };

/** The four ways of parsing, from the two Lezer parsers. */
export function makeParsers(python, javascript) {
  return {
    python,
    javascript: javascript.configure({ dialect: "jsx" }),
    ts: javascript.configure({ dialect: "ts" }),
    tsx: javascript.configure({ dialect: "jsx ts" }),
  };
}

const CLEAN = 0.005;        // share of text the parser may fail on before another reading is tried

/**
 * Read code as a language.
 * choice: "auto", "python", "javascript" or "typescript".
 * Returns { lang, tree, ir, bad }: the language it was read as, the syntax
 * tree, the shared tree for drawing, and the share of text that did not parse.
 * Auto guesses Python or JavaScript from the text, then tries TypeScript when
 * JavaScript does not read cleanly. TypeScript with tags (TSX) is told apart
 * from plain TypeScript by which reading fails on less.
 */
export function readCode(parsers, text, choice = "auto") {
  const attempt = (lang, parser) => { const tree = parser.parse(text); return { lang, tree, bad: errorShare(tree, text) }; };
  const typescript = () => { const a = attempt("typescript", parsers.ts); return a.bad <= CLEAN ? a : better(a, attempt("typescript", parsers.tsx)); };
  const better = (a, b) => (b.bad < a.bad ? b : a);
  let got;
  if (choice === "python") got = attempt("python", parsers.python);
  else if (choice === "javascript") got = attempt("javascript", parsers.javascript);
  else if (choice === "typescript") got = typescript();
  else if (guessLanguage(text) === "python") got = attempt("python", parsers.python);
  else {
    got = attempt("javascript", parsers.javascript);
    if (got.bad > CLEAN) { const ts = typescript(); if (ts.bad < got.bad / 2) got = ts; }
  }
  return { ...got, ir: toIR(got.tree, text, got.lang === "python" ? "python" : "javascript") };
}
