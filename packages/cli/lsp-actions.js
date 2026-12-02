// SPDX-License-Identifier: Apache-2.0
// `portable-doc lsp` code actions: a quick fix for each lint problem lint --fix repairs (the block's
// text replaced by the fixed block as format lays it out, or an empty paragraph removed), one
// source.fixAll for the whole doc, and, for a block with no type, the type explain guesses.

import { typeGuess } from '../mcp/explain-words.js';
import { pointerOffsets } from './check-sarif.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix.js';
import { diagnostics, lineStarts, lintOptions, positionAt, valueEnd } from './lsp-core.js';
import { isRenderable, jsonSafe, jsonText } from './shared.js';

/** The lint rules lint --fix repairs. */
export const FIXABLE = ['heading-jump', 'empty-paragraph', 'terms'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
// A problem is on the lines of the asked range: a cursor anywhere on its block's line offers its fix.
const overlaps = (r, s) => r.start.line <= s.end.line && s.start.line <= r.end.line;
// A kind the client asked for with context.only: the kind itself or one under it.
const wanted = (kind, only) => !Array.isArray(only) || !only.length || only.some((k) => kind === k || kind.startsWith(`${k}.`));

function valueAt(root, pointer) {
  let node = root;
  for (const step of pointer.split('/').slice(1)) {
    const key = step.replace(/~1/g, '/').replace(/~0/g, '~');
    node = (Array.isArray(node) || isMap(node)) && Object.hasOwn(node, key) ? node[key] : undefined;
  }
  return node;
}

/** The code actions for `range` of a doc's text at `uri`: [] for bad JSON, a file that is not a doc, or a doc format would refuse. */
export function codeActions(text, uri, file, range, only) {
  const body = text.replace(/^﻿/, '');
  const shift = text.length - body.length;
  let doc;
  try {
    doc = JSON.parse(body);
  } catch {
    return [];
  }
  if (!isRenderable(doc) || lossyAt(body)) return [];
  const starts = lineStarts(text);
  const at = pointerOffsets(body);
  const pos = (offset) => positionAt(starts, offset + shift);
  const action = (title, kind, [from, to, newText], d) => ({ title, kind, ...(d && { diagnostics: [d], isPreferred: true }), edit: { changes: { [uri]: [{ range: { start: pos(from), end: pos(to) }, newText }] } } });
  // A block's text replaced by `block`, two-space indented as format writes it, from the indent of the line it starts on.
  const replace = (pointer, block) => {
    const from = at.get(pointer);
    const indent = /^[ \t]*/.exec(body.slice(body.lastIndexOf('\n', from - 1) + 1, from))[0];
    return [from, valueEnd(body, from), jsonSafe(JSON.stringify(block, null, 2)).replace(/\n/g, `\n${indent}`)];
  };
  // A block taken out of its list with the comma that joins it to the next block, or else to the one before.
  const remove = (pointer) => {
    const from = at.get(pointer);
    const cut = pointer.lastIndexOf('/');
    const n = Number(pointer.slice(cut + 1));
    const next = at.get(`${pointer.slice(0, cut)}/${n + 1}`);
    const previous = at.get(`${pointer.slice(0, cut)}/${n - 1}`);
    if (next !== undefined) return [from, next, ''];
    return [previous === undefined ? from : valueEnd(body, previous), valueEnd(body, from), ''];
  };
  const o = lintOptions(file);
  const fixed = (skip) => {
    const copy = structuredClone(doc);
    return { copy, fixes: fixDoc(Array.isArray(copy) ? copy : copy.blocks, skip, o.terms).fixes };
  };
  const inText = (pointer) => (Array.isArray(doc) && pointer.startsWith('/blocks') ? pointer.slice('/blocks'.length) : pointer);
  const actions = [];
  const seen = new Set();
  for (const d of diagnostics(text, file)) {
    const path = d.data?.path;
    if (typeof path !== 'string' || !overlaps(d.range, range) || seen.has(`${d.code} ${path}`)) continue;
    seen.add(`${d.code} ${path}`);
    if (d.code === 'missing_required_field' && path.endsWith('/type')) {
      const block = path.slice(0, -'/type'.length);
      const guess = typeGuess(path, doc);
      const value = valueAt(doc, block);
      if (guess !== undefined && isMap(value) && at.has(block)) actions.push(action(`Set type to "${guess}"`, 'quickfix', replace(block, { type: guess, ...value }), d));
    } else if (FIXABLE.includes(d.code) && at.has(path)) {
      if (d.code === 'empty-paragraph') {
        actions.push(action('Remove the empty paragraph', 'quickfix', remove(path), d));
        continue;
      }
      const { copy, fixes } = fixed(new Set(FIXABLE.filter((rule) => rule !== d.code)));
      const mine = fixes.filter((f) => inText(f.path) === path);
      const value = valueAt(copy, path);
      if (mine.length && isMap(value)) actions.push(action(`Fix ${d.code}: ${mine.map((f) => f.message).join(', ')}`, 'quickfix', replace(path, value), d));
    }
  }
  const all = fixed(o.ignore);
  if (all.fixes.length) actions.push(action(`Fix the ${all.fixes.length === 1 ? 'problem' : `${all.fixes.length} problems`} lint --fix repairs`, 'source.fixAll', [0, body.length, jsonText(all.copy)]));
  return actions.filter((a) => wanted(a.kind, only));
}
