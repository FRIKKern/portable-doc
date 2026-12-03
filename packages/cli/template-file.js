// SPDX-License-Identifier: Apache-2.0
// A team's own template for `portable-doc new --template FILE`: a doc whose strings may hold
// {{name}} placeholders: {{title}} and {{date}} are filled for it, any other name from
// --set name=value. Each is filled in every string value as text (keys are left alone), a name
// with no value refuses the template unless kept, and the filled doc must pass validate.

import { validate } from '@portable-doc/validate';
import { errorLine, parseDoc, readUtf8, readWords } from './shared.js';
import { shown } from './words.js';

/** Today as YYYY-MM-DD, in local time. */
export const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** A {{name}} placeholder; a name is a letter or _, then letters, digits, _ or -. */
const PLACEHOLDER = /\{\{([A-Za-z_][\w-]*)\}\}/g;
/** The names --set may give: a placeholder's name. */
export const NAME = /^[A-Za-z_][\w-]*$/;

/** Every {{name}} in the string values of `value` (not its keys), in order of first use. */
export function placeholders(value, out = new Set()) {
  if (typeof value === 'string') for (const [, name] of value.matchAll(PLACEHOLDER)) out.add(name);
  else if (Array.isArray(value)) for (const item of value) placeholders(item, out);
  else if (typeof value === 'object' && value !== null) for (const item of Object.values(value)) placeholders(item, out);
  return out;
}

/** `value` with each {{name}} that `words` (a Map) holds replaced by its value, as text, in one pass. */
const filled = (value, words) => {
  if (typeof value === 'string') return value.replace(PLACEHOLDER, (whole, name) => (words.has(name) ? words.get(name) : whole));
  if (Array.isArray(value)) return value.map((item) => filled(item, words));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, filled(item, words)]));
};

/**
 * `doc` with its placeholders filled from `words` (a Map name → text): { doc }; { missing } naming
 * each placeholder with no value, unless `keep` leaves those as written; or { errors } when the
 * filled doc does not pass validate.
 */
export function fillDoc(doc, words, keep = false) {
  const missing = [...placeholders(doc)].filter((name) => !words.has(name));
  if (missing.length && !keep) return { missing };
  const out = filled(doc, words);
  const result = validate(out);
  return result.ok ? { doc: out } : { errors: result.errors };
}

/** The --set words a template needs beyond title and date. */
export const needs = (doc) => [...placeholders(doc)].filter((name) => name !== 'title' && name !== 'date');

/**
 * The template in `file` with {{title}}, {{date}} and each name `set` (a Map) gives filled: { doc },
 * { missing } naming each name with no value (unless keepPlaceholders), or { error } as one line to print.
 */
export function fromTemplateFile(file, { title = 'Untitled', date = today(), set = new Map(), keepPlaceholders = false } = {}) {
  const name = shown(file);
  let text;
  try {
    text = readUtf8(file).replace(/^\uFEFF/, '');
  } catch (error) {
    return { error: `${name}: cannot read template: ${readWords(error)}` };
  }
  const parsed = parseDoc(name, text);
  if (parsed.failure) return { error: `${name}: ${parsed.failure.message}` };
  const words = new Map([['title', title], ['date', date]]);
  for (const [word, value] of set) words.set(word, value);
  const made = fillDoc(parsed.doc, words, keepPlaceholders);
  if (made.missing) return { missing: made.missing, name };
  if (made.errors) return { error: `${errorLine(name, made.errors[0])}\n${name}: the filled template does not pass validate; nothing written` };
  return { doc: made.doc };
}
