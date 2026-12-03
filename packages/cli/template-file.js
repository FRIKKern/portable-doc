// SPDX-License-Identifier: Apache-2.0
// A team's own template for `portable-doc new --template FILE`: a doc whose strings may hold
// {{title}}, {{date}} and any other {{name}}, filled from --set name=value. Each is filled in every
// string value (keys are left alone), values go in as text, and the filled doc must pass validate.

import { validate } from '@portable-doc/validate';
import { errorLine, parseDoc, readUtf8, readWords } from './shared.js';
import { shown } from './words.js';

/** Today as YYYY-MM-DD, in local time. */
export const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/** A placeholder's form: {{name}}, the name a letter or _ then letters, digits, _ or -. */
const PLACEHOLDER = /\{\{([A-Za-z_][\w-]*)\}\}/g;
/** A name --set may fill. */
export const NAME = /^[A-Za-z_][\w-]*$/;

/** Every {{name}} in `value`'s strings (not its keys), each once, in the order first met. */
export function placeholders(value, names = new Set()) {
  if (typeof value === 'string') for (const [, name] of value.matchAll(PLACEHOLDER)) names.add(name);
  else if (Array.isArray(value)) for (const item of value) placeholders(item, names);
  else if (typeof value === 'object' && value !== null) for (const item of Object.values(value)) placeholders(item, names);
  return names;
}

// One pass, so a value holding {{name}} is not filled again; a name with no word is kept as written.
const filled = (value, words) => {
  if (typeof value === 'string') return value.replace(PLACEHOLDER, (whole, word) => (Object.hasOwn(words, word) ? words[word] : whole));
  if (Array.isArray(value)) return value.map((item) => filled(item, words));
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, filled(item, words)]));
};

/**
 * The template in `file` with {{title}}, {{date}} and each `set` name filled: { doc }, { error } as one
 * line to print, or { missing } naming each {{name}} left unfilled (none with `keep`, which keeps them).
 */
export function fromTemplateFile(file, { title = 'Untitled', date = today(), set = {}, keep = false } = {}) {
  const name = shown(file);
  let text;
  try {
    text = readUtf8(file).replace(/^﻿/, '');
  } catch (error) {
    return { error: `${name}: cannot read template: ${readWords(error)}` };
  }
  const parsed = parseDoc(name, text);
  if (parsed.failure) return { error: `${name}: ${parsed.failure.message}` };
  const words = { date, ...set, title };
  const missing = [...placeholders(parsed.doc)].filter((word) => !Object.hasOwn(words, word));
  if (missing.length && !keep) return { missing };
  const doc = filled(parsed.doc, words);
  const result = validate(doc);
  if (!result.ok) return { error: `${errorLine(name, result.errors[0])}\n${name}: the filled template does not pass validate; nothing written` };
  return { doc };
}
