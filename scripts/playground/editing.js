// Small editor helpers for the playground's plain <textarea>.
import { parseJson } from './parse.js';

// Replace the selection, keeping the browser's undo history where it can.
function insert(area, text) {
  if (document.execCommand('insertText', false, text)) return;
  area.setRangeText(text, area.selectionStart, area.selectionEnd, 'end');
  area.dispatchEvent(new Event('input', { bubbles: true }));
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

// The doc's text with `block` added at the end of its blocks, a bare array or { blocks } kept
// as it is. One-line JSON stays on one line; laid-out JSON keeps its indent. A block id
// already in the doc gets -2, -3, ... so ids stay unique. { text } or { error } for the status line.
export function appendBlock(text, block) {
  const parsed = parseJson(text);
  if (!parsed.ok) {
    const { line, column, message } = parsed.error;
    return { error: `the JSON does not parse (${line ? `line ${line}, column ${column}: ` : ''}${message})` };
  }
  const doc = parsed.value;
  const blocks = Array.isArray(doc) ? doc : doc && typeof doc === 'object' && Array.isArray(doc.blocks) ? doc.blocks : null;
  if (!blocks) return { error: 'the doc has no blocks list to add to' };
  const ids = new Set(blocks.map((item) => item?.id).filter((id) => typeof id === 'string'));
  let id = block.id;
  if (typeof id === 'string' && ids.has(id)) {
    let n = 2;
    while (ids.has(`${block.id}-${n}`)) n += 1;
    id = `${block.id}-${n}`;
  }
  blocks.push(typeof id === 'string' ? { ...block, id } : { ...block });
  const laidOut = text.includes('\n');
  const indent = laidOut ? (/\n([ \t]+)\S/.exec(text)?.[1] ?? '  ') : '';
  return { text: JSON.stringify(doc, null, indent) + (/\n\s*$/.test(text) ? '\n' : '') };
}
