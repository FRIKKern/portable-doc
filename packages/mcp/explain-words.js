// The plain words for validation errors, with no Node imports, so a browser bundle
// (the docs-site playground) can explain errors the same way the MCP server does.
import { CODES, blockSchema } from '@portable-doc/validate';
import { toPlainText } from '@portable-doc/text';
import { isHeading } from '../cli/block-walk.js';

export function readCodes(markdown) {
  const rows = new Map();
  for (const line of markdown.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    const code = cells[1]?.match(/^`([a-z_]+)`$/)?.[1];
    if (code && CODES.includes(code)) rows.set(code, cells[2]);
  }
  const missing = CODES.filter((c) => !rows.has(c));
  if (missing.length) throw new Error(`CODES.md has no row for ${missing.join(', ')}`);
  return rows;
}

const MAX_WHERE = 1_000;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const unescape = (key) => key.replaceAll('~1', '/').replaceAll('~0', '~');
const plain = (text) => text.replaceAll('`', '');
const isIndex = (key) => /^(0|[1-9]\d*)$/.test(key);
// Cut at 100 UTF-16 units, one less where that would split a surrogate pair, so no half emoji is shown.
const clip = (text) => (text.length > 100 ? `${text.slice(0, /[\ud800-\udbff]/.test(text[99]) && /[\udc00-\udfff]/.test(text[100]) ? 99 : 100)}…` : text);

function describe(block) {
  if (!isMap(block)) return '';
  const bits = [typeof block.type === 'string' ? clip(block.type) : null, typeof block.id === 'string' && block.id ? `id "${clip(block.id)}"` : null].filter(Boolean);
  return bits.length ? ` (${bits.join(', ')})` : '';
}

export function where(path, doc) {
  if (path === '') return 'the doc';
  const keys = path.split('/').slice(1).map(unescape);
  const words = [];
  let node = doc;
  // Without a doc, a leading index can only come from a bare blocks array.
  const rootIsBlocks = Array.isArray(doc) || doc === undefined;
  const holders = [];
  for (const [i, key] of keys.entries()) {
    holders.push(node);
    if (i === 0 && key === 'blocks' && !Array.isArray(doc)) {
      node = doc?.blocks;
      continue;
    }
    const index = isIndex(key) ? Number(key) : null;
    if (Array.isArray(node) || (node === undefined && index !== null)) {
      const child = Array.isArray(node) ? node[index ?? -1] : undefined;
      const noun = holdsBlocks(keys, holders, i, rootIsBlocks) ? 'block' : 'item';
      words.push(index === null ? `"${clip(key)}"` : `${noun} ${index + 1}${describe(child)}`);
      node = child;
    } else {
      words.push(`field "${clip(key)}"`);
      node = isMap(node) && Object.hasOwn(node, key) ? node[key] : undefined;
    }
  }
  return tail(words) || 'the blocks array';
}

// The arrays the schema fills with blocks ($ref '#'): blocks, children, a card or
// callout slot (slots/<name>), and a cell of a columns block (columns/<n>).
function holdsBlocks(keys, holders, i, rootIsBlocks) {
  const parent = i > 0 ? keys[i - 1] : rootIsBlocks ? 'blocks' : null;
  if (['blocks', 'children'].includes(parent)) return true;
  if (i < 2) return false;
  const grand = keys[i - 2];
  const owner = holders[i - 2];
  if (grand === 'slots') return !isIndex(parent);
  if (grand === 'columns') return isIndex(parent) && (!isMap(owner) || owner.type === undefined || owner.type === 'columns');
  return false;
}

function tail(words) {
  let kept = words.length;
  let size = 0;
  while (kept > 0 && size + words[kept - 1].length + 3 <= MAX_WHERE) size += words[--kept].length + 3;
  return [...(kept > 0 ? ['…'] : []), ...words.slice(kept)].join(' › ');
}

/** Edit distance between two strings (insert, delete or change one character). */
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The real block type nearest to `type`: the same name in other case, else the closest within 2 edits. */
export function nearestType(type) {
  if (typeof type !== 'string' || type.length > 100) return undefined;
  const names = blockSchema.properties.type.enum;
  const lower = type.toLowerCase();
  let best = names.find((name) => name.toLowerCase() === lower);
  if (best !== undefined) return best;
  let bestDistance = 3;
  for (const name of names) {
    const d = distance(type, name);
    if (d < bestDistance) [best, bestDistance] = [name, d];
  }
  return best;
}

/** The value at a JSON pointer, own keys only, or undefined. */
function valueAt(path, doc) {
  let node = doc;
  for (const key of path.split('/').slice(1).map(unescape)) {
    if (typeof node !== 'object' || node === null || !Object.hasOwn(node, key)) return undefined;
    node = node[key];
  }
  return node;
}

const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** For each top-level block, the plain text of the nearest heading at or before it, or null. */
function sections(doc) {
  let last = null;
  return blocksOf(doc).map((b) => (last = (isMap(b) && isHeading(b) && toPlainText([b]).trim()) || last));
}

/** The index of the top-level block a path sits in, or null. */
function topIndex(path, doc) {
  const key = Array.isArray(doc) ? path.split('/')[1] : path.match(/^\/blocks\/([^/]+)/)?.[1];
  return key !== undefined && isIndex(key) ? Number(key) : null;
}

function hint(code, path, doc) {
  if (code !== 'unknown_block_type' || !path.endsWith('/type')) return '';
  const near = nearestType(valueAt(path, doc));
  return near === undefined ? '' : `Did you mean ${near}? `;
}

// An explain function over one code → words map (from readCodes); under is the section's heading.
export function explainWith(refusedWhen) {
  return (errors, doc) => {
    let headings; // worked out once, at the first error in a top-level block
    return errors.map(({ code, path, message }) => {
      const at = where(path, doc);
      const index = topIndex(path, doc);
      if (index !== null) headings ??= sections(doc);
      const under = index === null ? null : (headings[Math.min(index, headings.length - 1)] ?? null);
      const why = plain(refusedWhen.get(code));
      return { code, path, where: at, under, text: `${at}: ${message ? `${message}. ` : ''}${hint(code, path, doc)}Refused when ${why}.` };
    });
  };
}
