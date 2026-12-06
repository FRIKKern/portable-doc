// SPDX-License-Identifier: Apache-2.0
// fromDotenv: a .env.example (or .env.sample, .env.template) file as a configuration reference doc. Read: KEY=value
// lines (an optional export, a value in " ' or ` quotes, a " value over more lines), # comments, the # lines right
// above a key as its description, a # after a value as more of it, and a ### title line as a section. A key is
// required when its description says "required" or its value is empty. Written: the file name as the title; per
// section a heading and a table (name and example value as code, required, description); a value is "(hidden)"
// when the name holds KEY, TOKEN, SECRET, PASSWORD, PASS or PRIVATE, or the value is 20+ characters of base64 or
// hex; and under any name when the value is a JWT or a cookie (name=value; pairs), or the name holds COOKIE,
// SESSION, or SID or AUTH as a part; one notice counts them. A real .env file (by its name) is refused with a
// notice and nothing else.
// Every line is drawn from the import's work meter (import-work.js) before it is read, every table before it is
// written. Text only: nothing is expanded, exported, fetched or read.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';

/** The work of one line (or one hop to a closing quote) over its length. */
export const LINE_WORK = 8;
/** The notice for a real .env file: it is not read. */
export const REFUSED = 'dotenv_refused';
/** The notice counting the values shown as (hidden). */
export const HIDDEN = 'dotenv_values_hidden';
/** The notice counting lines that are no variable, comment or section title. */
export const SKIPPED = 'dotenv_lines_skipped';
/** The notice for a quote that is never closed: the value is the rest of its line. */
export const SYNTAX = 'dotenv_syntax';
/** The notice for a file with no variable. */
export const NO_VARIABLES = 'dotenv_no_variables';
const CUT = "The rest of this file was not read: the import's work budget ran out.";
const KEY = /^(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_.-]*)[ \t]*=[ \t]*/;
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|PASS|PRIVATE/i;
const SECRET_VALUE = /^(?:[0-9a-f]{20,}|(?=[^\d]*\d)(?=[^a-z]*[a-z])[a-z0-9+/_-]{20,}={0,2})$/i;
// A session or auth name: COOKIE or SESSION anywhere, SID or AUTH (AUTHORIZATION) as a part between _ . - (not INSIDE, AUTHOR).
const SESSION_NAME = /COOKIE|SESSION|(?:^|[_.-])(?:SID|AUTH|AUTHORI[SZ]ATION)(?:[_.-]|$)/i;
// A Cookie or Set-Cookie style value: name=value; then more pairs or attributes.
const COOKIE_VALUE = /^(?:(?:set-)?cookie:[ \t]*)?[\w!#$%&'*+.^`|~-]+=[^;\s]*;[ \t]*\S/i;
const B64URL = /^[A-Za-z0-9_-]+$/;
/** Whether a value is a JWT: three base64url parts joined by dots, the first eyJ or decoding to JSON with an alg. */
const isJwt = (v) => {
  const parts = v.split('.');
  if (parts.length !== 3 || !B64URL.test(parts[0]) || !B64URL.test(parts[1]) || !/^[A-Za-z0-9_-]*$/.test(parts[2])) return false;
  if (parts[0].startsWith('eyJ')) return true;
  try {
    const head = JSON.parse(atob(parts[0].replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(parts[0].length / 4) * 4, '=')));
    return typeof head === 'object' && head !== null && Object.hasOwn(head, 'alg');
  } catch {
    return false;
  }
};
const WORDY = /[\p{L}\p{N}]/u;

const t = (value) => [{ type: 'text', value }];
const words = (s) => s.replace(/\s+/g, ' ').trim();
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Whether a file name is a real .env file (.env, .env.local, .env.production), not an example of one. */
export const realEnv = (name) => {
  const base = (typeof name === 'string' ? name : '').replace(/^.*[/\\]/, '');
  return /^\.env(?:\.|$)/i.test(base) && !/\.(?:example|sample|template|dist|defaults?)(?:\.|$)/i.test(base);
};

/**
 * A .env.example text as { doc, notices }, by the rules above; `name` the file's name (the doc's title, and how a
 * real .env is told). `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromDotenv(source, limits, { name } = {}) {
  const base = (typeof name === 'string' ? name : '').replace(/^.*[/\\]/, '');
  if (realEnv(base)) {
    const fix = `${base} may hold real secrets, so it is not read: import a .env.example, .env.sample or .env.template (convert --from dotenv) instead`;
    return { doc: importMeta({ blocks: [] }), notices: [{ code: REFUSED, path: '', line: 1, fix }] };
  }
  const meter = meterFor(limits);
  const src = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '');
  const sections = [];
  const notices = [];
  let section = null;
  let note = [];
  let skipped = 0;
  let firstSkipped = 0;
  let stop = null;
  let syntax = null;
  let count = 0;
  for (let at = 0, line = 1; at < src.length; ) {
    const here = line;
    const nl = src.indexOf('\n', at) === -1 ? src.length : src.indexOf('\n', at);
    if (!meter.spend(LINE_WORK + nl - at)) {
      stop = here;
      break;
    }
    const text = src.slice(at, nl).replace(/\r$/, '');
    const start = at + text.length - text.trimStart().length;
    const trimmed = text.trim();
    at = nl + 1;
    line++;
    const title = /^#{3,}(.*)$/.exec(trimmed);
    const key = trimmed[0] === '#' ? null : KEY.exec(trimmed);
    if (!trimmed) note = [];
    else if (title && WORDY.test(title[1])) {
      sections.push((section = { title: words(title[1].replace(/#+\s*$/, '')), line: here, vars: [] }));
      note = [];
    } else if (trimmed[0] === '#') {
      const c = trimmed.replace(/^#+/, '').trim();
      if (WORDY.test(c)) note.push(c);
    } else if (!key) {
      if (!skipped++) firstSkipped = here;
      note = [];
    } else {
      let rest = trimmed.slice(key[0].length);
      let value;
      const q = rest[0];
      if (q === '"' || q === "'" || q === '`') {
        // Its close found by indexOf hops, each charged; a " value may go on over more lines, \" is inside it.
        const open = start + key[0].length;
        const end = q === '"' ? src.length : nl;
        let close = -1;
        for (let from = open + 1; ; ) {
          const k = src.indexOf(q, from);
          if (!meter.spend(LINE_WORK + (k === -1 || k > end ? end : k) - from)) break;
          if (k === -1 || k > end) break;
          let b = k;
          while (q === '"' && src[b - 1] === '\\') b--;
          if ((k - b) % 2 === 0) {
            close = k;
            break;
          }
          from = k + 1;
        }
        if (meter.over) {
          stop = here;
          break;
        }
        if (close === -1) {
          syntax ??= { line: here, why: `a ${q} quote that is never closed, so the value is the rest of its line` };
          value = rest.slice(1);
          rest = '';
        } else {
          value = src.slice(open + 1, close);
          if (q === '"') value = value.replace(/\\(["\\])/g, '$1');
          const after = src.indexOf('\n', close) === -1 ? src.length : src.indexOf('\n', close);
          if (close >= nl) {
            // A value over more lines: what follows its close is the rest of the last line.
            if (!meter.spend(after - close)) {
              stop = here;
              break;
            }
            line += src.slice(at - 1, after).split('\n').length - 1;
            at = after + 1;
          }
          rest = src.slice(close + 1, Math.max(close + 1, after)).trim();
        }
      } else {
        const hash = /(?:^|[ \t])#/.exec(rest);
        value = (hash ? rest.slice(0, hash.index) : rest).trim();
        rest = hash ? rest.slice(hash.index).trim() : '';
      }
      const inline = rest[0] === '#' ? rest.replace(/^#+/, '').trim() : '';
      const desc = words([...note, inline].filter(Boolean).join(' '));
      if (!section) sections.push((section = { title: 'Variables', line: here, vars: [] }));
      section.vars.push({ name: key[1], value, desc, required: value === '' || /\brequired\b/i.test(desc), line: here });
      count++;
      note = [];
    }
  }

  // Written. What was read before a cut is kept: its lines are charged already.
  const readOver = meter.over;
  const pay = (n) => readOver || meter.spend(n);
  const blocks = [];
  let hidden = 0;
  let cutAt = null;
  for (const s of sections) {
    if (!pay(CELL_WORK * (1 + (s.vars.length + 1) * 4))) {
      cutAt = s.line;
      break;
    }
    blocks.push({ type: 'heading', level: 1, content: t(s.title) });
    if (!s.vars.length) continue;
    const rows = s.vars.map((v) => {
      const hide = v.value !== '' && (SECRET_NAME.test(v.name) || SESSION_NAME.test(v.name) || SECRET_VALUE.test(v.value) || isJwt(v.value) || COOKIE_VALUE.test(v.value));
      if (hide) hidden++;
      const shown = hide ? t('(hidden)') : v.value ? [{ type: 'code', value: v.value.replace(/\r?\n/g, '\\n') }] : [];
      return [[{ type: 'code', value: v.name }], shown, t(v.required ? 'yes' : 'no'), v.desc ? t(v.desc) : []];
    });
    blocks.push({ type: 'table', head: ['Name', 'Example', 'Required', 'Description'].map((h) => t(h)), rows });
  }
  if (hidden) notices.push({ code: HIDDEN, path: '', line: 1, fix: `${plural(hidden, 'value')} that look secret (by the name, a long base64 or hex value, a JWT or a cookie) ${hidden === 1 ? 'is' : 'are'} shown as (hidden), not as written` });
  if (skipped) notices.push({ code: SKIPPED, path: '', line: firstSkipped, fix: `${plural(skipped, 'line')} that ${skipped === 1 ? 'is' : 'are'} no KEY=value, # comment or ### section title ${skipped === 1 ? 'was' : 'were'} skipped` });
  if (syntax) notices.push({ code: SYNTAX, path: '', line: syntax.line, fix: syntax.why });
  if (!count && !readOver) notices.push({ code: NO_VARIABLES, path: '', line: 1, fix: 'this file has no KEY=value line, so the doc has no table' });
  if (readOver || cutAt !== null) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    const from = stop ?? cutAt ?? 1;
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, from, src.split('\n').length - from + 1));
  }
  return { doc: importMeta({ ...(base ? { title: base } : {}), blocks }), notices };
}
