import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CODES } from '@portable-doc/validate';
import { codeDetail } from '../cli/commands/codes.js';
import { explainWith, readCodes } from './explain-words.js';

export { readCodes, where } from './explain-words.js';

const codesFile = fileURLToPath(new URL('CODES.md', import.meta.resolve('@portable-doc/validate')));
export const REFUSED_WHEN = readCodes(fs.readFileSync(codesFile, 'utf8'));

// Each code's fix, the next step `portable-doc codes <code>` prints, or null for a code with none.
// 'Refused when' says what broke; the fix says what to do, so an agent does not loop.
export const FIX = new Map(CODES.map((code) => [code, codeDetail(code)?.fix ?? null]));

const words = explainWith(REFUSED_WHEN);
export const explain = (errors, doc) => words(errors, doc).map((e) => ({ ...e, fix: FIX.get(e.code) ?? null }));
