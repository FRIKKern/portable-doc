// SPDX-License-Identifier: Apache-2.0
// fromSecurityTxt: a security.txt (RFC 9116) as a vulnerability disclosure doc. Text only: no link is
// fetched, no file is read and an OpenPGP signature is noted, never verified. Field: value lines in order
// (names in any case), # comments and blank lines passed over; an OpenPGP cleartext signature's armour is
// stripped and its dash-escaped lines read. Written, under "Security contact" (and the Canonical host):
//   # Contacts     each Contact as a link (mailto:, tel:, https: through safeUrl), else as text
//   # Facts        Expires as written and "expired" or "valid until" against `now`, Preferred-Languages,
//                  Canonical, signed yes or no
//   # Encryption, Policy, Acknowledgments, Hiring, CSAF   link lists
//   # Other fields unknown fields as a table, one notice per name
// Notices when Contact or Expires is missing, Expires is over a year ahead or not a date, a line is no
// field, or the signature armour is not closed. Every line and every cell is drawn from the import's work
// meter (import-work.js); where it runs out the rest is left out, said in a last paragraph and the notice.

import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

export const MISSING = 'securitytxt_missing';
export const EXPIRES = 'securitytxt_expires';
export const UNKNOWN = 'securitytxt_unknown_field';
export const SYNTAX = 'securitytxt_syntax';
export const ARMOUR = 'securitytxt_signature';
const CUT = "The rest of this file was not read: the import's work budget ran out.";
const YEAR_MS = 366 * 24 * 3600 * 1000;
const DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;
const FIELD = /^([A-Za-z0-9][A-Za-z0-9-]*)[^\S\n]*:[^\S\n]*(.*)$/;
const LISTS = [['encryption', 'Encryption'], ['policy', 'Policy'], ['acknowledgments', 'Acknowledgments'], ['hiring', 'Hiring'], ['csaf', 'CSAF']];
const KNOWN = new Set(['contact', 'expires', 'preferred-languages', 'canonical', ...LISTS.map(([key]) => key)]);

const t = (value) => (value ? [{ type: 'text', value }] : []);
/** A value as a link when safeUrl keeps it, else as text. */
const linkOf = (value) => {
  const href = safeUrl(value);
  return href ? [{ type: 'link', href, children: t(value) }] : t(value);
};
/** A http(s) URL's host: the authority runs to the first / ? or #, and any user:password ends at its last @. */
const hostOf = (url) => {
  const authority = /^https?:\/\/([^/?#]*)/i.exec(url)?.[1] ?? '';
  return /^[^:]*/.exec(authority.slice(authority.lastIndexOf('@') + 1))[0];
};

/** True when `text`'s first 4 kB hold an RFC 9116 field line (Contact: or Expires:) or a PGP signed message. */
export const looksLikeSecurityTxt = (text) => /^(?:-----BEGIN PGP SIGNED MESSAGE-----|(?:- )?(?:contact|expires)[^\S\n]*:)/im.test((typeof text === 'string' ? text : '').slice(0, 4096));

/**
 * A security.txt's text as { doc, notices }, by the rules above. `limits` are the import's limits or its
 * meter; `now` the import's clock (ms), for Expires. Never throws, reads no file and fetches nothing.
 */
export function fromSecurityTxt(text, limits, options) {
  return maskedDoc(read, text, limits, options, { linesFirst: true });
}

function read(text, limits, { now = Date.now() } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^﻿/, '');
  const fields = new Map(); // lower name -> [{ value, line }]
  const unknown = new Map(); // lower name -> { name, line }
  const others = [];
  let syntax = 0;
  let firstSyntax = 0;
  let signed = false;
  let state = 'top'; // top | header (Hash: lines) | body | signature | done
  let armourLine = 0;
  let lineNo = 0;
  let cutAt = 0;
  let at = 0;
  while (at < src.length) {
    let end = src.indexOf('\n', at);
    if (end < 0) end = src.length;
    lineNo++;
    if (!meter.spend(1 + end - at)) {
      cutAt = lineNo;
      break;
    }
    let line = src.slice(at, end).replace(/\r$/, '');
    at = end + 1;
    if (state === 'signature') {
      if (line.trim() === '-----END PGP SIGNATURE-----') state = 'done';
      continue;
    }
    if (state === 'header') {
      if (!line.trim()) state = 'body';
      continue;
    }
    if (line.trim() === '-----BEGIN PGP SIGNED MESSAGE-----' && state === 'top') {
      signed = true;
      armourLine = lineNo;
      state = 'header';
      continue;
    }
    if (state === 'body') {
      if (line.trim() === '-----BEGIN PGP SIGNATURE-----') {
        state = 'signature';
        armourLine = lineNo;
        continue;
      }
      if (line.startsWith('- ')) line = line.slice(2);
    }
    const body = line.trim();
    if (!body || body.startsWith('#')) continue;
    const m = FIELD.exec(body);
    if (!m) {
      syntax++;
      firstSyntax ||= lineNo;
      continue;
    }
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (KNOWN.has(key)) {
      if (!fields.has(key)) fields.set(key, []);
      fields.get(key).push({ value, line: lineNo });
    } else {
      if (!unknown.has(key)) unknown.set(key, { name: m[1], line: lineNo });
      others.push([m[1], value]);
    }
  }

  const all = (key) => (fields.get(key) ?? []).map((f) => f.value).filter(Boolean);
  const blocks = [];
  const notices = [];
  const readOver = meter.over;
  const spend = (n) => readOver || meter.spend(n);
  let cutOut = false;
  const list = (title, values) => {
    if (cutOut || !values.length) return;
    if (!spend(CELL_WORK)) return void (cutOut = true);
    const items = [];
    for (const v of values) {
      if (!spend(CELL_WORK + v.length)) {
        cutOut = true;
        break;
      }
      items.push({ content: linkOf(v) });
    }
    blocks.push({ type: 'heading', level: 1, content: t(title) });
    if (items.length) blocks.push({ type: 'list', ordered: false, items });
  };

  const canonical = all('canonical');
  const host = canonical.map(hostOf).find(Boolean);
  const title = host ? `Security contact for ${host}` : 'Security contact';
  list('Contacts', all('contact'));

  const facts = [];
  const expires = all('expires')[0];
  if (expires) {
    const when = DATE.test(expires) ? Date.parse(expires) : NaN;
    facts.push(['Expires', expires]);
    if (Number.isNaN(when)) {
      facts.push(['Status', 'not an RFC 3339 date']);
      notices.push({ code: EXPIRES, path: '', line: fields.get('expires')[0].line, fix: 'write Expires as an RFC 3339 date and time, such as 2027-01-31T23:59:59Z' });
    } else {
      facts.push(['Status', when <= now ? 'expired' : `valid until ${new Date(when).toISOString().slice(0, 10)}`]);
      if (when - now > YEAR_MS) notices.push({ code: EXPIRES, path: '', line: fields.get('expires')[0].line, fix: 'Expires is over a year ahead; RFC 9116 asks for less than a year' });
    }
  }
  const languages = all('preferred-languages').join(', ');
  if (languages) facts.push(['Preferred languages', languages]);
  if (canonical.length) facts.push(['Canonical', canonical.join(', ')]);
  facts.push(['Signed', signed ? 'yes (not verified)' : 'no']);
  if (!cutOut && spend(facts.length * 2 * CELL_WORK + facts.reduce((n, [, v]) => n + v.length, 0))) {
    blocks.push({ type: 'heading', level: 1, content: t('Facts') });
    blocks.push({ type: 'table', head: [t('Fact'), t('Value')], rows: facts.map(([k, v]) => [t(k), t(v)]) });
  } else cutOut = true;
  for (const [key, heading] of LISTS) list(heading, all(key));

  if (others.length && !cutOut && spend(CELL_WORK)) {
    const rows = [];
    for (const [name, value] of others) {
      if (!spend(2 * CELL_WORK + value.length)) {
        cutOut = true;
        break;
      }
      rows.push([t(name), t(value)]);
    }
    blocks.push({ type: 'heading', level: 1, content: t('Other fields') });
    blocks.push({ type: 'table', head: [t('Field'), t('Value')], rows });
  }

  if (!fields.has('contact') && !cutAt) notices.push({ code: MISSING, path: '', line: 1, fix: 'add a Contact: line (RFC 9116 requires at least one)' });
  if (!fields.has('expires') && !cutAt) notices.push({ code: MISSING, path: '', line: 1, fix: 'add an Expires: line (RFC 9116 requires exactly one)' });
  for (const { name, line } of unknown.values()) {
    if (!meter.spend(CELL_WORK)) break;
    notices.push({ code: UNKNOWN, path: '', line, fix: `${name} is no RFC 9116 field; it is kept under Other fields` });
  }
  if (syntax) notices.push({ code: SYNTAX, path: '', line: firstSyntax, fix: `${syntax} ${syntax === 1 ? 'line that is' : 'lines that are'} no Field: value line or # comment ${syntax === 1 ? 'was' : 'were'} skipped` });
  if (!cutAt && signed && state !== 'done') notices.push({ code: ARMOUR, path: '', line: armourLine, fix: 'the OpenPGP signature armour is not closed; the signature is noted, never verified' });
  if (cutAt || meter.over || cutOut) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, cutAt || lineNo || 1, 1));
  }
  return { doc: importMeta({ title, blocks }), notices };
}
