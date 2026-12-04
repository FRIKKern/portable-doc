// SPDX-License-Identifier: Apache-2.0
// Due dates and owners on checklist items in `portable-doc lsp`: hover on an item's due: value shows its weekday, the
// days left or overdue counted from today, and whether the item is checked; completion after due: offers today,
// tomorrow, next Monday and the ends of this week and month as YYYY-MM-DD; completion after @ offers the owners the
// folder's checklists already name, most used first; and a due: value tasks cannot read is a bad-due Warning.
// Items, owners and dates are read by the tasks command's own parser. The folder is read once per change
// (forget()), at most MAX_TAG_DOCS docs, each at most MAX_DOC_BYTES; an open doc's text is read in place of its file.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pointerOffsets } from './check-sarif.js';
import { jsonFiles } from './check.js';
import { readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { isDay, ownerAndDue, tasks } from './commands/tasks.js';
import { scan } from './lsp-complete.js';
import { MAX_TAG_DOCS } from './lsp-rename-tag.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { isRenderable } from './shared.js';

export const BAD_DUE = 'bad-due';
const WARNING = 2;
const VALUE = 12;
const DAY_MS = 86400000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const ms = (day) => Date.parse(`${day}T00:00:00Z`);
const plus = (day, n) => new Date(ms(day) + n * DAY_MS).toISOString().slice(0, 10);
const weekday = (day) => WEEKDAYS[new Date(ms(day)).getUTCDay()];
const days = (n) => `${n} day${n === 1 ? '' : 's'}`;
const fileOf = (uri) => {
  try {
    return typeof uri === 'string' && uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return null;
  }
};
const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};
const rowsOf = (doc, today) => (isRenderable(doc) ? tasks(Array.isArray(doc) ? doc : doc.blocks, today) : []);

/** Each checklist item of `text` with its place: { row, start, end }; [] for a doc it does not look at. */
function itemsOf(text, today) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed) return [];
  const { body, shift, doc } = parsed;
  const offsets = pointerOffsets(body);
  return rowsOf(doc, today).flatMap((row) => {
    const start = offsets.get(docPointer(doc, `${row.path}/items/${row.index}`));
    return start === undefined ? [] : [{ row, start: start + shift, end: valueEnd(body, start) + shift }];
  });
}

/** The first due: value in an item's words that tasks cannot read, or undefined. */
function badDue(words) {
  for (const m of words.matchAll(/(?:^|\s)due:(\S*)/gi)) if (!/^(?:today|tomorrow)$/i.test(m[1]) && !isDay(m[1])) return m[1];
  return undefined;
}

/** A bad-due Warning ({ check, rule, path, severity, message }) for each checklist item of `doc` whose due: is not a date. */
export function dueProblems(doc, text) {
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  return rowsOf(doc).flatMap((r) => {
    const bad = badDue(r.text);
    if (bad === undefined) return [];
    const what = bad === '' ? 'due: names no date' : `due:${bad} is not a date`;
    return [{ check: BAD_DUE, rule: BAD_DUE, path: `${r.path}/items/${r.index}`, severity: WARNING, message: `${what}; write due:YYYY-MM-DD, due:today or due:tomorrow` }];
  });
}

/** The hover text for an item due on `due`, read on `today`. */
export function dueText(due, today, checked) {
  const n = Math.round((ms(due) - ms(today)) / DAY_MS);
  const when = n === 0 ? 'due today' : n > 0 ? `${days(n)} left` : checked ? `${days(-n)} ago` : `${days(-n)} overdue`;
  return `**due ${due}**: ${weekday(due)}, ${when} · ${checked ? 'checked' : 'open'}`;
}

/** The dates completion offers after due: on `today`, each { label, day }, no day twice. */
export function dueChoices(today) {
  const dow = new Date(ms(today)).getUTCDay();
  const [y, m] = today.split('-').map(Number);
  const monthEnd = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const all = [['today', today], ['tomorrow', plus(today, 1)], ['next Monday', plus(today, ((8 - dow) % 7) || 7)], ['end of this week', plus(today, (7 - dow) % 7)], ['end of this month', monthEnd]];
  const seen = new Set();
  return all.filter(([, day]) => !seen.has(day) && seen.add(day)).map(([label, day]) => ({ label, day }));
}

/** Due dates and owners over the workspace folders: hover, complete and forget. */
export function dueIndex(roots = () => [], openText = () => undefined) {
  const read = new Map();
  const count = (owners, rows) => {
    for (const r of rows) if (r.owner !== undefined) owners.set(r.owner, (owners.get(r.owner) ?? 0) + 1);
    return owners;
  };
  const ownersUnder = (root) => {
    let files = [];
    try {
      files = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f)).slice(0, MAX_TAG_DOCS);
    } catch {
      files = [];
    }
    const owners = new Map();
    for (const f of files) {
      let text = openText(pathToFileURL(f).href);
      try {
        if (text === undefined && fs.statSync(f).size <= MAX_DOC_BYTES) text = fs.readFileSync(f, 'utf8');
      } catch {
        text = undefined;
      }
      if (text === undefined || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) continue;
      count(owners, rowsOf(parseText(text)?.doc));
    }
    return owners;
  };
  // The owners of the folder holding the doc at `uri`; a doc outside every folder counts alone.
  const ownersFor = (text, uri) => {
    const file = fileOf(uri);
    const root = file === null ? undefined : roots().find((r) => under(r, file));
    if (root === undefined) return count(new Map(), itemsOf(text).map((i) => i.row));
    if (!read.has(root)) read.set(root, ownersUnder(root));
    return read.get(root);
  };
  const itemAt = (text, offset, today) => itemsOf(text, today).find((i) => i.start <= offset && offset < i.end);

  return {
    forget() {
      read.clear();
    },
    /** On a checklist item's due: value: its weekday, days left or overdue on `today`, and checked or open; else null. */
    hover(text, position, today) {
      const starts = lineStarts(text);
      const offset = offsetAt(text, starts, position);
      const lineStart = starts[position.line] ?? text.length;
      const line = text.slice(lineStart, starts[position.line + 1] ?? text.length);
      for (const m of line.matchAll(/(?<=^|[\s"])due:([^\s"\\]*)/gi)) {
        const from = lineStart + m.index;
        if (offset < from || offset > from + m[0].length) continue;
        const due = ownerAndDue(m[0], today).due;
        const item = due === undefined ? undefined : itemAt(text, offset, today);
        if (!item) return null;
        return { contents: { kind: 'markdown', value: dueText(due, today, item.row.checked) }, range: { start: positionAt(starts, from), end: positionAt(starts, from + m[0].length) } };
      }
      return null;
    },
    /** In a checklist item's words: dates after due:, the folder's owners after @; else null. */
    complete(text, position, uri, today) {
      const starts = lineStarts(text);
      const offset = offsetAt(text, starts, position);
      const { string } = scan(text, offset);
      if (string === null) return null;
      const typed = text.slice(string + 1, offset);
      const due = /(?:^|\s)due:([\d-]*)$/i.exec(typed);
      const owner = due ? null : /(?:^|\s)@([A-Za-z0-9_-]*)$/.exec(typed);
      if ((!due && !owner) || !itemAt(text, offset, today)) return null;
      if (due) {
        const range = { start: positionAt(starts, offset - due[1].length), end: positionAt(starts, offset) };
        const items = dueChoices(today).map((c, i) => ({ label: c.day, kind: VALUE, detail: `${c.label}, ${weekday(c.day)}`, sortText: `${i}`.padStart(2, '0'), filterText: c.day, textEdit: { range, newText: c.day } }));
        return { isIncomplete: false, items };
      }
      const prefix = owner[1].toLowerCase();
      const range = { start: positionAt(starts, offset - owner[1].length - 1), end: positionAt(starts, offset) };
      const items = [...ownersFor(text, uri)]
        .filter(([name]) => name.toLowerCase().startsWith(prefix) && name !== owner[1])
        .sort(([a, x], [b, y]) => y - x || a.toLowerCase().localeCompare(b.toLowerCase()))
        .map(([name, n], i) => ({ label: `@${name}`, kind: VALUE, detail: `${n} item${n === 1 ? '' : 's'}`, sortText: `${i}`.padStart(4, '0'), filterText: `@${name}`, textEdit: { range, newText: `@${name}` } }));
      return { isIncomplete: false, items };
    },
  };
}
