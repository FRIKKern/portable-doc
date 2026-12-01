import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CODES } from '@portable-doc/validate';
import { codeDetail } from '../cli/commands/codes.js';
import { eachBlock } from '../cli/block-walk.js';
import { explainWith, readCodes, where } from './explain-words.js';

export { readCodes, where } from './explain-words.js';

const codesFile = fileURLToPath(new URL('CODES.md', import.meta.resolve('@portable-doc/validate')));
export const REFUSED_WHEN = readCodes(fs.readFileSync(codesFile, 'utf8'));

// Each code's fix, the next step `portable-doc codes <code>` prints, or null for a code with none.
// 'Refused when' says what broke; the fix says what to do, so an agent does not loop.
export const FIX = new Map(CODES.map((code) => [code, codeDetail(code)?.fix ?? null]));

const words = explainWith(REFUSED_WHEN);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// Each block id's first block, as a JSON pointer, from one walk of the doc.
function firstBlocks(doc) {
  const first = new Map();
  const bare = Array.isArray(doc);
  eachBlock(bare ? doc : isMap(doc) ? doc.blocks : undefined, (b, path) => {
    if (typeof b.id === 'string' && b.id !== '' && !first.has(b.id)) first.set(b.id, bare ? path.slice('/blocks'.length) : path);
  });
  return first;
}

// The block that already held a duplicate id: validate points at the second, and the first may be the wrong one.
function firstOf(path, doc, first) {
  if (!path.endsWith('/id')) return null;
  const own = path.slice(0, -'/id'.length);
  const keys = own.split('/').slice(1).map((k) => k.replaceAll('~1', '/').replaceAll('~0', '~'));
  const block = keys.reduce((n, k) => (n !== null && typeof n === 'object' && Object.hasOwn(n, k) ? n[k] : undefined), doc);
  const at = isMap(block) && typeof block.id === 'string' ? first.get(block.id) : undefined;
  return at === undefined || at === own ? null : at;
}

export function explain(errors, doc) {
  const first = errors.some((e) => e.code === 'duplicate_block_id') && doc !== undefined ? firstBlocks(doc) : new Map();
  return words(errors, doc).map((e) => {
    if (e.code !== 'duplicate_block_id') return { ...e, fix: FIX.get(e.code) ?? null };
    const at = firstOf(e.path, doc, first);
    return { ...e, text: at === null ? e.text : `${e.text} The first block with this id is at ${where(at, doc)}.`, first: at, fix: FIX.get(e.code) ?? null };
  });
}
