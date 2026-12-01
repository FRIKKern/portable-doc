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
// Cut at max UTF-16 units, one less where that would split a surrogate pair, so no half emoji is shown.
const clip = (text, max = 100) => (text.length > max ? `${text.slice(0, /[\ud800-\udbff]/.test(text[max - 1]) && /[\udc00-\udfff]/.test(text[max]) ? max - 1 : max)}…` : text);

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
  // A card or callout slot reads as the block names it: slots/body/1 is "body, block 2".
  let slot = null;
  const say = (word) => {
    words.push(slot === null ? word : `${slot}, ${word}`);
    slot = null;
  };
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    holders.push(node);
    if (i === 0 && key === 'blocks' && !Array.isArray(doc)) {
      node = doc?.blocks;
      continue;
    }
    const slotted = node === undefined || (isMap(node) && ['card', 'callout'].includes(node.type));
    if (key === 'slots' && slotted && i + 1 < keys.length && !isIndex(keys[i + 1])) {
      const slots = isMap(node) && Object.hasOwn(node, key) ? node[key] : undefined;
      holders.push(slots);
      node = isMap(slots) && Object.hasOwn(slots, keys[++i]) ? slots[keys[i]] : undefined;
      slot = clip(keys[i]);
      continue;
    }
    const cell = isMap(node) && node.type === 'table' ? cellWords(keys, i) : null;
    if (cell) {
      say(cell.word);
      for (let k = 0; k < cell.used; k++) {
        if (k) holders.push(node);
        node = (isMap(node) || Array.isArray(node)) && Object.hasOwn(node, keys[i + k]) ? node[keys[i + k]] : undefined;
      }
      i += cell.used - 1;
      continue;
    }
    const index = isIndex(key) ? Number(key) : null;
    if (Array.isArray(node) || (node === undefined && index !== null)) {
      const child = Array.isArray(node) ? node[index ?? -1] : undefined;
      const noun = holdsBlocks(keys, holders, i, rootIsBlocks) ? 'block' : 'item';
      say(index === null ? `"${clip(key)}"` : `${noun} ${index + 1}${describe(child)}`);
      node = child;
    } else {
      say(`field "${clip(key)}"`);
      node = isMap(node) && Object.hasOwn(node, key) ? node[key] : undefined;
    }
  }
  if (slot !== null) words.push(slot);
  return tail(words) || 'the blocks array';
}

// A table's rows or head named as a person counts them in the rendered table, from 1:
// rows/1/3 and a cells-map row's rows/1/cells/3 are "row 2, cell 4"; head/0 is "header cell 1".
function cellWords(keys, i) {
  const [list, row, next, after] = keys.slice(i, i + 4);
  if (!['rows', 'head'].includes(list) || !isIndex(row)) return null;
  if (list === 'head') return { word: `header cell ${Number(row) + 1}`, used: 2 };
  if (next === 'cells' && isIndex(after)) return { word: `row ${Number(row) + 1}, cell ${Number(after) + 1}`, used: 4 };
  if (isIndex(next)) return { word: `row ${Number(row) + 1}, cell ${Number(next) + 1}`, used: 3 };
  return { word: `row ${Number(row) + 1}`, used: 2 };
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
export function distance(a, b) {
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

// A heading's words on one line, or null when it has none or cannot be read.
function headingText(block) {
  try {
    return clip(toPlainText([block]).replace(/\s+/g, ' ').trim()) || null;
  } catch {
    return null;
  }
}

/** The plain text of the nearest top-level heading at or before the path's top-level block, or null; seen caches it by index. */
function headingAbove(path, doc, seen) {
  const keys = path.split('/').slice(1);
  const key = Array.isArray(doc) ? keys[0] : keys[0] === 'blocks' ? keys[1] : undefined;
  const blocks = Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : undefined;
  if (key === undefined || !isIndex(key) || !Array.isArray(blocks)) return null;
  const start = Math.min(Number(key), blocks.length - 1);
  let i = start;
  while (i >= 0 && !seen.has(i) && !(isMap(blocks[i]) && typeof blocks[i].type === 'string' && isHeading(blocks[i]))) i--;
  const under = i < 0 ? null : seen.has(i) ? seen.get(i) : headingText(blocks[i]);
  seen.set(start, under);
  return under;
}

/** The block a missing /type belongs to, when the path sits where blocks go (not an inline node), else undefined. */
function blockAt(path, doc) {
  const keys = path.split('/').slice(1, -1).map(unescape);
  const holders = [];
  let node = doc;
  for (const key of keys) {
    holders.push(node);
    node = (isMap(node) || Array.isArray(node)) && Object.hasOwn(node, key) ? node[key] : undefined;
  }
  const last = keys.length - 1;
  return last >= 0 && isIndex(keys[last]) && holdsBlocks(keys, holders, last, Array.isArray(doc)) ? node : undefined;
}

// Each block type's own fields, and the fields every type has (id, role…), which say nothing about which it is.
const TYPE_FIELDS = blockSchema.properties.type.enum.filter((name) => blockSchema.definitions.blocks[name]).map((name) => [name, new Set(Object.keys(blockSchema.definitions.blocks[name].properties ?? {}))]);
const SHARED = [...TYPE_FIELDS[0][1]].filter((key) => TYPE_FIELDS.every(([, fields]) => fields.has(key)));

/** The one block type whose fields hold every key of `block` with the fewest extra fields; undefined on none or a tie. */
function guessType(block) {
  if (!isMap(block)) return undefined;
  const keys = Object.keys(block).filter((key) => key !== 'type' && !SHARED.includes(key));
  if (!keys.length) return undefined;
  const fits = TYPE_FIELDS.filter(([, fields]) => keys.every((key) => fields.has(key))).sort((a, b) => a[1].size - b[1].size);
  return fits.length === 1 || (fits.length > 1 && fits[0][1].size < fits[1][1].size) ? fits[0][0] : undefined;
}

function hint(code, path, doc) {
  if (code === 'missing_required_field' && path.endsWith('/type')) {
    const guess = guessType(blockAt(path, doc));
    return guess === undefined ? '' : `Did you mean type "${guess}"? `;
  }
  if (code === 'wrong_field_type' && path.endsWith('/content')) {
    const value = valueAt(path, doc);
    // The commonest wrong shape: content written as a plain string.
    if (typeof value === 'string') return `content takes inline nodes: [{ "type": "text", "value": ${JSON.stringify(clip(value, 40))} }], or put the words in text. `;
  }
  if (code !== 'unknown_block_type' || !path.endsWith('/type')) return '';
  const near = nearestType(valueAt(path, doc));
  return near === undefined ? '' : `Did you mean ${near}? `;
}

// An explain function over one code → words map (from readCodes).
export function explainWith(refusedWhen) {
  return (errors, doc) => {
    const seen = new Map();
    return errors.map(({ code, path, message }) => {
      const at = where(path, doc);
      const why = plain(refusedWhen.get(code));
      return { code, path, where: at, under: headingAbove(path, doc, seen), text: `${at}: ${message ? `${message}. ` : ''}${hint(code, path, doc)}Refused when ${why}.` };
    });
  };
}
