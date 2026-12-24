// SPDX-License-Identifier: Apache-2.0
// fromRedirects: a Netlify or Cloudflare Pages _redirects file as a redirects doc, to review what goes where.
// Text only: no address is requested and nothing is deployed. One rule per line: a source (with * splats and
// :placeholders), query matches (id=:id) right after it, a destination path or URL, an optional status (301 when
// none; a trailing ! forces it) and conditions (Country=, Language=, Role=, Cookie=). # lines right above a rule
// are its note. Written under the file name: a line saying the first match wins, then one table in file order
// of source, destination (an external one a link through safeUrl), status in words, forced, conditions and
// note (with splat and placeholder use). A value whose name is a secret's (secret-floor.js), a cookie's
// value and the user and password in a URL are shown as (hidden). Notices: a rule shadowed by an earlier one
// with the same source and no conditions, a status Netlify does not accept, and a line with no destination.
// Every line, word and row is drawn from the import's work meter (import-work.js) before it is read or
// written; where it runs out the rest is left out, said in a last paragraph and the notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { ruleFor } from './secret-floor.js';
import { safeUrl } from './util.js';

const { secretName } = ruleFor('redirects');

/** The work of one line or one word over its length. */
export const ITEM_WORK = 8;
/** The notice for a rule an earlier one always matches first. */
export const SHADOWED = 'redirects_shadowed';
/** The notice for a status Netlify does not accept. */
export const STATUS = 'redirects_status';
/** The notice for a line with no destination. */
export const SYNTAX = 'redirects_syntax';
export const HIDDEN = '(hidden)';
const CUT = "The rest of this file was not read: the import's work budget ran out.";
const FIRST = 'Rules apply top to bottom: the first rule that matches a request wins.';
const ABSOLUTE = /^[a-z][\w+.-]*:\/\//i;
const STATUS_WORD = /^(\d{3})(!?)$/;
const STATUSES = {
  200: 'rewrite (URL stays)',
  301: 'permanent redirect',
  302: 'temporary redirect',
  303: 'see other',
  307: 'temporary redirect (method kept)',
  308: 'permanent redirect (method kept)',
  404: 'not found',
  410: 'gone',
  451: 'unavailable for legal reasons',
};
const HEAD = ['Source', 'Destination', 'Status', 'Forced', 'Conditions', 'Note'];

const t = (value) => (value ? [{ type: 'text', value }] : []);
const code = (value) => (value ? [{ type: 'code', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });

/** `name=value` with the value hidden when the name is a secret's (secret-floor.js). */
const pair = (word) => word.replace(/^([^=]*)=([^]*)$/, (all, name, value) => (value && secretName(name, value) ? `${name}=${HIDDEN}` : all));
// A ? or & and the name after it, then its = and value when the name ends at an = (not at &, # or the end).
// The = part is optional so a name with no = after it is passed over in one match: a required = left each
// ? or & of a long run with none to scan the rest of the run again, a square on a hostile address.
const QUERY_PAIR = /([?&])([^=&#]*)(=([^&#]*))?/g;
/** `url` with its user and password, and the value of each secret-named query parameter, shown as (hidden). */
const hideUrl = (url) =>
  url
    .replace(/^([a-z][\w+.-]*:\/\/)[^/@?#]*@/i, `$1${HIDDEN}@`)
    .replace(QUERY_PAIR, (all, sep, name, eq, value) => (eq !== undefined && value && secretName(name, value) ? `${sep}${name}=${HIDDEN}` : all));
/** A condition as shown: a cookie's names kept and any value after them hidden, a secret-named value hidden. */
const condition = (word) => (/^cookie=/i.test(word) ? word.replace(/^([^=]*=)([^]*)$/, (all, key, list) => key + list.split(',').map((c) => c.replace(/=.*$/, `=${HIDDEN}`)).join(',')) : pair(word));

/** The destination cell: an external address a link (no placeholder in it, and safeUrl takes it), else code. */
function destination(to) {
  const shown = hideUrl(to);
  if (ABSOLUTE.test(to)) {
    const href = /\/:[A-Za-z]/.test(to.replace(ABSOLUTE, '')) ? null : safeUrl(hideUrl(to.replace(/^([a-z][\w+.-]*:\/\/)[^/@?#]*@/i, '$1')));
    if (href) return [{ type: 'link', href, children: t(shown) }];
  }
  return code(shown);
}

/** What the rule does with its splat and placeholders, in words; each placeholder charged to `meter`, null when it ran out. */
function uses(source, query, to, meter) {
  const out = [];
  if (source.includes('*')) out.push(/:splat\b/.test(to) ? 'the * splat goes on as :splat' : 'the * splat is not passed on');
  const kept = [];
  const lost = [];
  const placeholders = (text) => new Set(Array.from(text.matchAll(/:([A-Za-z_]\w*)/g), (m) => m[1]));
  // One in a secret's value is named only when the destination has it too.
  const shown = placeholders(`${source} ${query.map(pair).join(' ')}`);
  for (const name of placeholders(`${source} ${query.join(' ')}`)) {
    if (!meter.spend(ITEM_WORK + to.length)) return null;
    const used = new RegExp(`:${name}\\b`).test(to);
    if (used || shown.has(name)) (used ? kept : lost).push(`:${name}`);
  }
  if (kept.length) out.push(`${kept.join(', ')} passed on`);
  if (lost.length) out.push(`${lost.join(', ')} not used`);
  return out;
}

/**
 * A _redirects file's text as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromRedirects(source, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof source === 'string' ? source : '').replace(/^﻿/, '');
  const rules = [];
  const notices = [];
  const first = new Map();
  let note = [];
  let line = 0;
  let stop = null;
  read: for (let at = 0; at < src.length; line++) {
    let end = src.indexOf('\n', at);
    if (end === -1) end = src.length;
    if (!meter.spend(ITEM_WORK + end - at)) {
      stop = line + 1;
      break;
    }
    const text = src.slice(at, end).trim();
    at = end + 1;
    if (text === '') {
      note = [];
      continue;
    }
    if (text[0] === '#') {
      note.push(text.replace(/^#+\s*/, ''));
      continue;
    }
    const words = [];
    const WORD = /\S+/g;
    for (let m; (m = WORD.exec(text)); ) {
      if (!meter.spend(ITEM_WORK + m[0].length)) {
        stop = line + 1;
        break read;
      }
      words.push(m[0]);
    }
    const [from] = words;
    let i = 1;
    const query = [];
    while (i < words.length && /^[^/][^=]*=/.test(words[i]) && !ABSOLUTE.test(words[i])) query.push(words[i++]);
    const to = words[i++];
    if (to === undefined) {
      notices.push({ code: SYNTAX, path: '', line: line + 1, fix: 'this line has a source and no destination, so it is left out' });
      note = [];
      continue;
    }
    const status = STATUS_WORD.exec(words[i] ?? '');
    if (status) i++;
    const conditions = words.slice(i);
    const number = status ? Number(status[1]) : 301;
    const use = uses(from, query, to, meter);
    if (!use) {
      stop = line + 1;
      break;
    }
    const notes = [...note, ...use];
    note = [];
    if (!Object.hasOwn(STATUSES, number)) {
      notices.push({ code: STATUS, path: '', line: line + 1, fix: `Netlify does not accept status ${number}; use ${Object.keys(STATUSES).join(', ')}` });
      notes.push(`status ${number} is not accepted`);
    }
    const key = [from, ...query].join(' ');
    const earlier = first.get(key);
    if (earlier !== undefined) {
      notices.push({ code: SHADOWED, path: '', line: line + 1, fix: `this rule never matches: the rule on line ${earlier} has the same source and no conditions, and it comes first` });
      notes.push(`never matches: line ${earlier} comes first`);
    } else if (!conditions.length) first.set(key, line + 1);
    const what = number === 200 && ABSOLUTE.test(to) ? 'proxy (URL stays)' : (STATUSES[number] ?? 'not accepted');
    rules.push({
      from: [from, ...query.map(pair)].join(' '),
      to,
      status: `${number} ${what}${status ? '' : ' (default)'}`,
      forced: status?.[2] ? 'yes' : '',
      conditions: conditions.map(condition).join(' '),
      note: notes.join('; '),
    });
  }

  // Written. What was read before a cut is kept: its lines are charged already.
  const readOver = meter.over;
  const pay = (n) => readOver || meter.spend(n);
  const blocks = [para(FIRST)];
  let cut = stop !== null;
  const rows = [];
  for (const r of rules) {
    if (!pay(CELL_WORK * HEAD.length + r.from.length + r.to.length + r.conditions.length + r.note.length)) {
      cut = true;
      break;
    }
    rows.push([code(r.from), destination(r.to), t(r.status), t(r.forced), code(r.conditions), t(r.note)]);
  }
  if (rows.length) blocks.push({ type: 'table', head: HEAD.map((h) => t(h)), rows });
  if (cut || readOver) {
    blocks.push(para(CUT));
    const lines = src.split('\n').length;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, stop ?? line, lines - (stop ?? line) + 1));
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
