// SPDX-License-Identifier: Apache-2.0
// fromSystemd: a systemd unit file (.service, .timer, .socket, .path) as a service reference doc. Read: [Section]
// lines, Key=Value lines (a repeated key keeps each value in order, an empty value resets the key), a line ending
// in \ continued on the next, # and ; comments (the comments right above a key are its note). Written: the unit
// name and Description as the title; per section a heading and a table of key, value and note: [Unit] with
// Documentation as links; [Service] split into its facts, the Exec* lines as code, Environment as a table (an
// EnvironmentFile named, never read) and the hardening keys as their own table; [Timer] with OnCalendar and the
// On*Sec spans in words beside the raw value. Credentials in a URL, values whose name holds KEY, TOKEN, SECRET or
// PASSWORD (in Environment also COOKIE, SESSION, SID or AUTH), the value after a --token, --password, --pass, --secret,
// --api-key or --auth flag (--api-token, --db-password too), a -pPASSWORD, a -u user:password or a Cookie: header on an
// Exec line (in any section), and any JWT or cookie-shaped value (name=value; pairs) are "(hidden)",
// with one notice counting them. Every line is drawn from the import's work meter
// (import-work.js) before it is read, every table before it is written. Text only: nothing is started or read.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The work of one line over its length. */
export const LINE_WORK = 8;
/** The notice counting the values shown as (hidden). */
export const HIDDEN = 'systemd_values_hidden';
/** The notice counting lines that are no section, key or comment. */
export const SKIPPED = 'systemd_lines_skipped';
/** A unit file: one of its sections opens a line. */
export const UNIT_ROOT = /^[ \t]*\[(?:Unit|Service|Timer|Socket|Path|Install)\][ \t]*\r?$/m;
const CUT = "The rest of this file was not read: the import's work budget ran out.";
const HARDENING = /^(?:Protect|Private|Restrict)|^(?:NoNewPrivileges|CapabilityBoundingSet)$/;
const FACTS = ['Type', 'User', 'WorkingDirectory', 'Restart', 'RestartSec'];
const SECRET_KEY = /(?:Key|Token|Secret|Password)(?![a-z])|KEY|TOKEN|SECRET|PASSWORD/;
const SECRET_VAR = /KEY|TOKEN|SECRET|PASSWORD/i;
// A NAME=value whose name holds a secret word. It starts only at a word's start and its name parts are bounded, so
// one long word (tokentoken...) is tried once, not from each of its characters: linear in the line.
const SECRET_ARG = /(?<![\w.-])([\w.-]{0,64}?(?:key|token|secret|password|cookie|session)[\w.-]{0,64}?=)("[^"]*"|'[^']*'|\S+)/gi;
/**
 * A secret flag on an Exec line and its value, in the --flag=value or --flag value form: any --flag whose last word
 * is token, password, passwd, pass, secret, api-key, apikey or auth (--api-token, --db-password, --client-secret),
 * not a --no- one; a next flag is no value.
 */
const SECRET_FLAG = /(^|\s)(--(?!no-)[\w-]{0,40}?(?:token|password|passwd|pass|secret|api-?key|auth)(?![\w]))(=|[ \t]+)(?!-)("[^"]*"|'[^']*'|\S+)/gi;
/** mysql's -pPASSWORD: a password joined to -p (a -p then a space is a flag of its own, as mkdir -p and ssh -p). */
const JOINED_P = /(^|\s)(-p)(?=[^\s=-])(\S+)/g;
/** curl's -u or --user user:password, and a Cookie: header's whole value. */
const USER_PASSWORD = /((?:^|\s)(?:-u|--user)(?:[ \t]+|=))([^\s:'"]{1,256}):([^\s'"]+)/g;
const COOKIE_HEADER = /(\bCookie:[ \t]*)([^'"\n]+)/gi;
/** A JWT: three base64url parts, the first a JSON header ({" is eyJ). */
const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g;
const COOKIE_VAR = /COOKIE|SESSION|SID|AUTH/i;
/** A cookie or session value: name=value pairs joined by ;, or one pair whose name is a cookie or session's. */
const COOKIE_PAIRS = /^[\w.-]+=[^;\s]*(?:;\s*[\w.-]+=[^;\s]*)*;?$/;
const cookieLike = (v) => COOKIE_PAIRS.test(v) && (v.includes(';') || COOKIE_VAR.test(v.split('=')[0]));
// A scheme is at most 32 characters and the user part at most 256, so a long word of letters and - is not scanned
// again from each of its word starts.
const URL_CREDENTIALS = /\b([a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/@]{1,256}@/gi;
const DAYS = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const SHORT = { minutely: 'every minute', hourly: 'every hour', daily: 'every day at 00:00', weekly: 'every Monday at 00:00', monthly: 'on the first of every month at 00:00', yearly: 'every 1 January at 00:00', annually: 'every 1 January at 00:00', quarterly: 'on the first of every third month at 00:00', semiannually: 'on 1 January and 1 July at 00:00' };
const SPAN = { us: 'microsecond', usec: 'microsecond', ms: 'millisecond', msec: 'millisecond', s: 'second', sec: 'second', second: 'second', seconds: 'second', m: 'minute', min: 'minute', minute: 'minute', minutes: 'minute', h: 'hour', hr: 'hour', hour: 'hour', hours: 'hour', d: 'day', day: 'day', days: 'day', w: 'week', week: 'week', weeks: 'week', M: 'month', month: 'month', months: 'month', y: 'year', year: 'year', years: 'year' };
const WHEN = { OnActiveSec: 'after the timer starts', OnBootSec: 'after boot', OnStartupSec: 'after the service manager starts', OnUnitActiveSec: 'after the unit last started', OnUnitInactiveSec: 'after the unit last stopped' };

const t = (value) => [{ type: 'text', value }];
const code = (value) => [{ type: 'code', value }];
const said = (value) => (value ? t(value) : []);
const words = (s) => s.replace(/\s+/g, ' ').trim();
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const list = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** A time span (5min, 1h 30min, 90) in words, or '' when it is not one. */
export function spanWords(value) {
  const parts = [];
  const re = /(\d+(?:\.\d+)?)\s*([a-zA-Z]*)\s*/y;
  const v = value.trim();
  for (let m; re.lastIndex < v.length; ) {
    if (!(m = re.exec(v))) return '';
    const unit = SPAN[m[2] || 's'] ?? SPAN[m[2].toLowerCase()];
    if (!unit) return '';
    parts.push(`${m[1]} ${unit}${m[1] === '1' ? '' : 's'}`);
  }
  return parts.join(' ');
}

const day = (d) => DAYS[d.slice(0, 3).toLowerCase()];
function daysWords(spec) {
  const out = [];
  for (const item of spec.split(',')) {
    const [a, b, more] = item.split('..');
    if (more !== undefined || !day(a) || (b !== undefined && !day(b))) return '';
    out.push(b === undefined ? day(a) : `${day(a)} to ${day(b)}`);
  }
  return list(out);
}
function timeWords(spec) {
  const [h, m = '00', s = '00'] = spec.split(':');
  if (/^\d+$/.test(h) && /^\d+$/.test(m) && /^\d+$/.test(s)) return `at ${h.padStart(2, '0')}:${m.padStart(2, '0')}${/^0+$/.test(s) ? '' : `:${s.padStart(2, '0')}`}`;
  const step = /^(\d+)\/(\d+)$/.exec(m);
  if (h === '*' && step) return `every ${step[2]} minutes from minute ${step[1]}`;
  if (h === '*' && /^\d+$/.test(m)) return /^0+$/.test(m) ? 'every hour' : `every hour at minute ${m}`;
  return '';
}
function dateWords(spec) {
  const [y, mo, d] = spec.length === 3 ? spec : ['*', ...spec];
  if (y === '*' && mo === '*' && d === '*') return '';
  if (y === '*' && mo === '*' && /^\d+$/.test(d)) return `on day ${d.replace(/^0+(?=\d)/, '')} of every month`;
  if (y === '*' && /^\d+$/.test(mo) && /^\d+$/.test(d)) return `every year on ${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return `on ${spec.join('-')}`;
}

/** An OnCalendar value (Mon..Fri 02:30, daily, *-*-01 04:00) in words, or '' when it is not read. */
export function calendarWords(value) {
  const v = words(value);
  if (SHORT[v.toLowerCase()]) return SHORT[v.toLowerCase()];
  const tokens = v.split(' ');
  let dow = '';
  let date = '';
  let time = '';
  let zone = '';
  if (/^[A-Za-z]/.test(tokens[0] ?? '') && !tokens[0].includes('/') && !(dow = daysWords(tokens.shift()))) return '';
  for (const tok of tokens) {
    if (/^[\d*/.,]+-[\d*/.,]+(?:-[\d*/.,]+)?$/.test(tok) && !date) date = dateWords(tok.split('-'));
    else if (tok.includes(':') && !time) time = timeWords(tok);
    else if (/^[A-Za-z][\w/+-]*$/.test(tok) && !zone) zone = tok;
    else return '';
  }
  const repeating = time && !time.startsWith('at ');
  return words(`${dow || (date || repeating ? '' : 'every day')} ${date} ${time || 'at 00:00'}${zone ? ` (${zone} time)` : ''}`);
}

/** The parts of an Environment= value: NAME=value words, each in "" or '' quotes or bare. */
const envPairs = (value) => (value.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((w) => (/^["']/.test(w) ? w.slice(1, -1) : w));

/**
 * A unit file's text as { doc, notices }, by the rules above; `name` the file's name. `limits` are the import's
 * limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromSystemd(source, limits, { name } = {}) {
  const meter = meterFor(limits);
  const src = (typeof source === 'string' ? source : '').replace(/^﻿/, '');
  const base = (typeof name === 'string' ? name : '').replace(/^.*[/\\]/, '');
  const sections = [];
  let section = null;
  let note = [];
  let skipped = 0;
  let firstSkipped = 0;
  let stop = null;
  for (let at = 0, line = 1; at < src.length; ) {
    const here = line;
    // A line and the lines its trailing \ continues, each one charged before it is read.
    const parts = [];
    for (;;) {
      const nl = src.indexOf('\n', at) === -1 ? src.length : src.indexOf('\n', at);
      if (!meter.spend(LINE_WORK + nl - at)) break;
      const text = src.slice(at, nl).replace(/\r$/, '');
      at = nl + 1;
      line++;
      const comment = /^[ \t]*[#;]/.test(text);
      if (parts.length && comment && at < src.length) continue; // a comment inside a continued line is skipped
      if (!(parts.length && comment)) parts.push(text.replace(/\\$/, ''));
      if (comment || !text.endsWith('\\') || at >= src.length) break;
    }
    if (meter.over) {
      stop = here;
      break;
    }
    const text = parts.map((p, i) => (i ? p.trim() : p.trimEnd())).join(' ').trim();
    const head = /^\[([^\]]+)\]$/.exec(text);
    const kv = /^([A-Za-z0-9_.@-]+)[ \t]*=[ \t]*(.*)$/.exec(text);
    if (!text) note = [];
    else if (text[0] === '#' || text[0] === ';') {
      const c = words(text.replace(/^[#;]+/, ''));
      if (c) note.push(c);
    } else if (head) {
      sections.push((section = { name: words(head[1]), line: here, keys: [], byKey: new Map() }));
      note = [];
    } else if (kv && section) {
      const [, key, value] = kv;
      // An empty value resets the key: each value it had is marked gone once, so resets cost no more than the keys.
      const had = section.byKey.get(key) ?? [];
      if (value === '') for (const k of had.splice(0)) k.gone = true;
      else {
        const k = { key, value, note: note.join(' ') };
        section.keys.push(k);
        had.push(k);
        section.byKey.set(key, had);
      }
      note = [];
    } else {
      if (!skipped++) firstSkipped = here;
      note = [];
    }
  }

  // Written. What was read before a cut is kept: its lines are charged already.
  const readOver = meter.over;
  const pay = (n) => readOver || meter.spend(n);
  let hidden = 0;
  const hide = (v) => {
    const out = v.replace(URL_CREDENTIALS, '$1(hidden)@');
    if (out !== v) hidden++;
    return out;
  };
  // Each value hidden once: one already (hidden) by an earlier rule is not counted again.
  const once = (whole, before, value) => (value === '(hidden)' ? whole : (hidden++, `${before}(hidden)`));
  // An Exec line as shown, its secrets hidden; its characters are charged to the work meter first, and one the
  // meter cannot pay for is hidden whole rather than shown unread.
  const shownExec = (v) => {
    if (!pay(v.length)) return hidden++, '(hidden)';
    return hide(v)
      .replace(JWT, () => (hidden++, '(hidden)'))
      .replace(SECRET_FLAG, (m, s, f, eq, val) => once(m, s + f + eq, val))
      .replace(JOINED_P, (m, s, f, val) => once(m, s + f, val))
      .replace(USER_PASSWORD, (m, head, user, pass) => once(m, `${head}${user}:`, pass))
      .replace(COOKIE_HEADER, (m, head, val) => once(m, head, val))
      .replace(SECRET_ARG, (m, n, val) => once(m, n, val));
  };
  const valueCell = (k) => {
    if (SECRET_KEY.test(k.key)) return hidden++, t('(hidden)');
    // An Exec line in any section ([Socket], [Path]) is hidden as [Service]'s are.
    if (/^Exec/.test(k.key)) return code(shownExec(k.value));
    if (k.key !== 'Documentation') return code(hide(k.value));
    return k.value.split(/\s+/).flatMap((w, i) => {
      const shown = hide(w);
      const href = safeUrl(shown);
      return [...(i ? t(' ') : []), href ? { type: 'link', href, children: t(shown) } : { type: 'code', value: shown }];
    });
  };
  const row = (k) => [code(k.key), valueCell(k), said(k.note)];
  const HEAD = ['Key', 'Value', 'Note'].map(t);
  const blocks = [];
  let cutAt = null;
  for (const s of sections) s.keys = s.keys.filter((k) => !k.gone);
  const all = sections.find((s) => s.name === 'Unit')?.keys ?? [];
  const desc = all.filter((k) => k.key === 'Description').at(-1)?.value;
  const title = [base, desc && words(desc)].filter(Boolean).join(': ');
  const table = (head, rows) => rows.length && blocks.push({ type: 'table', head, rows });
  for (const s of sections) {
    if (!pay(CELL_WORK * (1 + (s.keys.length + 4) * 4))) {
      cutAt = s.line;
      break;
    }
    blocks.push({ type: 'heading', level: 1, content: t(s.name) });
    const keys = s.name === 'Unit' ? s.keys.filter((k) => k.key !== 'Description') : s.keys;
    if (s.name === 'Service') {
      const exec = keys.filter((k) => /^Exec/.test(k.key));
      const env = keys.filter((k) => k.key === 'Environment');
      const files = keys.filter((k) => k.key === 'EnvironmentFile');
      const hard = keys.filter((k) => HARDENING.test(k.key));
      const rest = keys.filter((k) => !exec.includes(k) && !env.includes(k) && !files.includes(k) && !hard.includes(k));
      const rank = (k) => (FACTS.includes(k.key) ? FACTS.indexOf(k.key) : FACTS.length);
      table(HEAD, rest.map((k, i) => [k, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([k]) => row(k)));
      if (exec.length) {
        blocks.push({ type: 'heading', level: 2, content: t('Runs') });
        blocks.push({ type: 'code', lang: 'ini', value: exec.map((k) => `${k.key}=${shownExec(k.value)}`).join('\n') });
      }
      if (env.length || files.length) blocks.push({ type: 'heading', level: 2, content: t('Environment') });
      table(['Name', 'Value', 'Note'].map(t), env.flatMap((k) => envPairs(k.value).map((p) => {
        const [n, ...v] = p.split('=');
        const value = v.join('=');
        const secret = v.length && (SECRET_VAR.test(n) || COOKIE_VAR.test(n) || new RegExp(JWT.source).test(value) || cookieLike(value)) && (hidden++, true);
        return [code(n), secret ? t('(hidden)') : code(hide(value)), said(k.note)];
      })));
      for (const f of files) blocks.push({ type: 'paragraph', content: [...t('Also reads its environment from '), ...code(f.value.replace(/^-/, '')), ...t(f.value.startsWith('-') ? ' when it exists (not read by this import).' : ' (not read by this import).')] });
      if (hard.length) blocks.push({ type: 'heading', level: 2, content: t('Hardening') });
      table(HEAD, hard.map(row));
    } else if (s.name === 'Timer') {
      table(['Key', 'Value', 'In words', 'Note'].map(t), keys.map((k) => {
        const inWords = k.key === 'OnCalendar' ? calendarWords(k.value) : WHEN[k.key] && spanWords(k.value) ? `${spanWords(k.value)} ${WHEN[k.key]}` : '';
        return [code(k.key), valueCell(k), said(inWords), said(k.note)];
      }));
    } else table(HEAD, keys.map(row));
  }
  const notices = [];
  if (hidden) notices.push({ code: HIDDEN, path: '', line: 1, fix: `${plural(hidden, 'value')} that look secret (by the name or the shape, or a password in an address) ${hidden === 1 ? 'is' : 'are'} shown as (hidden), not as written` });
  if (skipped) notices.push({ code: SKIPPED, path: '', line: firstSkipped, fix: `${plural(skipped, 'line')} that ${skipped === 1 ? 'is' : 'are'} no [Section], Key=Value or comment inside a section ${skipped === 1 ? 'was' : 'were'} skipped` });
  if (readOver || cutAt !== null) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    const from = stop ?? cutAt ?? 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, from, Math.max(1, src.split('\n').length - from + 1)));
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
