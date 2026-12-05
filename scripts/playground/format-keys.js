// Formatting keys on words selected in the Render preview: Ctrl or Cmd+B, I, E and Shift+X toggle strong, em, code
// and strike on them as one JSON edit (so one Undo step). The keys live in the shortcuts table; Ctrl+K is the link picker.
import { laidOut, remarked, wordsIn } from './link-picker.js';

/** Each formatting action of the shortcuts table's page rows: its name in the status line, the mark it toggles and
 * every name that mark is read by. */
export const MARK_KEYS = {
  bold: { label: 'bold', mark: 'strong', names: ['strong', 'bold'] },
  italic: { label: 'italic', mark: 'em', names: ['em', 'italic'] },
  code: { label: 'code', mark: 'code', names: ['code'] },
  strike: { label: 'strike-through', mark: 'strike', names: ['strike', 's', 'strikethrough'] },
};

const sameMarks = (a, b) => JSON.stringify({ ...a, value: '' }) === JSON.stringify({ ...b, value: '' });

/** `spans` with each run next to one of the very same type and marks joined into it. */
export function mergeRuns(spans) {
  const out = [];
  for (const span of spans) {
    const last = out[out.length - 1];
    if (last && sameMarks(last, span)) out[out.length - 1] = { ...last, value: last.value + span.value };
    else out.push(span);
  }
  return out;
}

/**
 * The edit of the JSON `text` that toggles `action`'s mark (a MARK_KEYS key) on `words`, selected in top-level block
 * `block` at text offset `offset`: { start, end, text, on } (on: the mark was put on), one range so one Undo step, or
 * { error }. When every selected run has the mark it comes off them all; else every run gets it, keeping its other marks.
 * Runs are cut at the selection's edges and like runs joined after. Code blocks take no marks.
 */
export function markEdit(text, { block, words, offset = 0, action }) {
  const want = MARK_KEYS[action];
  if (!want) return { error: `there is no ${action} mark` };
  const found = wordsIn(text, { block, words, offset });
  if (found.error) return found;
  if (found.kind === 'code') return { error: 'a code block takes no marks' };
  const from = found.at;
  const to = from + words.length;
  const has = (marks) => marks.some((m) => want.names.includes(m?.type));
  let at = 0;
  let on = false;
  for (const span of found.spans) {
    const end = at + span.value.length;
    if (end > from && at < to && !has(span.marks ?? [])) on = true;
    at = end;
  }
  const change = on ? (marks) => [...marks, { type: want.mark }] : (marks) => marks.filter((m) => !want.names.includes(m?.type));
  const spans = mergeRuns(remarked(found.spans, from, to, change));
  return { start: found.start, end: found.end, text: laidOut(found.old, spans), on };
}
