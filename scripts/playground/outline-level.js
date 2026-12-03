// The Outline's Promote and Demote (Shift+Alt+Left, Shift+Alt+Right): a heading and every heading
// in its section one level up or down, as one edit of the editor's text, each block's ids and the
// text's layout kept. Which headings move, and whether the result stays valid, is the CLI's
// sectionLevels (packages/cli/section-level.js), checked with lint's own heading-jump rule.
import { sectionLevels } from '../../packages/cli/section-level.js';
import { blocksOf, parseJson, rangeOfPointer } from './parse.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const unescape = (k) => k.replace(/~1/g, '/').replace(/~0/g, '~');
const valueAt = (doc, path) => path.split('/').slice(1).map(unescape).reduce((n, k) => (isMap(n) || Array.isArray(n) ? n[k] : undefined), doc);

/**
 * The level changes promoting (`by` -1) or demoting (`by` 1) the section of the heading at `path`
 * makes in `doc` (a blocks array or { blocks }): { changes: [{ path, from, to }] }, paths as the
 * Outline gives them; { error } when it is not offered.
 */
export function sectionLevelsIn(doc, path, by) {
  // lint's paths start at /blocks; a bare blocks array's start at /0.
  const bare = Array.isArray(doc);
  if (typeof path !== 'string' || (!bare && !path.startsWith('/blocks/'))) return { error: 'no heading sits there in a list of blocks' };
  const shift = sectionLevels(blocksOf(doc), bare ? `/blocks${path}` : path, by);
  if (shift.error) return shift;
  return { changes: bare ? shift.changes.map((c) => ({ ...c, path: c.path.slice('/blocks'.length) })) : shift.changes };
}

// Where a value sits in `text`, and only when the text there holds just that value.
function spanOf(text, pointer, value) {
  const r = rangeOfPointer(text, pointer);
  if (!r) return null;
  try {
    return JSON.parse(text.slice(r.start, r.end)) === value ? r : null;
  } catch {
    return null;
  }
}

/**
 * The editor's text with the section of the heading at `path` promoted (`by` -1) or demoted (`by` 1):
 * { start, end, replacement, text, changes } to put in place of start..end, one edit so one Undo takes
 * it back; each heading keeps its form (h2 by name, or a level as a number or a digit string) and every
 * other byte of the text. { error } when it is not offered or the JSON does not parse.
 */
export function shiftSection(text, path, by) {
  const parsed = parseJson(text);
  if (!parsed.ok) return { error: 'the JSON does not parse; fix it first' };
  const shift = sectionLevelsIn(parsed.value, path, by);
  if (shift.error) return shift;
  const edits = [];
  for (const c of shift.changes) {
    const b = valueAt(parsed.value, c.path);
    let edit = null;
    if (/^h[1-6]$/.test(b.type)) {
      const r = spanOf(text, `${c.path}/type`, b.type);
      edit = r && { start: r.start, end: r.end, put: JSON.stringify(`h${c.to}`) };
    } else if (Object.hasOwn(b, 'level')) {
      const r = spanOf(text, `${c.path}/level`, b.level);
      edit = r && { start: r.start, end: r.end, put: JSON.stringify(typeof b.level === 'string' ? `${c.to}` : c.to) };
    } else {
      // No level written: it reads as 2, so the new one goes after its type.
      const r = spanOf(text, `${c.path}/type`, b.type);
      edit = r && { start: r.end, end: r.end, put: `, "level": ${c.to}` };
    }
    if (!edit) return { error: 'the headings could not be found in the text' };
    edits.push(edit);
  }
  // In the text's order, which an object's number-like keys can differ from.
  edits.sort((a, b) => a.start - b.start);
  if (edits.some((e, i) => i > 0 && e.start < edits[i - 1].end)) return { error: 'the headings could not be found in the text' };
  const start = edits[0].start;
  const end = edits.at(-1).end;
  let replacement = '';
  edits.forEach((e, i) => (replacement += (i > 0 ? text.slice(edits[i - 1].end, e.start) : '') + e.put));
  return { start, end, replacement, text: text.slice(0, start) + replacement + text.slice(end), changes: shift.changes };
}
