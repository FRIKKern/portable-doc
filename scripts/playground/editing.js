// Small editor helpers for the playground's plain <textarea>.
import { currentNames } from '@portable-doc/text';
import { eachBlock } from '../../packages/cli/block-walk.js';
import { parseJson } from './parse.js';

// Replace the selection, keeping the browser's undo history where it can: true when it did.
function insert(area, text) {
  if (document.execCommand('insertText', false, text)) return true;
  area.setRangeText(text, area.selectionStart, area.selectionEnd, 'end');
  area.dispatchEvent(new Event('input', { bubbles: true }));
  return false;
}

// Puts `text` in place of start..end through the browser's own edit, so Undo takes it back, selects
// it, and gives the focus back to where it was (a form field, say). True when the browser's Undo
// holds the change; false when the browser has no such edit and it went in without one.
export function replaceRange(area, start, end, text) {
  const back = document.activeElement;
  area.focus({ preventScroll: true });
  area.setSelectionRange(start, end);
  const undoable = insert(area, text);
  area.setSelectionRange(start, start + text.length);
  if (back && back !== area && typeof back.focus === 'function') back.focus({ preventScroll: true });
  return undoable;
}

// Tab: two spaces at the caret, or indent every selected line. Shift+Tab: outdent.
export function shiftLines(area, outdent) {
  const { selectionStart: start, selectionEnd: end, value } = area;
  if (!outdent && start === end) return insert(area, '  ');
  const from = value.lastIndexOf('\n', start - 1) + 1;
  // No selection: the whole caret line. A last line the selection only touches at column 0 is not selected, as in code editors.
  const lineEnd = value.indexOf('\n', start);
  const stop = start === end ? (lineEnd === -1 ? value.length : lineEnd) : value[end - 1] === '\n' ? end - 1 : end;
  const block = value.slice(from, stop);
  const next = block.split('\n').map((line) => (outdent ? line.replace(/^ {1,2}/, '') : `  ${line}`)).join('\n');
  if (next === block) return;
  area.setSelectionRange(from, stop);
  insert(area, next);
  // The caret stays on its text: back by the spaces taken, never before the line.
  const caret = start - Math.min(block.length - next.length, start - from);
  if (start === end) area.setSelectionRange(caret, caret);
  else area.setSelectionRange(from, from + next.length + (end - stop));
}

// The Clipboard API where allowed, else the old copy command. True when copied.
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    area.remove();
    return copied;
  }
}

const notParsed = ({ line, column, message }) => ({ error: `the JSON does not parse (${line ? `line ${line}, column ${column}: ` : ''}${message})` });
/** The indent `text` is laid out with: '' for one-line JSON, else its first indent ('  ' when none shows). */
export const indentOf = (text) => (text.includes('\n') ? (/\n([ \t]+)\S/.exec(text)?.[1] ?? '  ') : '');
// Laid out as `text` was: one line stays one line, an indent and a last newline are kept.
export const laidOutAs = (text, doc) => JSON.stringify(doc, null, indentOf(text)) + (/\n\s*$/.test(text) ? '\n' : '');

// The doc's text with `block` added at the end of its blocks, a bare array or { blocks } kept
// as it is. One-line JSON stays on one line; laid-out JSON keeps its indent. A block id
// already in the doc, nested blocks included, gets -2, -3, ... so ids stay unique. { text } or { error } for the status line.
export function appendBlock(text, block) {
  const parsed = parseJson(text);
  if (!parsed.ok) return notParsed(parsed.error);
  const doc = parsed.value;
  const blocks = Array.isArray(doc) ? doc : doc && typeof doc === 'object' && Array.isArray(doc.blocks) ? doc.blocks : null;
  if (!blocks) return { error: 'the doc has no blocks list to add to' };
  const ids = new Set();
  eachBlock(blocks, (b) => typeof b.id === 'string' && ids.add(b.id));
  let id = block.id;
  if (typeof id === 'string' && ids.has(id)) {
    let n = 2;
    while (ids.has(`${block.id}-${n}`)) n += 1;
    id = `${block.id}-${n}`;
  }
  blocks.push(typeof id === 'string' ? { ...block, id } : { ...block });
  return { text: laidOutAs(text, doc) };
}

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const pointerKey = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');
// The JSON pointer of each key under `before` that is gone from `after`.
function goneKeys(before, after, path = '', out = []) {
  if (Array.isArray(before) && Array.isArray(after)) before.forEach((x, i) => goneKeys(x, after[i], `${path}/${i}`, out));
  else if (isMap(before) && isMap(after)) {
    for (const k of Object.keys(before)) {
      if (Object.hasOwn(after, k)) goneKeys(before[k], after[k], `${path}/${pointerKey(k)}`, out);
      else out.push(`${path}/${pointerKey(k)}`);
    }
  }
  return out;
}

// The Use current names button: the doc's text with each field stored under an old name moved to
// its current name, by currentNames (@portable-doc/text, the rule every renderer reads by), laid out
// as it was. { text, moved, dropped }: `moved` the old names moved, `dropped` the values that lost to
// a current name that already held one. { error } for the status line.
export function currentNamesIn(text) {
  const parsed = parseJson(text);
  if (!parsed.ok) return notParsed(parsed.error);
  const doc = parsed.value;
  if (!Array.isArray(doc) && !(isMap(doc) && Array.isArray(doc.blocks))) return { error: 'the doc has no blocks list' };
  const lost = new Set();
  const next = currentNames(doc, (drop) => lost.add(drop.path));
  const gone = goneKeys(doc, next);
  const dropped = gone.filter((path) => lost.has(path)).length;
  const moved = gone.length - dropped;
  return { text: moved || dropped ? laidOutAs(text, next) : text, moved, dropped };
}

const SHORTCUTS = { s: 'download', 'shift+f': 'format', 'shift+l': 'share' };

/**
 * The editor's shortcut for a key event: 'format' (Mod+Shift+F), 'download' (Mod+S),
 * 'share' (Mod+Shift+L) or null. Mod is Cmd on a Mac, Ctrl elsewhere; Alt never matches.
 */
export function shortcutOf(event, mac = false) {
  const mod = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!mod || event.altKey || typeof event.key !== 'string') return null;
  return SHORTCUTS[`${event.shiftKey ? 'shift+' : ''}${event.key.toLowerCase()}`] ?? null;
}
