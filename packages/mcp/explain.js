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

// Each later block id's pointer (`<block>/id`) to the pointer of the first block with that id:
// validate names only the later block, and the first may be the one to rename.
function firstHolders(doc) {
  const base = Array.isArray(doc) ? '' : '/blocks';
  const seen = new Map();
  const first = new Map();
  eachBlock(Array.isArray(doc) ? doc : doc?.blocks, (b, path) => {
    if (typeof b.id !== 'string' || b.id === '') return;
    const at = base + path.slice('/blocks'.length);
    if (seen.has(b.id)) first.set(`${at}/id`, seen.get(b.id));
    else seen.set(b.id, at);
  });
  return first;
}

const words = explainWith(REFUSED_WHEN);
// A duplicate_block_id also carries first, the earlier block's pointer (null with no doc), named at the end of its text.
export function explain(errors, doc) {
  const holders = doc !== undefined && errors.some((e) => e.code === 'duplicate_block_id') ? firstHolders(doc) : new Map();
  return words(errors, doc).map((e) => {
    const out = { ...e, fix: FIX.get(e.code) ?? null };
    if (e.code !== 'duplicate_block_id') return out;
    const first = holders.get(e.path) ?? null;
    return first === null ? { ...out, first } : { ...out, text: `${out.text} The first block with this id is at ${where(first, doc)}.`, first };
  });
}
