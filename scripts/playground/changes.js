// The playground's Changes tab: what differs between the doc the editor was opened from (an
// example, a file, a link or Markdown) and the editor's doc, block by block, as
// `portable-doc diff` compares them. Pure, so a test can drive it without a page.
import { asDoc, diffDocs } from '../../packages/cli/diff-core.js';
import { parseJson } from './parse.js';

const docOf = (text) => {
  const parsed = parseJson(text);
  return parsed.ok ? asDoc(parsed.value) : null;
};

const none = (base, line) => ({ base, state: 'none', line, changes: [], stale: false });

/** "1 added, 2 changed": the counts diff --stat prints, and the doc's own fields when they changed. */
function summaryOf(summary) {
  const parts = ['added', 'removed', 'moved', 'changed'].filter((kind) => summary[kind] !== 0).map((kind) => `${summary[kind]} ${kind}`);
  if (summary.doc) parts.push("the doc's own fields changed");
  return `Since you opened it: ${parts.join(', ')}.`;
}

/**
 * The Changes tab for `text`, the editor's doc, against `base`, the text it was opened from
 * (null when it was not opened from one, as a restored draft is not):
 * { base, state: 'none' | 'same' | 'changed', line, changes, stale }. `changes` are diffDocs'
 * changes. While `text` is not a doc, `previous` (the last result for the same base) shows, stale.
 */
export function changesOf(base, text, previous = null) {
  if (base === null) return none(base, 'Nothing to compare with: changes show for a doc opened from an example, a file, a link or Markdown.');
  const before = docOf(base);
  if (!before) return none(base, 'Nothing to compare with: the doc it was opened from is not a doc.');
  const after = docOf(text);
  if (!after) {
    if (previous && previous.base === base && previous.state !== 'none') return { ...previous, stale: true };
    return none(base, 'The JSON is not a doc yet, so there is nothing to compare.');
  }
  let diff;
  try {
    diff = diffDocs(before, after);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return none(base, 'The doc nests too deep to compare.');
  }
  if (diff.equal) return { base, state: 'same', line: 'Nothing changed since you opened it.', changes: [], stale: false };
  return { base, state: 'changed', line: summaryOf(diff.summary), changes: diff.changes, stale: false };
}

/** A field's value as the tab writes it: JSON, cut after 120 characters. */
export function valueText(value) {
  if (value === undefined) return '(none)';
  const whole = JSON.stringify(value) ?? String(value);
  const cut = whole.slice(0, 120);
  return cut === whole ? whole : `${cut}…`;
}
