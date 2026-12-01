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

// Each block id's first block, by pointer, and each block's id: one walk, as validate reads the tree.
function firstHolders(doc) {
  const first = new Map();
  const idAt = new Map();
  const bare = Array.isArray(doc);
  eachBlock(bare ? doc : doc?.blocks, (b, path) => {
    const at = bare ? path.slice('/blocks'.length) : path;
    if (typeof b.id !== 'string' || b.id === '') return;
    idAt.set(at, b.id);
    if (!first.has(b.id)) first.set(b.id, at);
  });
  return { first, idAt };
}

const words = explainWith(REFUSED_WHEN);
// A duplicate_block_id also carries first: the pointer of the earlier block with that id (null with no doc), since either may be the wrong one.
export function explain(errors, doc) {
  let holders;
  return words(errors, doc).map((e) => {
    const out = { ...e, fix: FIX.get(e.code) ?? null };
    if (e.code !== 'duplicate_block_id') return out;
    holders ??= doc === undefined ? null : firstHolders(doc);
    const id = e.path.endsWith('/id') ? holders?.idAt.get(e.path.slice(0, -3)) : undefined;
    const first = id === undefined ? null : (holders.first.get(id) ?? null);
    if (first === null) return { ...out, first };
    return { ...out, text: `${e.text} The first block with this id is at ${where(first, doc)}.`, first };
  });
}
