// SPDX-License-Identifier: Apache-2.0
// {{name}} vars in `portable-doc lsp`, when portable-doc.json sets vars: an inlay hint after each {{name}} it
// defines showing "= value" (cut to 40 characters), completion after {{ offering each var with its value as
// detail, and check's vars problems (an unknown {{name}} naming the closest var, an unsafe filled address) as
// Warnings at their place. Which {{name}}s count is vars.js's own resolver, the one check and render use, so
// names in code blocks and code marks, and \{{name}}, get nothing. The config is read on each ask, so a changed
// portable-doc.json shows at the next one.

import { pointerOffsets } from './check-sarif.js';
import { varsFor } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { lineStarts, offsetAt, parseText, positionAt, rangeAt, valueEnd } from './lsp-text.js';
import { varRefs, varsProblems, varsWrong } from './vars.js';
import { clip } from './words.js';

const WARNING = 2;
const VARIABLE = 6;

/** portable-doc.json's vars above `file`: an object of names to strings, or null for none, a bad config or bad vars. */
export function varsOf(file) {
  try {
    const vars = file ? varsFor(file) : null;
    return vars && !varsWrong(vars) && Object.keys(vars).length ? vars : null;
  } catch {
    return null;
  }
}

// Whether the {{ at `at` is a literal: any backslash before it, as fillVars reads \{{name}} (JSON writes it \\).
const escaped = (text, at) => text[at - 1] === '\\';

/**
 * Each of `refs` ({ name, path }, in the doc's order) with `at`, the offset of its {{ in `text`, or null where the
 * string writes it with escapes; a later one in the same string is looked for past the one before.
 */
function placed(text, parsed, refs) {
  const offsets = pointerOffsets(parsed.body);
  const after = new Map();
  return refs.map((r) => {
    const literal = offsets.get(r.path);
    if (literal === undefined) return { ...r, at: null };
    const start = literal + parsed.shift;
    const end = valueEnd(text, start);
    const ref = `{{${r.name}}}`;
    let at = text.indexOf(ref, after.get(r.path) ?? start);
    while (at !== -1 && escaped(text, at)) at = text.indexOf(ref, at + 1);
    if (at === -1 || at + ref.length >= end) return { ...r, at: null };
    after.set(r.path, at + ref.length);
    return { ...r, at, end: at + ref.length };
  });
}

// The parsed doc and its vars, or null when it gets nothing.
const read = (text, file) => {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const vars = varsOf(file);
  const parsed = vars && parseText(text);
  return parsed && typeof parsed.doc === 'object' && parsed.doc !== null ? { vars, parsed } : null;
};

/** An inlay hint "= value" after each {{name}} portable-doc.json's vars define, inside `range`. */
export function varHints(text, range, file) {
  const got = read(text, file);
  if (!got) return [];
  const starts = lineStarts(text);
  const from = offsetAt(text, starts, range?.start ?? { line: 0, character: 0 });
  const to = range?.end ? offsetAt(text, starts, range.end) : text.length;
  const known = varRefs(got.parsed.doc).filter((r) => Object.hasOwn(got.vars, r.name));
  return placed(text, got.parsed, known)
    .filter((r) => r.at !== null && r.end >= from && r.end <= to)
    .map((r) => ({ position: positionAt(starts, r.end), label: `= ${clip(got.vars[r.name], 40)}`, paddingLeft: true }));
}

/** check's vars problems as Warnings: an unknown {{name}} at the name, an unsafe filled address at its value. */
export function varDiagnostics(text, file) {
  const got = read(text, file);
  if (!got) return [];
  const problems = varsProblems(got.parsed.doc, got.vars);
  if (!problems.length) return [];
  const starts = lineStarts(text);
  const offsets = pointerOffsets(got.parsed.body);
  const unknown = problems.filter((p) => p.rule === 'unknown-var');
  // The unknown ones in the doc's order, as fillVars lists them, each with its name back from the resolver.
  const refs = varRefs(got.parsed.doc).filter((r) => !Object.hasOwn(got.vars, r.name));
  const at = placed(text, got.parsed, refs);
  return problems.map((p) => {
    const i = unknown.indexOf(p);
    const hit = i === -1 ? null : at[i];
    const range = hit?.at != null ? { start: positionAt(starts, hit.at + 2), end: positionAt(starts, hit.end - 2) } : rangeAt(text, starts, (offsets.get(p.path) ?? 0) + got.parsed.shift);
    return { range, severity: WARNING, source: 'portable-doc', code: p.rule, message: p.message };
  });
}

/** Completion after {{ in a string: each var whose name starts with what is typed, its value as detail. */
export function varCompletion(text, position, file) {
  const starts = lineStarts(text);
  const at = offsetAt(text, starts, position);
  const typed = /"(?:[^"\\\n]|\\.)*(?<!\\)\{\{([A-Za-z0-9-]*)$/.exec(text.slice(starts[position.line] ?? text.length, at));
  if (!typed) return null;
  const vars = varsOf(file);
  if (!vars) return null;
  const prefix = typed[1].toLowerCase();
  const range = { start: positionAt(starts, at - typed[1].length), end: positionAt(starts, at) };
  const items = Object.entries(vars)
    .filter(([name]) => name.toLowerCase().startsWith(prefix))
    .map(([name, value]) => ({ label: name, kind: VARIABLE, detail: clip(value, 40), documentation: value, textEdit: { range, newText: name } }));
  return { isIncomplete: false, items };
}
