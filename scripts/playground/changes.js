// The playground's Changes tab: what differs between the doc the editor opened (an example, a
// file, a link or Markdown) and the editor's doc, block by block, as portable-doc diff finds it.
// Plain functions, so the tests run them without a browser.
import { asDoc, diffDocs } from '../../packages/cli/diff-core.js';
import { parseJson } from './parse.js';

const SIGN = { doc: '~', added: '+', removed: '-', moved: '>', changed: '~' };
const MAX_VALUE = 80;
const CONTEXT = 40;

// At most `max` characters, cut on a whole character, ending … when cut.
const clip = (s, max = MAX_VALUE) => {
  const chars = [...s];
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : s;
};
// A field's old or new value: (none) for a side without it, else as JSON (1e999 reads Infinity).
const shown = (v) => (v === undefined ? '(none)' : typeof v === 'number' ? String(v) : clip(JSON.stringify(v) ?? String(v)));
// Long unchanged text keeps CONTEXT characters next to each change.
const around = (text, first, last) => {
  const chars = [...text];
  if (chars.length <= CONTEXT * 2) return text;
  return `${first ? '' : chars.slice(0, CONTEXT).join('')}…${last ? '' : chars.slice(-CONTEXT).join('')}`;
};

const fieldOf = (f) =>
  f.words
    ? { path: f.path || '(value)', words: f.words.map((w, k) => ({ op: w.op, text: w.op === '=' ? around(w.text, k === 0, k === f.words.length - 1) : w.text })) }
    : { path: f.path || '(value)', from: shown(f.from), to: shown(f.to) };

// How a block is named: its type, then its id, or its position (0-based; the old one for a removed block).
function labelOf(c) {
  if (c.kind === 'doc') return 'doc keys';
  const at = c.kind === 'removed' ? c.from : c.to;
  const name = `${clip(String(c.type))} ${c.id === null ? `at [${at}]` : clip(String(c.id))}`;
  return c.kind === 'moved' ? `${name}: moved [${c.from}] → [${c.to}]` : name;
}

/**
 * What the Changes tab shows for `base`, the text the editor's doc was opened from, and `doc`,
 * the editor's parsed doc. { note } when there is no list to show (no base, a side that is not
 * a doc, or no change); else { counts, changes: [{ kind, sign, label, fields }] }, each field
 * { path, words: [{ op, text }] } for text or { path, from, to } for any other value.
 */
export function changesOf(base, doc) {
  if (typeof base !== 'string') return { note: 'Nothing to compare: open an example, a file, a link or Markdown first.' };
  const parsed = parseJson(base);
  const from = parsed.ok ? asDoc(parsed.value) : null;
  if (!from) return { note: 'Nothing to compare: the doc it was opened from is not a doc.' };
  const to = asDoc(doc);
  if (!to) return { note: 'Nothing to compare: the editor holds no blocks array.' };
  let result;
  try {
    result = diffDocs(from, to);
  } catch (error) {
    return { note: `Cannot compare: ${error instanceof RangeError ? 'the doc nests too deep' : error.message}.` };
  }
  if (result.equal) return { note: 'Nothing changed since the doc was opened.' };
  const s = result.summary;
  const counts = `${s.added} added, ${s.removed} removed, ${s.moved} moved, ${s.changed} changed${s.doc ? ', doc keys changed' : ''}`;
  return { counts, changes: result.changes.map((c) => ({ kind: c.kind, sign: SIGN[c.kind], label: labelOf(c), fields: c.fields.map(fieldOf) })) };
}
