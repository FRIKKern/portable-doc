// HTML on the clipboard (a section copied from a web page or Google Docs) as blocks, read by the
// HTML import (packages/text/from-html.js): put after the block the caret is in, or a new doc when
// the editor is empty. Plain functions, so the tests run them without a browser.
import { readHtml } from '@portable-doc/text';
import { eachBlock } from '../../packages/cli/block-walk.js';
import { indentOf } from './editing.js';
import { parseJson, rangeOfPointer, tidyJson } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

const TAG = /<(\/?)([a-z][a-z0-9]*)\b([^>]*)>/gi;
const STYLE = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i;
const OWN = { b: 'strong', strong: 'strong', i: 'em', em: 'em', span: null };
const decl = (style, prop) => new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]*)`, 'i').exec(style)?.[1].replace(/!important/i, '').trim().toLowerCase() ?? null;
// true for a bold weight, false for a normal one, null when the style does not say.
function heavy(weight) {
  if (weight === null || weight === '') return null;
  if (weight === 'bold' || weight === 'bolder') return true;
  if (weight === 'normal' || weight === 'lighter') return false;
  const n = Number(weight);
  return Number.isFinite(n) ? n >= 600 : null;
}
function slanted(style) {
  const value = decl(style, 'font-style');
  return value === null ? null : value === 'italic' || value.startsWith('oblique') ? true : value === 'normal' ? false : null;
}

/**
 * `html` with the marks its <span>, <b>, <i>, <strong> and <em> say by style written as tags, as
 * Google Docs marks them: font-weight 600 to 900 or bold is <strong>, font-style italic is <em>,
 * line-through is <s>. A tag that says no mark is dropped, its words kept: a <span> of fonts and
 * colours, and the <b style="font-weight:normal" id="docs-internal-guid-…"> Docs wraps around a
 * whole copy, which would otherwise hold its headings and lists as words. Other tags stay as written.
 */
export function marksByStyle(html) {
  const open = []; // each element rewritten and still open: its name and the close tags it now ends with
  return String(html ?? '').replace(TAG, (tag, slash, raw, attrs) => {
    const name = raw.toLowerCase();
    if (!Object.hasOwn(OWN, name)) return tag;
    if (slash) {
      const k = open.findLastIndex((o) => o.name === name);
      return k === -1 ? tag : open.splice(k).reverse().map((o) => o.close).join('');
    }
    const m = STYLE.exec(attrs);
    const style = m ? (m[1] ?? m[2]) : '';
    const bold = heavy(decl(style, 'font-weight'));
    const italic = slanted(style);
    const marks = [];
    if (OWN[name] === 'strong' ? bold !== false : bold === true) marks.push('strong');
    if (OWN[name] === 'em' ? italic !== false : italic === true) marks.push('em');
    if (/line-through/i.test(decl(style, 'text-decoration(?:-line)?') ?? '')) marks.push('s');
    open.push({ name, close: [...marks].reverse().map((x) => `</${x}>`).join('') });
    return marks.map((x) => `<${x}>`).join('');
  });
}

/**
 * The clipboard's HTML as top blocks, each with a fresh id (pasted-1, pasted-2, … skipping the
 * ids in `taken`, which gains them): { blocks, notices }, the notices as readHtml gives them. The
 * whole copy is read, not only an article in it.
 */
export function blocksFromClipboard(html, taken = new Set()) {
  const { blocks, notices } = readHtml(marksByStyle(html), { wholePage: true });
  let n = 0;
  const fresh = () => {
    do {
      n += 1;
    } while (taken.has(`pasted-${n}`));
    taken.add(`pasted-${n}`);
    return `pasted-${n}`;
  };
  return { blocks: blocks.map(({ type, id: _, ...rest }) => ({ type, id: fresh(), ...rest })), notices };
}

/** The clipboard's HTML as a new doc for the editor, as docFromMarkdown gives Markdown: { text, blocks, notices }, or { error } over `limit`. */
export function docFromHtml(html, limit = MAX_DOC_BYTES) {
  const { blocks, notices } = blocksFromClipboard(html);
  const compact = JSON.stringify({ blocks });
  if (overCap(compact, limit)) return { error: `The pasted page makes a doc too big for the editor (over ${limit / 1_000_000} MB)`, blocks: blocks.length, notices };
  return { text: tidyJson(compact, limit), blocks: blocks.length, notices };
}

/** Whether a key press is Shift+paste (Ctrl+Shift+V, Cmd+Shift+V on a Mac), which always pastes plain text. */
export const plainPasteKey = (event) => Boolean(event.shiftKey && (event.ctrlKey || event.metaKey) && typeof event.key === 'string' && event.key.toLowerCase() === 'v');

const hasHtml = (html) => typeof html === 'string' && /<[a-z]/i.test(html);
const plural = (n, word) => `${n} ${n === 1 ? word : `${word}s`}`;

// Plain text a code editor copies from JSON: a whole doc or value that parses, or a piece of one that opens an object.
function looksLikeJson(plain) {
  const text = String(plain ?? '').replace(/^\uFEFF/, '').trim();
  if (text.startsWith('{')) return true;
  if (!text.startsWith('[')) return false;
  try {
    return typeof JSON.parse(text) === 'object';
  } catch {
    return false;
  }
}

// Whether offset `caret` in `text` (JSON that parses) sits inside a string, between its quotes.
function inString(text, caret) {
  if (caret === null) return false;
  let inside = false;
  let escaped = false;
  for (const ch of String(text).slice(0, caret)) {
    if (escaped) escaped = false;
    else if (inside && ch === '\\') escaped = true;
    else if (ch === '"') inside = !inside;
  }
  return inside;
}

/**
 * What pasting the clipboard's `html` (its plain text `plain`) does to the editor's text `current`,
 * the caret at offset `caret` (null: at the end): null when it pastes as text, as before (no HTML,
 * HTML with no blocks, JSON with no blocks list to add to, plain text that is JSON as a code
 * editor copies it, or a caret inside a JSON string); { newDoc: true } when the editor is empty, so the
 * HTML makes a new doc (the html way in); else { text, at, status } with the blocks after the top
 * block the caret is in or after (`at` the first one's path), laid out as the text was, or { error } over `limit`.
 */
export function pastedHtml(html, current, caret = null, limit = MAX_DOC_BYTES, plain = '') {
  if (!hasHtml(html) || looksLikeJson(plain)) return null;
  if (String(current ?? '').trim() === '') return blocksFromClipboard(html).blocks.length ? { newDoc: true } : null;
  if (inString(current, caret)) return null;
  let notices = [];
  const placed = placeBlocks(current, caret, (taken) => {
    const read = blocksFromClipboard(html, taken);
    notices = read.notices;
    return read.blocks;
  }, limit);
  if (!placed) return null;
  if (placed.tooBig) return { error: `the pasted blocks make the doc too big for the editor (over ${limit / 1_000_000} MB)` };
  const [first] = notices;
  const noted = first ? ` ${plural(notices.length, 'notice')}, the first ${first.code}${first.line ? ` at line ${first.line}` : ''}.` : '';
  return { text: placed.text, at: placed.at, status: `Pasted ${plural(placed.count, 'block')} from the clipboard at ${placed.at}.${noted} Shift+paste pastes plain text.` };
}

/**
 * The editor's text `current` (JSON that parses: a doc or a blocks list) with the blocks `make(taken)`
 * gives (`taken`, the block ids already in it) after the top block the caret at `caret` is in or after
 * (null: at the end), laid out as the text was: { text, at, count }, `at` the first new block's path;
 * { tooBig: true } over `limit`; null when the text holds no blocks list or `make` gives none.
 */
export function placeBlocks(current, caret, make, limit = MAX_DOC_BYTES) {
  const parsed = parseJson(current);
  const doc = parsed.ok ? parsed.value : null;
  const list = Array.isArray(doc) ? doc : doc && typeof doc === 'object' && Array.isArray(doc.blocks) ? doc.blocks : null;
  if (!list) return null;
  const taken = new Set();
  eachBlock(list, (b) => typeof b.id === 'string' && taken.add(b.id));
  const blocks = make(taken);
  if (!blocks.length) return null;
  const pointer = (i) => (Array.isArray(doc) ? `/${i}` : `/blocks/${i}`);
  // How many top blocks start before the caret, found by halves: the new ones go after them.
  let [lo, hi] = [caret === null ? list.length : 0, list.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const range = rangeOfPointer(current, pointer(mid));
    if (range && range.start < caret) lo = mid + 1;
    else hi = mid;
  }
  const next = list.slice(0, lo).concat(blocks, list.slice(lo));
  const out = Array.isArray(doc) ? next : { ...doc, blocks: next };
  const text = JSON.stringify(out, null, indentOf(current)) + (/\n\s*$/.test(current) ? '\n' : '');
  if (overCap(text, limit)) return { tooBig: true };
  return { text, at: pointer(lo), count: blocks.length };
}
