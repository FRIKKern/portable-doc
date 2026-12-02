// SPDX-License-Identifier: Apache-2.0
// `portable-doc watch --fix`: a saved doc tidied as check --fix (upgrade --write, lint --fix),
// toc --write (when it has a toc block) and format --write would leave it, in one pass.

import crypto from 'node:crypto';
import { validate } from '@portable-doc/validate';
import { upgraded } from './commands/upgrade.js';
import { findToc, writeToc } from './commands/toc.js';
import { lossyAt } from './json.js';
import { fixDoc } from './lint-fix.js';
import { isRenderable, jsonText, parseDoc } from './shared.js';

/** The hash watch keeps of each text it wrote, so the change event of its own write is let go. */
export const hashOf = (text) => crypto.createHash('sha256').update(text).digest('hex');

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/**
 * `text` (doc `name`) tidied: { text, line } with the new text and the line naming what was fixed
 * (`name: fixed 3 (upgrade 0, lint 1, toc 1, format 1)`), or null when it is tidy already or is
 * not a doc that can be rewritten (bad JSON, not a doc, a repeated key or inexact number), which
 * the checks then report. `lint` false (--skip lint) leaves lint unfixed; `ignore`, `terms` and
 * `headingCase` work as for check --fix. The toc is written only when the doc then validates.
 */
export function tidied(name, text, { lint = true, ignore = new Set(), terms, headingCase } = {}) {
  const body = text.replace(/^﻿/, '');
  const parsed = parseDoc(name, body);
  if (parsed.failure || !isRenderable(parsed.doc) || lossyAt(body)) return null;
  const format = text === jsonText(parsed.doc) ? 0 : 1;
  let { doc, changed } = upgraded(parsed.doc);
  const fixed = lint ? fixDoc(blocksOf(doc), ignore, terms, headingCase).fixes.length : 0;
  let toc = 0;
  if (findToc(blocksOf(doc))) {
    const withToc = structuredClone(doc);
    if (writeToc(blocksOf(withToc)).changed && validate(withToc).ok) [doc, toc] = [withToc, 1];
  }
  const out = jsonText(doc);
  if (out === text) return null;
  const total = changed.length + fixed + toc + format;
  return { text: out, line: `${name}: fixed ${total} (upgrade ${changed.length}, lint ${fixed}, toc ${toc}, format ${format})\n` };
}
