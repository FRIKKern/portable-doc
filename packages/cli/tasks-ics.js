// SPDX-License-Identifier: Apache-2.0
// `portable-doc tasks --ics`: the open checklist items as an iCalendar file (RFC 5545), one VTODO each,
// so a team's action items show up in a calendar. Deterministic: no clock, DTSTAMP from the docs' own times.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eachBlock } from './block-walk.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `s` as an RFC 5545 TEXT value: backslash, semicolon and comma escaped, line breaks as \n, other control characters dropped. */
export const icsText = (s) =>
  String(s)
    .replace(/\r\n|\r|\n/g, '\n')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');

/** One content line folded at 75 octets, each further line starting with a space; a character is never split. */
export function fold(line) {
  const lines = [];
  let cur = '';
  let size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > 75) {
      lines.push(cur);
      cur = ' ';
      size = 1;
    }
    cur += ch;
    size += n;
  }
  lines.push(cur);
  return lines.join('\r\n');
}

/** A time as an RFC 5545 UTC DATE-TIME, such as 20261204T101500Z. */
const stamp = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z').replace(/[-:]/g, '');

/** When the doc at `file` last changed, in ms: its last commit's time, else its file's modified time, else null. */
export function changedAt(file) {
  const at = path.resolve(file);
  // git runs with no shell, the file's name as an argument after --.
  const log = spawnSync('git', ['-C', path.dirname(at), 'log', '-1', '--format=%cI', '--', path.basename(at)], { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' });
  const when = log.status === 0 ? Date.parse(log.stdout.trim()) : NaN;
  if (!Number.isNaN(when)) return when;
  try {
    return fs.statSync(at).mtimeMs;
  } catch {
    return null;
  }
}

/** Each checklist in `blocks` by its block path, so a task row can find its item again. */
export function checklists(blocks) {
  const lists = new Map();
  eachBlock(blocks, (b, at) => {
    if (b.task === true && Array.isArray(b.items)) lists.set(at, b);
  });
  return lists;
}

/** The item's block id, else its block path: what its UID is made from with the doc's path. */
export function itemKey(lists, r) {
  const item = lists.get(r.path)?.items[r.index];
  return isMap(item) && typeof item.id === 'string' && item.id !== '' ? item.id : `${r.path}/items/${r.index}`;
}

/** A UID that stays the same across runs: a hash of the doc's path (/-separated) and the item's key. */
export const uidOf = (docPath, key) => `${crypto.createHash('sha256').update(`${docPath}\n${key}`).digest('hex').slice(0, 32)}@portable-doc`;

/**
 * The calendar of `todos` ([{ uid, text, due?, title, under, url?, tags, owner? }]), stamped at `at` (ms):
 * the iCalendar text, CRLF line ends, each line folded.
 */
export function calendar(todos, at) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//portable-doc//tasks//EN', 'CALSCALE:GREGORIAN'];
  for (const t of todos) {
    lines.push('BEGIN:VTODO', `UID:${t.uid}`, `DTSTAMP:${stamp(at)}`, `SUMMARY:${icsText(t.text)}`);
    if (t.due !== undefined) lines.push(`DUE;VALUE=DATE:${t.due.replace(/-/g, '')}`);
    lines.push(`DESCRIPTION:${icsText(t.under === null ? t.title : `${t.title}\nunder ${t.under}`)}`);
    if (t.url !== undefined) lines.push(`URL:${t.url}`);
    if (t.tags.length) lines.push(`CATEGORIES:${t.tags.map(icsText).join(',')}`);
    if (t.owner !== undefined) lines.push(`X-OWNER:${icsText(t.owner)}`);
    lines.push('STATUS:NEEDS-ACTION', 'END:VTODO');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
