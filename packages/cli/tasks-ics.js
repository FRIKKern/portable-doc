// SPDX-License-Identifier: Apache-2.0
// tasks --ics: the open checklist items as an iCalendar file (RFC 5545), one VTODO each, the same
// bytes on every run for the same docs: DTSTAMP is the newest doc's last change, never the clock.

import crypto from 'node:crypto';
import path from 'node:path';
import { pageUrl } from './index-file.js';
import { lastmodOf } from './sitemap.js';

const CRLF = '\r\n';
/** The longest content line, in octets, before it folds (RFC 5545 3.1). */
export const LINE_OCTETS = 75;

/** `s` as an RFC 5545 TEXT value: backslash, semicolon, comma and newline escaped, other control characters dropped. */
export const icsEscape = (s) =>
  s
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .replace(/[\\;,]/g, (c) => `\\${c}`)
    .replace(/\n/g, '\\n');

/** One content line folded at 75 octets, never inside a UTF-8 character: each further part on its own line led by a space. */
export function fold(line) {
  const parts = [];
  let part = '';
  let octets = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch);
    // The leading space of a continuation line counts toward its 75.
    if (octets + size > LINE_OCTETS) {
      parts.push(part);
      part = ' ';
      octets = 1;
    }
    part += ch;
    octets += size;
  }
  parts.push(part);
  return parts.join(CRLF);
}

/** A day as an iCalendar DATE: 2026-12-10 is 20261210. */
const icsDay = (day) => day.replace(/-/g, '');

/** The UID of an item: stable for the same doc path and item, from its own id when it has one, else its block path. */
export function uidOf(docPath, key) {
  return `${crypto.createHash('sha256').update(`${docPath}\n${key}`).digest('hex').slice(0, 32)}@portable-doc`;
}

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const unescape = (part) => part.replace(/~1/g, '/').replace(/~0/g, '~');

/** The item at `row.path`/items/`row.index` in `doc`, or undefined when the path does not lead to one. */
function itemAt(doc, row) {
  let at = Array.isArray(doc) ? { blocks: doc } : doc;
  for (const part of row.path.split('/').slice(1).map(unescape)) at = isMap(at) || Array.isArray(at) ? at[part] : undefined;
  return isMap(at) && Array.isArray(at.items) ? at.items[row.index] : undefined;
}

/** The key an item's UID is made from: its id, else its block path. */
export function itemKey(doc, row) {
  const item = itemAt(doc, row);
  return isMap(item) && typeof item.id === 'string' && item.id ? `#${item.id}` : `${row.path}/items/${row.index}`;
}

/**
 * The DTSTAMP of the calendar: the newest last change of `docs` ([{ file, dir }]), each its last git commit's day
 * (from `datesOf(dir)`) or else its modified time's, as an iCalendar UTC DATE-TIME; null when none is known.
 */
export function stampOf(docs, datesOf) {
  let newest = null;
  for (const { file, dir } of docs) {
    const day = lastmodOf(file, dir, datesOf(dir));
    if (day !== null && (newest === null || day > newest)) newest = day;
  }
  return newest === null ? null : `${icsDay(newest)}T000000Z`;
}

/**
 * The calendar text of `entries` ([{ row, uid, title, tags, rel }], row a tasks row): one VTODO each, in order.
 * `root` (a URL ending in /) gives each its page's address; null leaves URL out. Lines end in CRLF.
 */
export function icsText(entries, { stamp, root = null }) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//portable-doc//tasks//EN', 'CALSCALE:GREGORIAN'];
  for (const { row, uid, title, tags, rel } of entries) {
    lines.push('BEGIN:VTODO', `UID:${uid}`);
    if (stamp !== null) lines.push(`DTSTAMP:${stamp}`);
    lines.push(`SUMMARY:${icsEscape(row.text)}`);
    if (row.due !== undefined) lines.push(`DUE;VALUE=DATE:${icsDay(row.due)}`);
    lines.push(`DESCRIPTION:${icsEscape(row.under === null ? title : `${title}, under ${row.under}`)}`);
    if (root !== null) lines.push(`URL:${pageUrl(rel, root, '.html')}`);
    if (tags.length) lines.push(`CATEGORIES:${tags.map(icsEscape).join(',')}`);
    if (row.owner !== undefined) lines.push(`X-OWNER:${icsEscape(row.owner)}`);
    lines.push('STATUS:NEEDS-ACTION', 'END:VTODO');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join(CRLF) + CRLF;
}

/** A doc's path for its UIDs: relative to the working folder, / separated, so docs and ./docs agree. */
export const docPathOf = (file) => path.relative(process.cwd(), path.resolve(file)).split(path.sep).join('/');
