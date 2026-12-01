// The playground's Changes tab: what differs between the doc the editor was opened with (an
// example, a file, a link or pasted Markdown) and the doc it holds now, block by block, as
// portable-doc diff finds it. Plain functions, so the tests run them without a browser.
import { asDoc, diffDocs } from '../../packages/cli/diff-core.js';
import { parseJson } from './parse.js';

const MAX_VALUE = 60;
const SIGN = { doc: '~', added: '+', removed: '-', moved: '>', changed: '~' };

// Cut at max characters, never inside an emoji.
function clip(text, max = MAX_VALUE) {
  const chars = Array.from(text);
  return chars.length > max ? `${chars.slice(0, max).join('')}…` : text;
}

// A field's value as diff prints it: (none) for an absent side, a string bare, anything else as JSON.
const valueOf = (v) => (v === undefined ? '(none)' : typeof v === 'number' && !Number.isFinite(v) ? String(v) : clip(typeof v === 'string' ? v : JSON.stringify(v)));

// A long unchanged run keeps only the words next to the changes on either side of it.
function around(text, first, last) {
  const chars = Array.from(text);
  if (chars.length <= MAX_VALUE) return text;
  const keep = MAX_VALUE / 2;
  return `${first ? '' : chars.slice(0, keep).join('')}…${last ? '' : chars.slice(-keep).join('')}`;
}

function rowOf(change) {
  const at = change.kind === 'removed' ? change.from : change.to;
  const label = change.kind === 'doc' ? 'doc' : `${clip(change.type)} ${change.id === null ? `at [${at}]` : clip(change.id)}`;
  const fields = change.fields.map((field) => {
    const path = clip(field.path || '(value)');
    if (!field.words) return { path, from: valueOf(field.from), to: valueOf(field.to) };
    const last = field.words.length - 1;
    return { path, words: field.words.map((word, k) => (word.op === '=' ? { op: '=', text: around(word.text, k === 0, k === last) } : word)) };
  });
  return { kind: change.kind, sign: SIGN[change.kind], label, moved: change.kind === 'moved' ? `[${change.from}] → [${change.to}]` : null, fields };
}

/**
 * What changed from `baseText`, the JSON the editor was opened with (null when it was not opened
 * from anything), to `doc`, the editor's parsed doc. { note } when there is nothing to list, else
 * { summary, rows }: one row per changed block, { kind, sign, label, moved, fields }, a field being
 * { path, words: [{ op: '=' | '-' | '+', text }] } for text or { path, from, to } for any other value.
 */
export function changesOf(baseText, doc) {
  if (typeof baseText !== 'string') return { note: 'Nothing to compare: this doc was not opened from an example, a file, a link or Markdown.' };
  const parsed = parseJson(baseText);
  const from = parsed.ok ? asDoc(parsed.value) : null;
  if (!from) return { note: 'Nothing to compare: what this doc was opened from is not a doc.' };
  const to = asDoc(doc);
  if (!to) return { note: 'Nothing to compare: the editor does not hold a doc.' };
  const result = diffDocs(from, to);
  if (result.equal) return { note: 'Nothing changed since this doc was opened.' };
  const s = result.summary;
  const summary = `${s.added} added, ${s.removed} removed, ${s.moved} moved, ${s.changed} changed${s.doc ? ', doc keys changed' : ''}`;
  return { summary, rows: result.changes.map(rowOf) };
}
