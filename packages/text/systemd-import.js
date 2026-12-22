// SPDX-License-Identifier: Apache-2.0
// fromSystemd: a systemd unit file (.service, .timer, .socket, .path) as a service reference doc. Read: [Section]
// lines, Key=Value lines (a repeated key keeps each value in order, an empty value resets the key), a line ending
// in \ continued on the next, # and ; comments (the comments right above a key are its note). Written: the unit
// name and Description as the title; per section a heading and a table of key, value and note: [Unit] with
// Documentation as links; [Service] split into its facts, the Exec* lines as code, Environment as a table (an
// EnvironmentFile named, never read) and the hardening keys as their own table; [Timer] with OnCalendar and the
// On*Sec spans in words beside the raw value. Credentials in a URL, values whose name holds KEY, TOKEN, SECRET or
// PASSWORD (in Environment also COOKIE, SESSION, SID or AUTH), an inline credential, and on an Exec line (in any
// section) a secret flag's value, a user:password, a cookie, a secret header's value, mysql's -pPASSWORD, a secret
// NAME=value and the same in a sh -c script (shell-secrets.js, one linear pass over shell words), and any JWT or
// cookie-shaped value (name=value; pairs) are "(hidden)",
// with one notice counting them. Every line is drawn from the import's work meter
// (import-work.js) before it is read, every table before it is written. Text only: nothing is started or read.

import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { MaskingRefused } from './url-mask-map.js';
import { commandLineEligible } from './url-mask-shell.js';
import { hideShellSecrets, hideSystemdText, holdsJwt, secretName, shellWords, previousCredentials } from './shell-secrets.js';
import { safeUrl } from './util.js';
import { hideUrlPassword } from './url-secret.js';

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
const COOKIE_VAR = /COOKIE|SESSION|SID|AUTH/i;
/** A cookie or session value: name=value pairs joined by ;, or one pair whose name is a cookie or session's. */
const COOKIE_PAIRS = /^[\w.-]+=[^;\s]*(?:;\s*[\w.-]+=[^;\s]*)*;?$/;
// A cookie jar: name=value pairs joined by ;. Judged by the pattern up to 4 KB; a longer value holding both = and ;
// is taken as one too (a long cookie jar is hidden whole), so no long value is scanned by the pattern.
const cookieLike = (v) => (v.length > 4096 ? v.includes('=') && v.includes(';') : COOKIE_PAIRS.test(v) && (v.includes(';') || COOKIE_VAR.test(v.slice(0, v.indexOf('=')))));
// A NAME=value pair as [name, value, whether it has an =]; one indexOf, so a value of a million = is one slice.
const splitPair = (p) => (p.indexOf('=') === -1 ? [p, '', false] : [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1), true]);
const DAYS = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const SHORT = { minutely: 'every minute', hourly: 'every hour', daily: 'every day at 00:00', weekly: 'every Monday at 00:00', monthly: 'on the first of every month at 00:00', yearly: 'every 1 January at 00:00', annually: 'every 1 January at 00:00', quarterly: 'on the first of every third month at 00:00', semiannually: 'on 1 January and 1 July at 00:00' };
const SPAN = { us: 'microsecond', usec: 'microsecond', ms: 'millisecond', msec: 'millisecond', s: 'second', sec: 'second', second: 'second', seconds: 'second', m: 'minute', min: 'minute', minute: 'minute', minutes: 'minute', h: 'hour', hr: 'hour', hour: 'hour', hours: 'hour', d: 'day', day: 'day', days: 'day', w: 'week', week: 'week', weeks: 'week', M: 'month', month: 'month', months: 'month', y: 'year', year: 'year', years: 'year' };
const WHEN = { OnActiveSec: 'after the timer starts', OnBootSec: 'after boot', OnStartupSec: 'after the service manager starts', OnUnitActiveSec: 'after the unit last started', OnUnitInactiveSec: 'after the unit last stopped' };
// A table's own entry for a word from the file, else undefined: a unit 5constructor or a key named toString is no word.
const own = (table, word) => (Object.hasOwn(table, word) ? table[word] : undefined);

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
    const unit = own(SPAN, m[2] || 's') ?? own(SPAN, m[2].toLowerCase());
    if (!unit) return '';
    parts.push(`${m[1]} ${unit}${m[1] === '1' ? '' : 's'}`);
  }
  return parts.join(' ');
}

const day = (d) => own(DAYS, d.slice(0, 3).toLowerCase());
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
  if (own(SHORT, v.toLowerCase())) return SHORT[v.toLowerCase()];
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
// An Environment line's pairs as the shell reads them: quotes anywhere in a word (DB_PASSWORD="a b", "A=a b") keep it one
// pair, and are taken off. One pass (shellWords).
const envPairs = (value) => shellWords(value).map((w) => w.value);
// A name that is an address, whose password maskedDoc hid with no brackets.
const named = (name) => name.replaceAll('%28hidden%29', '(hidden)');

// Where a unit's settings are, as [start, end, how] places, each with the lines a \ continues it on: they have the shared
// masking's rules for commands. 'unit': an Exec line or Environment, which shell-secrets.js reads below.
const SETTING = /(?:^|(?<=\n))\uFEFF?[ \t]*(?!Description\b)([A-Za-z][\w-]*)[ \t]*=(?:[^\n]*\\\r?\n(?:[ \t]*[#;][^\n]*\n)*)*[^\n]*/g;
const commands = (text) => Array.from(text.matchAll(SETTING), (m) => [m.index, m.index + m[0].length, /^(?:Exec|Environment$)/.test(m[1]) ? 'unit' : '']);

/**
 * A unit file's text as { doc, notices }, by the rules above; `name` the file's name. `limits` are the import's
 * limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromSystemd(source, limits, options) {
  return maskedDoc(readSystemd, source, limits, options, { commands, optional: true });
}

function readSystemd(source, limits, { name } = {}) {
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
    let eligible = true;
    for (;;) {
      const nl = src.indexOf('\n', at) === -1 ? src.length : src.indexOf('\n', at);
      if (!meter.spend(LINE_WORK + nl - at)) break;
      const raw = src.slice(at, nl);
      // The legacy parser also drops a final lone CR. Preserve its
      // rendering, but only a physical LF can license that CR here.
      const text = raw.replace(/\r$/, '');
      if (!commandLineEligible(nl < src.length ? text : raw)) eligible = false;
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
    // Key=Value by one indexOf, not a regex that backtracks over a long run of spaces.
    const eqAt = text.indexOf('=');
    const kvKey = eqAt > 0 ? text.slice(0, eqAt).trimEnd() : '';
    const kv = kvKey && /^[A-Za-z0-9_.@-]+$/.test(kvKey) ? [text, kvKey, text.slice(eqAt + 1).trimStart()] : null;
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
        const k = { key, value, eligible, note: note.join(' ') };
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
  // Every value is charged to the work meter by its length before it is read; one the meter cannot pay for is
  // hidden whole, never shown unread. The secrets in it are found by one linear pass (shell-secrets.js).
  const paid = (v) => pay(v.length) || ((hidden++, false));
  const hide = (v) => {
    const out = previousCredentials(v);
    if (out !== v) hidden++;
    return out;
  };
  const counted = ({ text, hidden: n }) => ((hidden += n), text);
  // Keep the old grouping of Exec* settings. Only actual command keys
  // may supply additional URL arguments.
  const shownExec = ({ key, value, eligible }) => {
    if (!paid(value)) return '(hidden)';
    if (eligible && /^(?:ExecStart(?:Pre|Post)?|ExecReload|ExecStop(?:Post)?)$/.test(key)) {
      try {
        return counted(hideShellSecrets(value, 0, true));
      } catch (error) {
        // Only the extra URL masks are optional. Discard them together
        // on local exhaustion and run the original pass on this command.
        if (!(error instanceof MaskingRefused && error.code === 'masking_limit')) throw error;
      }
    }
    return counted(hideSystemdText(value, true));
  };
  // A credential set inline (SetCredential=id:data) shows its id only.
  const shownValue = (k) => (!paid(k.value) ? '(hidden)' : /^SetCredential/.test(k.key) && k.value.includes(':') ? ((hidden++), `${hideUrlPassword(k.value.slice(0, k.value.indexOf(':')))}:(hidden)`) : counted(hideSystemdText(k.value, false)));
  // An Environment pair's value: null when it is secret as a whole (by its name or shape, or unpaid), else its words
  // with any secret among them hidden (OPTS=--token X, JAVA_OPTS=-Dapp.password=X).
  const envValue = (n, value, has) => {
    if (!has) return value;
    if (!paid(value) || SECRET_VAR.test(n) || secretName(n) || holdsJwt(value) || cookieLike(value)) return hidden++, null;
    return counted(hideSystemdText(value, true));
  };
  const valueCell = (k) => {
    if (SECRET_KEY.test(k.key)) return hidden++, t('(hidden)');
    // An Exec line in any section ([Socket], [Path]) is hidden as [Service]'s are.
    if (/^Exec/.test(k.key)) return code(shownExec(k));
    // An Environment line outside [Service] keeps each quoted pair whole, as [Service]'s table does.
    if (k.key === 'Environment')
      return code(envPairs(k.value).map((p) => {
        const [n, value, has] = splitPair(p);
        const shown = envValue(n, value, has);
        return has ? `${named(n)}=${shown ?? '(hidden)'}` : named(p);
      }).join(' '));
    if (k.key !== 'Documentation') return code(shownValue(k));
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
        blocks.push({ type: 'code', lang: 'ini', value: exec.map((k) => `${k.key}=${shownExec(k)}`).join('\n') });
      }
      if (env.length || files.length) blocks.push({ type: 'heading', level: 2, content: t('Environment') });
      table(['Name', 'Value', 'Note'].map(t), env.flatMap((k) => envPairs(k.value).map((p) => {
        const [n, value, has] = splitPair(p);
        const shown = envValue(n, value, has);
        return [code(named(n)), shown === null ? t('(hidden)') : code(shown), said(k.note)];
      })));
      for (const f of files) blocks.push({ type: 'paragraph', content: [...t('Also reads its environment from '), ...code(f.value.replace(/^-/, '')), ...t(f.value.startsWith('-') ? ' when it exists (not read by this import).' : ' (not read by this import).')] });
      if (hard.length) blocks.push({ type: 'heading', level: 2, content: t('Hardening') });
      table(HEAD, hard.map(row));
    } else if (s.name === 'Timer') {
      table(['Key', 'Value', 'In words', 'Note'].map(t), keys.map((k) => {
        const inWords = k.key === 'OnCalendar' ? calendarWords(k.value) : own(WHEN, k.key) && spanWords(k.value) ? `${spanWords(k.value)} ${WHEN[k.key]}` : '';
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
