// SPDX-License-Identifier: Apache-2.0
// `diff --as-block` and the lsp action Compare with next code block: the change between two texts (two
// files, or two code blocks) as a diff block, its unified lines made by the line diff `diff --text` uses.

import path from 'node:path';
import { lineDiff, linesOf, unified } from './diff-text.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// A file's language by its extension, where the extension is not already the name a highlighter knows.
const BY_END = { yml: 'yaml', js: 'javascript', mjs: 'javascript', ts: 'typescript', py: 'python', rb: 'ruby', sh: 'bash', md: 'markdown' };

/** A code block's source, as the text writers read it: value, code, text or content, an inline list as its text. */
export function codeOf(b) {
  const v = ['value', 'code', 'text', 'content'].map((k) => b[k]).find((x) => typeof x === 'string' || Array.isArray(x));
  if (typeof v === 'string') return v;
  return Array.isArray(v) ? v.map((n) => (typeof n === 'string' ? n : isMap(n) && typeof n.value === 'string' ? n.value : '')).join('') : '';
}

/** A file's language by its name: its extension, yml as yaml; '' for none. */
export const languageOf = (file) => {
  const end = path.extname(file).slice(1).toLowerCase();
  return BY_END[end] ?? end;
};

/**
 * The diff block from `a` to `b` ({ name, text } each): { block, added, removed }, the counts the renderer
 * tallies as +N −M. The same texts give a block with an empty diff. A side past MAX_LINES throws a RangeError.
 */
export function diffBlock(a, b, lang = '') {
  const ops = lineDiff(linesOf(a.text), linesOf(b.text));
  const lines = unified(ops, a.name, b.name);
  const block = { type: 'diff', diff: lines.length ? `${lines.join('\n')}\n` : '', ...(lang ? { lang } : {}) };
  return { block, added: ops.filter((o) => o.op === '+').length, removed: ops.filter((o) => o.op === '-').length };
}

/** The tally a diff block shows: "+3 −1", or "no changes". */
export const tally = ({ added, removed }) => (added || removed ? `+${added} −${removed}` : 'no changes');

/** The array holding the block at `blockPath` (as eachBlock gives it) in `doc`, and its index there; null when it is not in an array. */
export function holderOf(doc, blockPath) {
  const steps = blockPath.split('/').slice(1).map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  const holder = steps.slice(0, -1).reduce((node, step) => node?.[step], { blocks: Array.isArray(doc) ? doc : doc.blocks });
  return Array.isArray(holder) ? { holder, index: Number(steps.at(-1)) } : null;
}
