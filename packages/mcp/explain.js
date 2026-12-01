import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CODES } from '@portable-doc/validate';
import { eachBlock } from '../cli/block-walk.js';
import { codeDetail } from '../cli/commands/codes.js';
import { explainWith, readCodes, where } from './explain-words.js';

export { readCodes, where } from './explain-words.js';

const codesFile = fileURLToPath(new URL('CODES.md', import.meta.resolve('@portable-doc/validate')));
export const REFUSED_WHEN = readCodes(fs.readFileSync(codesFile, 'utf8'));

// Each code's fix, the next step `portable-doc codes <code>` prints, or null for a code with none.
// 'Refused when' says what broke; the fix says what to do, so an agent does not loop.
export const FIX = new Map(CODES.map((code) => [code, codeDetail(code)?.fix ?? null]));

const words = explainWith(REFUSED_WHEN);
// Each id's first block and each block's id, from one walk, keyed by the validator's pointers
// (a bare blocks array has no /blocks in front), so a duplicate's explanation names its first use.
function firstUses(doc) {
  const blocks = Array.isArray(doc) ? doc : doc?.blocks;
  const first = new Map();
  const idAt = new Map();
  eachBlock(blocks, (b, path) => {
    if (typeof b.id !== 'string' || b.id === '') return;
    const at = Array.isArray(doc) ? path.slice('/blocks'.length) : path;
    idAt.set(at, b.id);
    if (!first.has(b.id)) first.set(b.id, at);
  });
  return (path) => {
    const block = typeof path === 'string' && path.endsWith('/id') ? path.slice(0, -3) : null;
    const at = first.get(idAt.get(block));
    return at === undefined || at === block ? null : at;
  };
}

export const explain = (errors, doc) => {
  const firstOf = doc === undefined ? () => null : firstUses(doc);
  return words(errors, doc).map((e) => {
    if (e.code !== 'duplicate_block_id') return { ...e, fix: FIX.get(e.code) ?? null };
    const first = firstOf(e.path);
    const text = first === null ? e.text : `${e.text} The first block with this id is at ${where(first, doc)}.`;
    return { ...e, text, fix: FIX.get(e.code) ?? null, first };
  });
};
