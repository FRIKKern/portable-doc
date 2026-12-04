// Scroll sync between the JSON editor and the Render preview: each top-level block's lines in the
// editor (found as the Check tab's jumps find a path) and its element in the preview (marked
// data-pg-block by the playground's render). Plain functions: the tests run them without a browser.
import { rangeOfPointer } from './parse.js';

export const SYNC_KEY = 'portable-doc:playground-scroll-sync';
export const BLOCK_ATTR = 'data-pg-block';
// How long (ms) after one side's last scroll the other side's scroll events are taken as the echo
// of the sync, not as the viewer scrolling there.
const HOLD = 150;

const TOP = Symbol('top-level block');

/** The doc's top-level blocks, each copied with its index under a symbol the renderer keeps through capDepth. */
export function tagBlocks(blocks) {
  return blocks.map((block, index) => (block && typeof block === 'object' && !Array.isArray(block) ? { ...block, [TOP]: index } : block));
}

/** The render's blockAttributes: a top-level block's root element gets data-pg-block, a nested one nothing. */
export function blockMark(block) {
  return Object.hasOwn(block ?? {}, TOP) ? { [BLOCK_ATTR]: block[TOP] } : undefined;
}

/** The render's HTML without the sync's marks, for a file that leaves the page (an EPUB). */
export function withoutMarks(html) {
  return html.replace(/ data-pg-block="\d+"/g, '');
}

/**
 * Each top-level block's place in the JSON `text`, in order: { start, end } offsets and its
 * { first, last } 1-based lines. [] when the text holds no blocks array to walk.
 */
export function blockLines(text) {
  const root = rangeOfPointer(text, '');
  if (!root) return [];
  let list = root;
  if (text[root.start] === '{') {
    list = rangeOfPointer(text, '/blocks');
    if (!list || list.start === root.start) return [];
  }
  if (text[list.start] !== '[') return [];
  const spans = [];
  const close = list.end - 1;
  let depth = 0;
  let start = -1;
  let end = -1;
  for (let i = list.start + 1; i < close; i += 1) {
    const c = text[i];
    if (c === ' ' || c === '\n' || c === '\r' || c === '\t') continue;
    if (c === ',' && depth === 0) {
      if (start !== -1) spans.push({ start, end });
      start = -1;
      continue;
    }
    if (start === -1) start = i;
    if (c === '"') {
      i += 1;
      while (i < close && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    } else if (c === '{' || c === '[') depth += 1;
    else if (c === '}' || c === ']') depth -= 1;
    end = i + 1;
  }
  if (start !== -1) spans.push({ start, end });
  // Lines in one pass: the offsets only grow.
  let line = 1;
  let at = 0;
  const lineOf = (offset) => {
    for (; at < offset; at += 1) if (text[at] === '\n') line += 1;
    return line;
  };
  return spans.map((span) => ({ ...span, first: lineOf(span.start), last: lineOf(Math.max(span.start, span.end - 1)) }));
}

// The last index whose key(i) is at or before `value`, or -1 (keys grow with the index).
function lastAtOrBefore(count, key, value) {
  let low = 0;
  let high = count - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (key(mid) <= value) {
      found = mid;
      low = mid + 1;
    } else high = mid - 1;
  }
  return found;
}

/** The top-level block holding `offset` (a caret), the one before a gap, the first before any; -1 with no blocks. */
export function blockAtOffset(blocks, offset) {
  if (blocks.length === 0) return -1;
  return Math.max(0, lastAtOrBefore(blocks.length, (i) => blocks[i].start, offset));
}

/** The editor's top as { index, fraction } of the block there: `line` may be fractional (scrollTop / line height + 1). */
export function blockAtLine(blocks, line) {
  if (blocks.length === 0) return null;
  const index = Math.max(0, lastAtOrBefore(blocks.length, (i) => blocks[i].first, line));
  const { first, last } = blocks[index];
  return { index, fraction: Math.min(1, Math.max(0, (line - first) / (last - first + 1))) };
}

/** The editor line (fractional, 1-based) that shows `fraction` of block `index`, or null when there is no such block. */
export function lineOfBlock(blocks, index, fraction = 0) {
  const block = blocks[index];
  return block ? block.first + fraction * (block.last - block.first + 1) : null;
}

/**
 * The preview's top as { index, fraction }: `tops` are the marked elements' { index, top, height }
 * in the preview's scroll space, in page order; `scrollTop` is the preview's.
 */
export function blockAtTop(tops, scrollTop) {
  if (tops.length === 0) return null;
  const at = Math.max(0, lastAtOrBefore(tops.length, (i) => tops[i].top, scrollTop));
  const { index, top, height } = tops[at];
  return { index, fraction: height === 0 ? 0 : Math.min(1, Math.max(0, (scrollTop - top) / height)) };
}

/** The preview scrollTop that puts `fraction` of block `index` at its top, or null when the block shows no element. */
export function topOfBlock(tops, index, fraction = 0) {
  const shown = tops.find((t) => t.index === index);
  return shown ? shown.top + fraction * shown.height : null;
}

/**
 * The sync between the two sides, 'editor' and 'preview'. `scrolled(side)` is each scroll event:
 * the side the viewer scrolls leads, and the other follows once per animation frame (`frame`) through
 * `follow(lead)`. The follower's own scroll events while the lead still moves are ignored, so the
 * sync never fights the viewer. `hold(side)` makes a side lead without a scroll (a click there).
 * Nothing moves while `on()` is false.
 */
export function scrollSync({ on, follow, frame, now = () => Date.now() }) {
  let lead = null;
  let leadAt = -Infinity;
  let queued = false;
  const hold = (side) => {
    lead = side;
    leadAt = now();
  };
  const scrolled = (side) => {
    if (!on()) return;
    if (lead !== side && now() - leadAt < HOLD) return;
    hold(side);
    if (queued) return;
    queued = true;
    frame(() => {
      queued = false;
      if (on()) follow(lead);
    });
  };
  return { scrolled, hold };
}

/** Whether sync is on as kept for this viewer: on unless they turned it off. */
export function readSync(storage) {
  try {
    return storage?.getItem(SYNC_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Keeps the viewer's choice; a blocked store keeps nothing. */
export function saveSync(storage, on) {
  try {
    storage?.setItem(SYNC_KEY, on ? 'on' : 'off');
  } catch {
    // A full or blocked store keeps no choice.
  }
}
