// SPDX-License-Identifier: Apache-2.0
// Size budget warnings for `portable-doc lsp`: a doc or top-level section over the word or
// reading-time limits in portable-doc.json's budget gets a Warning with code budget, at the doc's
// first line or the section's heading, counted by overBudget as check counts it. Each folder's
// config is read once and kept until the editor says a portable-doc.json changed.

import path from 'node:path';
import { limitsFor, overBudget } from './budget.js';
import { pointerOffsets } from './check-sarif.js';
import { readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { isRenderable } from './shared.js';
import { lineStarts, parseText, rangeAt } from './lsp-text.js';

const WARNING = 2;

/** The budget for docs in a folder, read once per folder: { budget, dir }, or null when none is set or the config is bad. */
export function budgets() {
  const seen = new Map();
  const forFile = (file) => {
    const folder = path.dirname(file);
    if (!seen.has(folder)) {
      let config = null;
      try {
        config = readConfig(folder);
      } catch {
        config = null;
      }
      seen.set(folder, config?.budget ? { budget: config.budget, dir: config.dir } : null);
    }
    return seen.get(folder);
  };
  return { forFile, forget: () => seen.clear() };
}

/** Whether a workspace/didChangeWatchedFiles change names a portable-doc.json. */
export const configChanged = (params) => (params?.changes ?? []).some((c) => typeof c?.uri === 'string' && /(?:^|\/)portable-doc\.json$/i.test(new URL(c.uri).pathname));

/** The budget warnings of a doc's text at `file` under `config` ({ budget, dir } or null): none without a budget, for bad JSON or a doc over 32 MiB. */
export function budgetDiagnostics(text, file, config) {
  if (!config || !file || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return [];
  const { body, shift, doc } = parsed;
  const problems = overBudget(doc, limitsFor(config.budget, config.dir, file));
  if (!problems.length) return [];
  const starts = lineStarts(text);
  const at = pointerOffsets(body);
  // A section's path is /blocks/N; a doc that is a bare blocks array has it at /N.
  const place = (pointer) => {
    const p = Array.isArray(doc) && pointer.startsWith('/blocks') ? pointer.slice('/blocks'.length) : pointer;
    return rangeAt(text, starts, (pointer === '' ? 0 : (at.get(p) ?? 0)) + shift);
  };
  return problems.map((p) => ({ range: place(p.path), severity: WARNING, source: 'portable-doc', code: 'budget', message: p.message }));
}
