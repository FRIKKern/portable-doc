// SPDX-License-Identifier: Apache-2.0
// tasks --ics: open checklist items as an iCalendar file (RFC 5545), one VTODO each, the same bytes on every run.

import crypto from 'node:crypto';

/** TEXT as RFC 5545 writes it: backslash, semicolon, comma and newline escaped, other control characters dropped. */
export const icsText = (s) =>
  String(s)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[\u0000-\u0008\u000A-\u001F\u007F]/g, '');

/** A content line folded at 75 octets: each further line starts with one space, never splitting a character. */
export function icsFold(line) {
  const parts = [];
  let part = '';
  let size = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (size + n > 75) {
      parts.push(part);
      part = ' ';
      size = 1;
    }
    part += ch;
    size += n;
  }
  parts.push(part);
  return parts.join('\r\n');
}

/** A UID that stays the same across runs: from the doc's path and the item's block id, else its block path. */
export const icsUid = (file, key) => `${crypto.createHash('sha256').update(`${file.split('\\').join('/')}\n${key}`).digest('hex').slice(0, 32)}@portable-doc`;

const compact = (day) => day.replace(/-/g, '');

/**
 * The calendar of `items` ([{ uid, text, due?, title, under, url?, tags, owner? }]), stamped `stamp` (YYYY-MM-DD,
 * the day the newest doc last changed): CRLF lines, each folded at 75 octets.
 */
export function icsCalendar(items, stamp) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//portable-doc//tasks//EN', 'CALSCALE:GREGORIAN'];
  for (const r of items) {
    lines.push('BEGIN:VTODO', `UID:${r.uid}`, `DTSTAMP:${compact(stamp)}T000000Z`, `SUMMARY:${icsText(r.text)}`);
    if (r.due !== undefined) lines.push(`DUE;VALUE=DATE:${compact(r.due)}`);
    lines.push(`DESCRIPTION:${icsText(r.under === null ? r.title : `${r.title}, under ${r.under}`)}`);
    if (r.url !== undefined) lines.push(`URL:${r.url}`);
    if (r.tags.length) lines.push(`CATEGORIES:${r.tags.map(icsText).join(',')}`);
    if (r.owner !== undefined) lines.push(`X-OWNER:${icsText(r.owner)}`);
    lines.push('STATUS:NEEDS-ACTION', 'END:VTODO');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(icsFold).join('\r\n')}\r\n`;
}
