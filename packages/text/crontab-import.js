// SPDX-License-Identifier: Apache-2.0
// fromCrontab: a crontab file as a schedule doc, to review what runs when. Read line by line: # lines right
// above a job are its description, NAME=value lines the environment (a KEY, TOKEN, SECRET or PASSWORD value
// hidden), and each job's five-field schedule (lists, ranges, steps, month and day names) or @ shorthand put
// in plain words ("at 02:30 on Monday to Friday"). `system` reads a /etc/crontab or cron.d file, whose jobs
// name a user before the command. Written: an Environment table and a Jobs table (schedule as written, in
// words, user, command cut at 200 characters with a leading secret-named NAME=value shown as (hidden),
// description). A URL's password, in a setting's value or anywhere in a command, is shown as (hidden) too
// (url-secret.js), before the cut. Every line and list item is drawn from the
// import's work meter (import-work.js) before it is read, every row before it is written. Nothing is run,
// scheduled, fetched or read.

import { hideInCommand, maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { hideUrlPassword, protectUrls } from './url-secret.js';

/** The work of one line or one list item over its length. */
export const ITEM_WORK = 8;
/** The notice for a schedule field out of its range (or not a number or name). */
export const RANGE = 'crontab_range';
/** The notice for a line that is no job, setting or comment. */
export const SYNTAX = 'crontab_syntax';
/** Commands longer than this are cut, with an ellipsis. */
export const COMMAND_CUT = 200;
const CUT = "The rest of this crontab was not read: the import's work budget ran out.";
const SECRET = /KEY|TOKEN|SECRET|PASSWORD/i;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const short = (names) => names.map((n) => n.slice(0, 3).toLowerCase());
// The five fields: name, lowest, highest, names (index = value - lowest), how a value is shown.
const FIELDS = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day of the month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12, names: short(MONTHS), show: (v) => MONTHS[v - 1] },
  { name: 'day of the week', min: 0, max: 7, names: short(DAYS), show: (v) => DAYS[v] },
];
const SHORTHAND = {
  reboot: 'at reboot',
  yearly: 'at 00:00 on 1 January',
  annually: 'at 00:00 on 1 January',
  monthly: 'at 00:00 on day 1 of the month',
  weekly: 'at 00:00 on Sunday',
  daily: 'at 00:00 every day',
  midnight: 'at 00:00 every day',
  hourly: 'at minute 0 past every hour',
};

const t = (value) => [{ type: 'text', value }];
const code = (value) => (value ? [{ type: 'code', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });
const ord = (n) => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
const and = (list) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);
const pad = (n) => numberText(n).padStart(2, '0');

const SETTING = /([A-Za-z_]\w*)=("[^"]*"|'[^']*'|\S*)(\s+|$)/y;

/** `command` with each leading NAME=value word whose name holds KEY, TOKEN, SECRET or PASSWORD shown as NAME=(hidden). */
function hideSettings(command) {
  let out = '';
  let at = 0;
  let m;
  SETTING.lastIndex = 0;
  while ((m = SETTING.exec(command)) && m[0]) {
    out += `${m[1]}=${SECRET.test(m[1]) ? '(hidden)' : m[2]}${m[3]}`;
    at = SETTING.lastIndex;
  }
  return out + command.slice(at);
}

// A command whole, with its passwords hidden, and only then cut.
const shownCommand = (command) => {
  const whole = hideInCommand(command);
  return whole === hideUrlPassword(command) ? protectUrls(command, { cut: COMMAND_CUT }) : { previous: whole, shown: whole.slice(0, COMMAND_CUT) };
};

/** A field's items, each { a, b, step, star }, or { bad } naming what is wrong; each item charged to `meter`, null when it ran out. */
function field(text, f, meter) {
  const items = [];
  const value = (s) => {
    const named = f.names ? f.names.indexOf(s.toLowerCase()) : -1;
    const v = named !== -1 ? named + f.min : /^\d+$/.test(s) ? Number(s) : NaN;
    return v >= f.min && v <= f.max ? v : NaN;
  };
  for (let at = 0; at <= text.length; ) {
    let end = text.indexOf(',', at);
    if (end === -1) end = text.length;
    if (!meter.spend(ITEM_WORK + end - at)) return null;
    const part = text.slice(at, end);
    at = end + 1;
    const m = /^(\*|[^-/]+)(?:-([^/]+))?(?:\/(\d+))?$/.exec(part);
    const a = m && m[1] !== '*' ? value(m[1]) : f.min;
    const b = m?.[2] !== undefined ? value(m[2]) : m?.[1] === '*' || m?.[3] ? f.max : a;
    const step = m?.[3] ? Number(m[3]) : 1;
    if (!m || Number.isNaN(a) || Number.isNaN(b) || a > b || step < 1 || step > f.max) return { bad: `${f.name} ${part || '(empty)'} is out of range (${f.min} to ${f.max}${f.names ? ` or ${f.names[0]} to ${f.names.at(-1)}` : ''})` };
    items.push({ a, b, step, star: m[1] === '*', one: m[2] === undefined && !m[3] && m[1] !== '*' });
  }
  return { items };
}

/** One item in words: 5, 9 to 17, every 2nd from 1 to 11. */
function itemWords({ a, b, step, star, one }, f) {
  const show = f.show ?? ((v) => numberText(v));
  if (one) return show(a);
  const span = star ? '' : ` from ${show(a)} to ${show(b)}`;
  return step === 1 ? `${show(a)} to ${show(b)}` : `every ${ord(step)}${span}`;
}

/** The five fields `parts` in words, or { bad } for the first one out of range; null when the meter ran out. */
export function describe(parts, meter) {
  const read = [];
  for (let i = 0; i < 5; i++) {
    const got = field(parts[i], FIELDS[i], meter);
    if (!got || got.bad) return got;
    read.push(got.items);
  }
  const [min, hour, dom, mon, dow] = read;
  const all = (items) => items.length === 1 && items[0].star && items[0].step === 1;
  const ones = (items) => items.every((x) => x.one);
  const list = (items, i) => and(items.map((x) => itemWords(x, FIELDS[i])));
  const out = [];
  if (min.length === 1 && min[0].one && ones(hour)) out.push(`at ${and(hour.map((h) => `${pad(h.a)}:${pad(min[0].a)}`))}`);
  else {
    out.push(all(min) ? 'every minute' : min.length === 1 && min[0].star ? `every ${min[0].step} minutes` : `at minute ${list(min, 0)}`);
    if (!all(hour)) out.push(hour.length === 1 && hour[0].star ? `past every ${ord(hour[0].step)} hour` : `past hour ${list(hour, 1)}`);
    else if (!all(min) && !min[0].star) out.push('past every hour');
  }
  const days = [];
  if (!all(dom)) days.push(`on day ${list(dom, 2)} of the month`);
  if (!all(dow)) days.push(`on ${list(dow, 4)}`);
  // cron runs a job on either day field only when neither opens with *: a */2 or *,5 field is a star field
  // (cron's DOM_STAR and DOW_STAR flags), and then both fields must match.
  if (days.length) out.push(days.join(parts[2][0] === '*' || parts[4][0] === '*' ? ' and ' : ' or '));
  else if (ones(min) && ones(hour)) out.push('every day');
  if (!all(mon)) out.push(`in ${list(mon, 3)}`);
  return { words: out.join(' ') };
}

// The commands in a crontab's text: what follows a job's five fields or its @word, and its user. Hidden where shown.
const JOB = /(?:^|(?<=\n))\uFEFF?[ \t]*(?!#|[A-Za-z_]\w*[ \t]*=)(?:@\w+|(?:\S+[ \t]+){4}\S+)[ \t]+/g;
const commands = (system) => (text) =>
  Array.from(text.matchAll(JOB), (m) => {
    let start = m.index + m[0].length;
    const nl = text.indexOf('\n', start);
    const end = nl === -1 ? text.length : nl;
    if (system) while (start < end && !/\s/.test(text[start])) start++;
    return [start, end, 'own'];
  });

/**
 * A crontab's text as { doc, notices }, by the rules above; `title` the doc's title (the file name), `system`
 * for a file whose jobs name a user. `limits` are the import's limits or its meter. Never throws.
 */
export function fromCrontab(source, limits, options = {}) {
  return maskedDoc(read, source, limits, options, { commands: commands(options.system) });
}

function read(source, limits, { title, system = false } = {}) {
  const meter = meterFor(limits);
  const src = (typeof source === 'string' ? source : '').replace(/^﻿/, '');
  const env = [];
  const jobs = [];
  const notices = [];
  let note = [];
  let line = 0;
  let stop = null;
  for (let at = 0; at < src.length; line++) {
    let end = src.indexOf('\n', at);
    if (end === -1) end = src.length;
    if (!meter.spend(ITEM_WORK + end - at)) {
      stop = line + 1;
      break;
    }
    const text = src.slice(at, end).trim();
    at = end + 1;
    let m;
    if (text === '') note = [];
    else if (text[0] === '#') {
      // The usual column header (# m h dom mon dow command) describes no job.
      if (!/^#+\s*m\s+h\s+dom\s+mon\s+dow\b/i.test(text)) note.push(text.replace(/^#+\s*/, ''));
    }
    else if ((m = /^([A-Za-z_]\w*)\s*=\s*(.*)$/.exec(text))) {
      env.push({ name: m[1], value: SECRET.test(m[1]) ? '(hidden)' : hideUrlPassword(m[2].replace(/^(["'])(.*)\1$/, '$2')) });
      note = [];
    } else if ((m = /^(@\w+|(?:\S+\s+){4}\S+)\s+(.+)$/.exec(text)) && !(system && !/\s/.test(m[2]))) {
      const when = m[1][0] === '@' ? Object.hasOwn(SHORTHAND, m[1].slice(1).toLowerCase()) ? { words: SHORTHAND[m[1].slice(1).toLowerCase()] } : { bad: `${m[1]} is no cron shorthand` } : describe(m[1].split(/\s+/), meter);
      if (!when) {
        stop = line + 1;
        break;
      }
      const bad = when.bad;
      if (bad) notices.push({ code: RANGE, path: '', line: line + 1, fix: `this job's schedule is not valid: ${bad}` });
      const [, user, command] = system ? /^(\S+)\s+([\s\S]*)$/.exec(m[2]) : [, '', m[2]];
      jobs.push({ schedule: m[1].replace(/\s+/g, ' '), words: bad ? `not valid: ${bad}` : when.words, user, command: shownCommand(hideSettings(command)), desc: note.join(' ') });
      note = [];
    } else {
      notices.push({ code: SYNTAX, path: '', line: line + 1, fix: `this line is no job, setting or comment, so it is left out${system ? '' : ' (a /etc/crontab or cron.d file names a user before each command)'}` });
      note = [];
    }
  }

  // Written. What was read before a cut is kept: its lines are charged already.
  const readOver = meter.over;
  const pay = (n) => readOver || meter.spend(n);
  const blocks = [];
  let cut = stop !== null;
  if (env.length && pay(CELL_WORK * 2 * (env.length + 1))) {
    blocks.push({ type: 'heading', level: 1, content: t('Environment') });
    blocks.push({ type: 'table', head: [t('Name'), t('Value')], rows: env.map((e) => [code(e.name), e.value ? code(e.value) : []]) });
  } else if (env.length) cut = true;
  const rows = [];
  for (const job of jobs) {
    const { previous, shown } = job.command;
    const charge = Math.min(COMMAND_CUT, previous.length) + Number(previous.length > COMMAND_CUT);
    // A growing marker must not push an old visible neighbour past the cut.
    const command = previous.length > COMMAND_CUT ? shown + '…' : shown;
    if (!pay(CELL_WORK * 5 + charge + job.words.length + job.desc.length)) {
      cut = true;
      break;
    }
    rows.push([code(job.schedule), t(job.words), ...(system ? [t(job.user)] : []), code(command), job.desc ? t(job.desc) : []]);
  }
  if (rows.length) {
    blocks.push({ type: 'heading', level: 1, content: t('Jobs') });
    blocks.push({ type: 'table', head: ['Schedule', 'When', ...(system ? ['User'] : []), 'Command', 'Description'].map((h) => t(h)), rows });
  }
  if (cut || readOver) {
    blocks.push(para(CUT));
    const lines = src.split('\n').length;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, stop ?? line, lines - (stop ?? line) + 1));
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
