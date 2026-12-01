// The playground's Changes tab: what differs between the doc the editor opened (an example, a
// file, a link or Markdown) and the doc in it now, block by block, as portable-doc diff finds it.
// A plain function, so the tests run it without a browser.
import { asDoc, diffDocs } from '../../packages/cli/diff-core.js';
import { parseJson } from './parse.js';

const MARKS = { doc: '~', added: '+', removed: '-', moved: '>', changed: '~' };
const MAX_VALUE = 80;

// A field value as one short line: a string bare, anything else as JSON, cut at MAX_VALUE characters.
const valueOf = (v) => {
  const s = typeof v === 'string' ? v : (JSON.stringify(v) ?? String(v));
  return s.length > MAX_VALUE ? `${s.slice(0, MAX_VALUE - 1)}…` : s;
};

const whereOf = (c) =>
  c.kind === 'doc' ? 'the doc' : c.kind === 'removed' ? `/blocks/${c.from}` : c.kind === 'moved' ? `/blocks/${c.from} → /blocks/${c.to}` : `/blocks/${c.to}`;

/**
 * What the Changes tab shows for `base`, the text the editor opened, against `doc`, the editor's
 * last parsed doc: { note, rows }. `note` is one line (no base to compare with, nothing changed,
 * or the counts); each row is { mark, kind, type, id, where, fields }, a field { path, parts }
 * with parts [{ op: '=' | '-' | '+', text }]: changed words, or the old value then the new.
 */
export function changesOf(base, doc) {
  const parsed = typeof base === 'string' ? parseJson(base) : { ok: false };
  const a = parsed.ok ? asDoc(parsed.value) : null;
  if (!a) return { note: 'No doc to compare with: the doc this one was opened from is not a doc.', rows: [] };
  const b = asDoc(doc);
  if (!b) return { note: 'No doc to compare yet: the editor has not held a doc.', rows: [] };
  const result = diffDocs(a, b);
  if (result.equal) return { note: 'Nothing changed since the doc was opened.', rows: [] };
  const { summary } = result;
  const counts = ['added', 'removed', 'moved', 'changed'].filter((k) => summary[k]).map((k) => `${summary[k]} ${k}`);
  if (summary.doc) counts.push("the doc's own fields changed");
  const rows = result.changes.map((c) => ({
    mark: MARKS[c.kind],
    kind: c.kind,
    type: c.type,
    id: c.id,
    where: whereOf(c),
    fields: c.fields.map((f) => ({
      path: f.path || '(the block)',
      parts: f.words ?? [...('from' in f ? [{ op: '-', text: valueOf(f.from) }] : []), ...('to' in f ? [{ op: '+', text: valueOf(f.to) }] : [])],
    })),
  }));
  return { note: `${counts.join(', ')} since the doc was opened.`.replace(/^./, (x) => x.toUpperCase()), rows };
}
