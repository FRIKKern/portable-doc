// Reordering in the Render preview: each list item and table body row gets a Move item handle. A drag,
// or Space, the arrow keys and Space on the focused handle, moves it among its siblings; Escape puts it
// back. The move is one text edit through reorderText (outline.js), the edit the Outline's section moves
// make, so each item keeps its own JSON text (ids, marks, nested items) and Undo takes the move back.
// Head rows are not movable, nor the rows of a table with spans or named columns.
import { reorderText, valueAt } from './outline.js';
import { blocksOf, parseJson } from './parse.js';
import { BLOCK_ATTR } from './scroll-sync.js';
import { actionOf } from './shortcuts.js';

const LIST_TYPES = ['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'ordered-list', 'numbered_list'];
const DRAG_TYPE = 'application/x-portable-doc-item';
const HANDLE = 'pg-move';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isList = (b) => isMap(b) && LIST_TYPES.includes(b.type) && Array.isArray(b.items);
// Whether two arrays hold the same number of entries.
const paired = (a, b) => a.every((_, i) => i in b) && b.every((_, i) => i in a);

/**
 * The rows of a table block its body draws: { first, end }, rows first..end-1 (a first row of header
 * cells is the head, as the render reads it), or null when its rows cannot move (spans, named columns).
 */
export function bodyRows(block) {
  if (!isMap(block) || block.type !== 'table' || !Array.isArray(block.rows)) return null;
  if (block.columns !== undefined || (Array.isArray(block.spans) && block.spans.some(isMap))) return null;
  const head = [block.head, block.header].some((h) => Array.isArray(h) && h.some(() => true));
  const top = block.rows[0];
  const cells = isMap(top) && Array.isArray(top.cells) ? top.cells : Array.isArray(top) ? top : [];
  const first = !head && isMap(top) && (top.header || cells.every((c) => isMap(c) && c.header)) ? 1 : 0;
  return { first, end: block.rows.length };
}

/** The editor's text with entry `from` of the array at pointer `list` moved to index `to`: { start, end, replacement, text, path }, or { error }. */
export function moveInList(text, list, from, to) {
  const parsed = parseJson(text);
  if (!parsed.ok) return { error: 'the JSON does not parse; fix it first' };
  const entries = valueAt(parsed.value, list);
  if (!Array.isArray(entries) || entries[from] === undefined || entries[to] === undefined) return { error: 'it is no longer there' };
  const order = entries.map((_, i) => i).filter((i) => i !== from);
  order.splice(to, 0, from);
  const done = reorderText(text, list, order);
  return done.error ? done : { ...done, path: `${list}/${to}` };
}

/**
 * What a key's `action` does on a handle whose siblings run spot.first..spot.end-1: `held` is the
 * picked-up item { from, at } or null. { handled, held, say, move } with move { from, to } on a drop that moves.
 */
export function keyMove(held, action, spot) {
  const place = (i) => `${i - spot.first + 1} of ${spot.end - spot.first}`;
  if (action === 'grab' && !held) return { handled: true, held: { from: spot.index, at: spot.index }, say: `Picked up item ${place(spot.index)}. Arrow keys move it, Space drops it, Escape cancels.` };
  if (action === 'grab' && held.at === held.from) return { handled: true, held: null, say: `Dropped item ${place(held.at)} where it was.` };
  if (action === 'grab') return { handled: true, held: null, say: `Moved item to ${place(held.at)}.`, move: { from: held.from, to: held.at } };
  if (action === 'cancel' && held) return { handled: true, held: null, say: `Move cancelled; the item stays at ${place(held.from)}.` };
  if ((action === 'up' || action === 'down') && held) {
    const at = held.at + (action === 'up' ? -1 : 1);
    if (at < spot.first || at >= spot.end) return { handled: true, held, say: `Item is already ${action === 'up' ? 'first' : 'last'}, at ${place(held.at)}.` };
    return { handled: true, held: { ...held, at }, say: `Item at ${place(at)}.` };
  }
  return { handled: false, held, say: null };
}

function handle(page, list, index, first, end) {
  const button = page.createElement('button');
  button.type = 'button';
  button.className = HANDLE;
  button.draggable = true;
  button.textContent = '↕';
  button.title = 'Drag to move; or press Space, the arrow keys, then Space';
  button.setAttribute('aria-label', 'Move item');
  button.setAttribute('aria-roledescription', 'drag handle');
  Object.assign(button.dataset, { pgList: list, pgIndex: `${index}`, pgFirst: `${first}`, pgEnd: `${end}` });
  return button;
}

// A row's place, read by a drop, and its handle.
const mark = (row, button, list, index) => Object.assign(row.dataset, { pgList: list, pgItem: `${index}` }) && button;

function unmark(row) {
  row.classList.remove('pg-moving', 'pg-move-to');
  if (row.getAttribute('class') === '') row.removeAttribute('class');
}

// The handles of one list element, then of each nested list its items hold.
function markList(el, items, list) {
  const lis = [...el.children].filter((c) => c.tagName === 'LI');
  if (!paired(lis, items)) return;
  lis.forEach((li, i) => {
    li.prepend(mark(li, handle(el.ownerDocument, list, i, 0, items.length), list, i));
    const kids = isMap(items[i]) && Array.isArray(items[i].children) ? items[i].children : [];
    const nested = kids.flatMap((child, k) => (isList(child) ? [k] : []));
    const subs = [...li.children].filter((c) => /^(UL|OL)$/.test(c.tagName) && !c.className);
    if (paired(subs, nested)) subs.forEach((sub, j) => markList(sub, kids[nested[j]].items, `${list}/${i}/children/${nested[j]}/items`));
  });
}

function markTable(el, block, list) {
  const rows = bodyRows(block);
  const trs = el?.tBodies?.[0] ? [...el.tBodies[0].rows] : [];
  if (!rows || !paired(trs, block.rows.slice(rows.first))) return;
  trs.forEach((tr, r) => tr.cells[0]?.prepend(mark(tr, handle(el.ownerDocument, list, rows.first + r, rows.first, rows.end), list, rows.first + r)));
}

/**
 * Adds a Move item handle to each list item and table body row of the Render preview `panel` showing
 * `doc`, and moves them by drag or keys through onMove(list, from, to), which gives an error or null;
 * say(words) tells each step. `focus` ('<list>/<index>') takes the focus back to a handle after a move
 * redraws the preview. Returns a function that takes it all off again.
 */
export function wireReorder(panel, doc, { onMove, say, focus = null, mac = false }) {
  const blocks = blocksOf(doc);
  const root = Array.isArray(doc) ? '' : '/blocks';
  for (const el of panel.querySelectorAll(`[${BLOCK_ATTR}]`)) {
    const n = Number(el.getAttribute(BLOCK_ATTR));
    const block = blocks[n];
    if (isList(block) && /^(UL|OL)$/.test(el.tagName)) markList(el, block.items, `${root}/${n}/items`);
    else if (isMap(block) && block.type === 'table') markTable(el.tagName === 'TABLE' ? el : el.querySelector(':scope > table'), block, `${root}/${n}/rows`);
  }
  let held = null;
  let dragged = null;
  const rowOf = (list, index) => [...panel.querySelectorAll('[data-pg-item]')].find((row) => row.dataset.pgList === list && row.dataset.pgItem === `${index}`);
  const show = () => {
    for (const row of panel.querySelectorAll('.pg-moving, .pg-move-to')) unmark(row);
    if (!held) return;
    rowOf(held.list, held.from)?.classList.add('pg-moving');
    if (held.at !== held.from) rowOf(held.list, held.at)?.classList.add('pg-move-to');
  };
  const moved = (list, from, to, words) => say(onMove(list, from, to) ?? words);
  const onKey = (event) => {
    const button = event.target.closest?.(`.${HANDLE}`);
    const action = button ? actionOf('move', event, mac) : null;
    if (!action) return;
    const spot = { index: Number(button.dataset.pgIndex), first: Number(button.dataset.pgFirst), end: Number(button.dataset.pgEnd) };
    const step = keyMove(held?.button === button ? held : null, action, spot);
    if (!step.handled) return;
    event.preventDefault();
    event.stopPropagation();
    held = step.held ? { ...step.held, button, list: button.dataset.pgList } : null;
    show();
    if (step.move) moved(button.dataset.pgList, step.move.from, step.move.to, step.say);
    else say(step.say);
  };
  const onBlur = (event) => {
    if (held?.button !== event.target) return;
    held = null;
    show();
  };
  // A handle's click is not the preview's: it does not move the editor's caret.
  const onClick = (event) => event.target.closest?.(`.${HANDLE}`) && event.stopPropagation();
  const onDragStart = (event) => {
    const button = event.target.closest?.(`.${HANDLE}`);
    if (!button) return;
    dragged = { list: button.dataset.pgList, from: Number(button.dataset.pgIndex), first: Number(button.dataset.pgFirst), end: Number(button.dataset.pgEnd) };
    event.dataTransfer?.setData(DRAG_TYPE, `${dragged.list}/${dragged.from}`);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  };
  // The row under the pointer among the dragged item's siblings: a nested item's row counts as its parent's.
  const rowAt = (target) => {
    let row = dragged ? target.closest?.('[data-pg-item]') : null;
    while (row && row.dataset.pgList !== dragged.list) row = row.parentElement?.closest('[data-pg-item]');
    return row ?? null;
  };
  const onDragOver = (event) => {
    if (!rowAt(event.target)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  };
  const onDrop = (event) => {
    const row = rowAt(event.target);
    if (!row) return;
    event.preventDefault();
    const { list, from, first, end } = dragged;
    const to = Number(row.dataset.pgItem);
    dragged = null;
    if (to !== from) moved(list, from, to, `Moved item to ${to - first + 1} of ${end - first}.`);
  };
  const listeners = { keydown: onKey, focusout: onBlur, click: onClick, dragstart: onDragStart, dragover: onDragOver, drop: onDrop, dragend: () => (dragged = null) };
  for (const [type, listener] of Object.entries(listeners)) panel.addEventListener(type, listener);
  if (focus) [...panel.querySelectorAll(`.${HANDLE}`)].find((b) => `${b.dataset.pgList}/${b.dataset.pgIndex}` === focus)?.focus();
  return () => {
    for (const [type, listener] of Object.entries(listeners)) panel.removeEventListener(type, listener);
    for (const button of panel.querySelectorAll(`.${HANDLE}`)) button.remove();
    for (const row of panel.querySelectorAll('[data-pg-item]')) {
      unmark(row);
      delete row.dataset.pgItem;
      delete row.dataset.pgList;
    }
  };
}
