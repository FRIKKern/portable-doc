// SPDX-License-Identifier: Apache-2.0
// A team's own template for `portable-doc new --template FILE`: a doc whose strings may hold
// {{title}}, {{date}} and any other {{name}} --set gives. Each is filled in every string value
// (keys are left alone), and the filled doc must pass validate.

import { validate } from '@portable-doc/validate';
import { errorLine, parseDoc, readUtf8, readWords } from './shared.js';
import { shown } from './words.js';
import { fillTemplate } from './templates.js';

/** Today as YYYY-MM-DD, in local time. */
export const today = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/**
 * The template in `file` with {{title}}, {{date}} and each name in `set` filled (`set` winning):
 * { doc, missing } (the names left unfilled), or { error } as one line to print.
 */
export function fromTemplateFile(file, { title = 'Untitled', date = today(), set = {} } = {}) {
  const name = shown(file);
  let text;
  try {
    text = readUtf8(file).replace(/^﻿/, '');
  } catch (error) {
    return { error: `${name}: cannot read template: ${readWords(error)}` };
  }
  const parsed = parseDoc(name, text);
  if (parsed.failure) return { error: `${name}: ${parsed.failure.message}` };
  const { doc, missing } = fillTemplate(parsed.doc, { title, date, ...set });
  const result = validate(doc);
  if (!result.ok) return { error: `${errorLine(name, result.errors[0])}\n${name}: the filled template does not pass validate; nothing written` };
  return { doc, missing };
}
