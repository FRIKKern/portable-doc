// SPDX-License-Identifier: Apache-2.0
// Overdue checklist items in `portable-doc lsp`: an unchecked item whose due: date is before today gets a
// Warning, code overdue, at its line ("Due 2026-12-01, 2 days ago"), and one due today an Information.
// Items and due dates are read by the tasks command's own walk and parser, so the editor and tasks --overdue
// agree. The quick fix Check this item is lsp-checklist.js's. "lsp": { "overdue": "off" } in portable-doc.json
// turns it off. Today is the server's date in UTC; a doc over MAX_DOC_BYTES is not looked at.

import path from 'node:path';
import { readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { isOverdue, tasks } from './commands/tasks.js';
import { checklistActions } from './lsp-checklist.js';

export const OVERDUE = 'overdue';
const WARNING = 2;
const INFORMATION = 3;
const DAY_MS = 86400000;

// Whether the portable-doc.json above `file` turns overdue off (a bad one does not).
const turnedOff = (file) => {
  try {
    return (file ? readConfig(path.dirname(file)) : null)?.lsp?.overdue === 'off';
  } catch {
    return false;
  }
};

const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const ago = (days) => `${days} day${days === 1 ? '' : 's'} ago`;

/**
 * The overdue problems ({ check, rule, path, severity, message }) of `doc`, parsed from `text`, at `file`, on
 * `today` (YYYY-MM-DD): a Warning for each unchecked item due before today, an Information for each due today.
 */
export function overdueProblems(doc, text, file, today) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES || turnedOff(file)) return [];
  const out = [];
  for (const r of tasks(Array.isArray(doc) ? doc : doc.blocks, today)) {
    if (r.checked || r.due === undefined) continue;
    const at = { check: OVERDUE, rule: OVERDUE, path: `${r.path}/items/${r.index}` };
    if (isOverdue(r, today)) out.push({ ...at, severity: WARNING, message: `Due ${r.due}, ${ago(daysBetween(r.due, today))}` });
    else if (r.due === today) out.push({ ...at, severity: INFORMATION, message: `Due today, ${r.due}` });
  }
  return out;
}

/** The quick fix Check this item for each overdue diagnostic a codeAction request (`params`) carries. */
export function overdueFixes(text, params) {
  const only = params.context?.only;
  if (only && !only.some((k) => k === 'quickfix' || 'quickfix'.startsWith(`${k}.`))) return [];
  return (params.context?.diagnostics ?? [])
    .filter((d) => d?.code === OVERDUE && d.range?.start)
    .flatMap((d) =>
      checklistActions(text, { textDocument: params.textDocument, range: { start: d.range.start, end: d.range.start } })
        .filter((a) => a.title === 'Check this item')
        .map((a) => ({ ...a, kind: 'quickfix', diagnostics: [d], isPreferred: true })),
    );
}

/** The next UTC midnight after `now` (ms), for the server to check open docs again as the day turns. */
export const msToMidnight = (now = Date.now()) => DAY_MS - (now % DAY_MS);
