// SPDX-License-Identifier: Apache-2.0
// Code actions for `portable-doc lsp`: each lint problem of a rule the rule table marks fixable
// (LINT_FIXABLE, check-sarif.js) as a quickfix "Fix: <rule>" that rewrites its block as lint --fix's
// own fix functions would for that rule, laid out as format writes it; a block with no type given the
// type validate's explanation guesses; and one fixAll for the whole doc.

import { validate } from '@portable-doc/validate';
import { guessType } from './block-walk.js';
import { LINT_FIXABLE, pointerOffsets } from './check-sarif.js';
import { lint } from './commands/lint.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix.js';
import { RULES } from './lint-core.js';
import { fixTitleHeading, titleOf } from './lint-heading-title.js';
import { altRedundantOptions } from './lint-alt-redundant.js';
import { fixIdStyle } from './lint-id-style.js';
import { fixTags } from './lint-tags.js';
import { isRenderable, jsonSafe, jsonText } from './shared.js';
import { docPointer, lineStarts, parseText, positionAt, valueEnd } from './lsp-text.js';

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
  // heading-repeats-title's fix, after fixDoc's, against the doc's own #name links.
  const titleFix = (copy, skip) => fixTitleHeading(blocksOf(copy), { on: options.headingRepeatsTitle, title: titleOf(copy) }, skip).fixes;
  // date-format's fix writes a long form's month in the doc's language.
  const dates = { format: options.dateFormat, quotes: options.quotes, dash: options.dash, futureTense: options.futureTense, latinAbbreviations: options.latinAbbreviations, latinKeep: options.latinKeep, lang: isMap(doc) && isMap(doc.meta) ? doc.meta.lang : undefined, listSequence: options.listSequence, contractions: options.contractions, kind: isMap(doc) && isMap(doc.meta) ? doc.meta.kind : undefined, ...altRedundantOptions(options) };
  if (wanted('quickfix')) {
    const problems = lint(blocksOf(doc), { ...options, meta: isMap(doc) ? doc.meta : undefined, title: titleOf(doc) }).filter((p) => LINT_FIXABLE.has(p.rule) && !options.ignore.has(p.rule));
    // One parse and one fix pass per rule, not per problem, with lint --fix's functions and every other rule
    // skipped: { copy, removed } with the paths that rule's fix took out of their list.
    const passes = new Map();
    const passFor = (rule) => {
      if (!passes.has(rule)) {
        const copy = JSON.parse(body);
        const skip = new Set(RULES.filter((r) => r !== rule));
        const ids = fixIdStyle(blocksOf(copy), options.idStyle, skip);
        const fixes = [...fixTags(copy, options.tags, skip), ...ids.fixes, ...fixDoc(blocksOf(copy), skip, options.terms, options.headingCase, false, undefined, dates).fixes, ...titleFix(copy, skip)];
        // A paragraph literal-markdown made two blocks or more moves the blocks after it, and a renamed id moves links in other
        // blocks: a quick fix edits one block, so none is offered (fix all is).
        const grew = ids.links > 0 || fixes.some((f) => f.rule === 'literal-markdown' && f.message.includes(', '));
        passes.set(rule, { copy, grew, removed: new Set(fixes.filter((f) => f.message === 'removed').map((f) => f.path)) });
      }
      return passes.get(rule);
    };
    const offered = new Set();
    for (const p of problems) {
      const pointer = docPointer(doc, p.path);
      const start = startOf(pointer);
      // Two problems of one rule in one block share its one fix.
      if (start === undefined || !inRange(start) || offered.has(`${p.rule} ${pointer}`)) continue;
      offered.add(`${p.rule} ${pointer}`);
      const { copy, grew, removed } = passFor(p.rule);
      if (grew) continue;
      let change;
      if (removed.has(p.path)) change = removal(pointer);
      else {
        const fixed = valueAt(copy, pointer);
        // A problem the fix leaves as it is (a tag with no one clear allowed tag) gets no action.
        if (fixed === undefined || JSON.stringify(fixed) === JSON.stringify(valueAt(doc, pointer))) continue;
        change = edit(start, endOf(pointer), laidOut(fixed, start));
      }
      actions.push({ title: `Fix: ${p.rule}`, kind: 'quickfix', diagnostics: said(p.rule, start), isPreferred: true, edit: change });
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
    const fixes = [...fixTags(copy, options.tags, options.ignore), ...fixIdStyle(blocksOf(copy), options.idStyle, options.ignore).fixes, ...fixDoc(blocksOf(copy), options.ignore, options.terms, options.headingCase, false, undefined, dates).fixes, ...titleFix(copy, options.ignore)];
    if (fixes.length) actions.push({ title: `Fix all ${fixes.length} lint ${fixes.length === 1 ? 'problem' : 'problems'} lint --fix can`, kind: 'source.fixAll', edit: edit(shift, text.length, jsonText(copy)) });
  }
  return actions;
}
