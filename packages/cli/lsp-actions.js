// SPDX-License-Identifier: Apache-2.0
// Code actions for `portable-doc lsp`: each lint problem lint --fix can repair (heading-jump,
// empty-paragraph, terms) as a quickfix that rewrites its block as format lays it out, a block
// with no type given the type validate's explanation guesses, and one fixAll for the whole doc.

import { validate } from '@portable-doc/validate';
import { guessType } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { lint } from './commands/lint.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix.js';
import { isRenderable, jsonSafe, jsonText } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

const FIXABLE = ['heading-jump', 'empty-paragraph', 'terms'];
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** The value `pointer` names in `doc`; undefined when a step is missing. */
function valueAt(doc, pointer) {
  let node = doc;
  for (const step of pointer.split('/').slice(1)) {
    const key = step.replace(/~1/g, '/').replace(/~0/g, '~');
    node = (Array.isArray(node) || isMap(node)) && Object.hasOwn(node, key) ? node[key] : undefined;
  }
  return node;
}

/**
 * The code actions for `params` (an LSP codeAction request's) over `text`: quickfixes on the lines of
 * params.range, and the fixAll, each kept only when params.context.only asks for its kind.
 * `options` are the lint choices: { ignore, maxWords, terms }. A doc a rewrite would change (lossy) gets none.
 */
export function codeActions(text, params, options) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const uri = params.textDocument.uri;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(body);
  const startOf = (pointer) => (offsets.has(pointer) ? offsets.get(pointer) + shift : undefined);
  const endOf = (pointer) => valueEnd(body, offsets.get(pointer)) + shift;
  const lineOf = (offset) => positionAt(starts, offset).line;
  const edit = (from, to, newText) => ({ changes: { [uri]: [{ range: { start: positionAt(starts, from), end: positionAt(starts, to) }, newText }] } });
  const [first, last] = [params.range?.start?.line ?? 0, params.range?.end?.line ?? Infinity];
  const inRange = (offset) => lineOf(offset) >= first && lineOf(offset) <= last;
  const wanted = (kind) => !params.context?.only || params.context.only.some((k) => kind === k || kind.startsWith(`${k}.`));
  const said = (code, offset) => (params.context?.diagnostics ?? []).filter((d) => d.code === code && d.range?.start?.line === lineOf(offset));
  // A value as format writes it, its lines after the first indented as the line it starts on.
  const laidOut = (value, offset) => jsonSafe(JSON.stringify(value, null, 2)).replace(/\n/g, `\n${/^[ \t]*/.exec(text.slice(starts[lineOf(offset)]))[0]}`);
  // A block cut from its list with the comma between it and a sibling.
  const removal = (pointer) => {
    const cut = pointer.lastIndexOf('/');
    const [list, index] = [pointer.slice(0, cut), Number(pointer.slice(cut + 1))];
    const next = startOf(`${list}/${index + 1}`);
    if (next !== undefined) return edit(startOf(pointer), next, '');
    if (index > 0 && offsets.has(`${list}/${index - 1}`)) return edit(endOf(`${list}/${index - 1}`), endOf(pointer), '');
    return edit(startOf(pointer), endOf(pointer), '');
  };
  const actions = [];
  if (wanted('quickfix')) {
    const problems = lint(blocksOf(doc), options).filter((p) => FIXABLE.includes(p.rule) && !options.ignore.has(p.rule));
    // One parse and one fix pass per rule, not per problem: { copy, byPath } with each path's first fix.
    const passes = new Map();
    const passFor = (rule) => {
      if (!passes.has(rule)) {
        const copy = JSON.parse(body);
        const byPath = new Map();
        for (const f of fixDoc(blocksOf(copy), new Set(['linked-heading-id', ...FIXABLE.filter((r) => r !== rule)]), options.terms).fixes) if (!byPath.has(f.path)) byPath.set(f.path, f);
        passes.set(rule, { copy, byPath });
      }
      return passes.get(rule);
    };
    for (const p of problems) {
      const pointer = docPointer(doc, p.path);
      const start = startOf(pointer);
      if (start === undefined || !inRange(start)) continue;
      const { copy, byPath } = passFor(p.rule);
      const fix = byPath.get(p.path);
      if (!fix) continue;
      const change = p.rule === 'empty-paragraph' ? removal(pointer) : edit(start, endOf(pointer), laidOut(valueAt(copy, pointer), start));
      actions.push({ title: `Fix ${p.rule}: ${fix.message}`, kind: 'quickfix', diagnostics: said(p.rule, start), isPreferred: true, edit: change });
    }
    const result = validate(doc);
    for (const e of result.ok ? [] : result.errors) {
      if (e.code !== 'missing_required_field' || !e.path.endsWith('/type')) continue;
      const pointer = e.path.slice(0, -'/type'.length);
      const start = startOf(pointer);
      const type = guessType(valueAt(doc, pointer));
      if (type === undefined || start === undefined || text[start] !== '{' || !inRange(start)) continue;
      actions.push({ title: `Set type "${type}"`, kind: 'quickfix', diagnostics: said(e.code, start), isPreferred: true, edit: edit(start + 1, start + 1, ` "type": ${jsonSafe(JSON.stringify(type))},`) });
    }
  }
  if (wanted('source.fixAll')) {
    const copy = JSON.parse(body);
    const { fixes } = fixDoc(blocksOf(copy), options.ignore, options.terms);
    if (fixes.length) actions.push({ title: `Fix all ${fixes.length} lint ${fixes.length === 1 ? 'problem' : 'problems'} lint --fix can`, kind: 'source.fixAll', edit: edit(shift, text.length, jsonText(copy)) });
  }
  return actions;
}
