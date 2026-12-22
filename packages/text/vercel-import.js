// SPDX-License-Identifier: Apache-2.0
// fromVercel: a Vercel project's vercel.json (JSON text) as a deployment reference doc, titled by its file name.
//   facts      a table: framework, build command, output directory, clean URLs, trailing slash
//   Redirects  a table in file order (source, destination, status, conditions), a line saying the first match wins
//   Rewrites   a table in file order (source, destination, conditions)
//   Headers    per source, a table of header and value; Set-Cookie, Cookie and Authorization values hidden
//   Functions  a table of glob, runtime, memory and max duration
//   Crons      a table of path and schedule, as written and in words (crontab-import.js describe)
//   env, build.env  the names only, values hidden
// Hidden as composer-import.js hides them (hideSecrets): a URL's user and password, and a value whose name holds
// KEY, TOKEN, SECRET or PASSWORD. Text only: nothing is deployed, requested or evaluated. All the work is drawn
// from the import's work meter (import-work.js); where it runs out the rest is left out, said in a last
// paragraph and the budget notice.

import { hideSecrets } from './composer-import.js';
import { describe } from './crontab-import.js';
import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { safeUrl } from './util.js';

/** The work of one rule (a redirect, rewrite, header, function or cron) over its cells. */
export const ROW_WORK = 2048;
/** A value longer than this is shown cut, with "...". */
export const VALUE_CUT = 500;
const ROOT_BYTES = 16_384;
const HIDDEN = '(hidden)';
// (hidden): a name that is an address whose password was hidden may have held one of these words.
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|^(?:set-)?cookie$|^(?:proxy-)?authorization$|\(hidden\)/i;
const SCHEMA = /^https?:\/\/openapi\.vercel\.sh\/vercel\.json\b/;
// vercel.json's top-level keys, and those only it has: a .json is taken when every key is one and one is its own.
const KEYS = new Set(['$schema', 'alias', 'build', 'buildCommand', 'builds', 'bunVersion', 'cleanUrls', 'crons', 'devCommand', 'env', 'fluid', 'framework', 'functions', 'git', 'github', 'headers', 'ignoreCommand', 'images', 'installCommand', 'name', 'outputDirectory', 'public', 'redirects', 'regions', 'functionFailoverRegions', 'rewrites', 'routes', 'scope', 'trailingSlash', 'version']);
const OWN = ['buildCommand', 'cleanUrls', 'crons', 'framework', 'functions', 'headers', 'outputDirectory', 'redirects', 'rewrites', 'routes', 'trailingSlash'];
const CUT = "The rest of this vercel.json was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? numberText(v) : typeof v === 'boolean' ? `${v}` : '');
const t = (value) => (value ? [{ type: 'text', value }] : []);
const para = (value) => ({ type: 'paragraph', content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a vercel.json: ${message}` } });

/** True when the first 16 kB of `text` are a JSON object with a Vercel $schema, or whose top-level keys are all vercel.json's and one is its own. */
export function vercelRoot(text) {
  const s = (typeof text === 'string' ? text : '').slice(0, ROOT_BYTES);
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  const keys = [];
  let depth = 0;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(?:\s*:\s*"((?:[^"\\]|\\.)*)")?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1) {
      if (m[1] === '$schema' && SCHEMA.test(m[2] ?? '')) return true;
      keys.push(m[1]);
    }
  }
  return keys.every((key) => KEYS.has(key)) && keys.some((key) => OWN.includes(key));
}

/**
 * A vercel.json (JSON text) as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * Text that is not JSON, or not an object, gives { doc: null, notices: [], failure }. `limits` are the import's.
 * Never throws, reads no file and fetches nothing.
 */
export function fromVercel(text, limits, options) {
  return maskedDoc(read, text, limits, options, { units: 'escaped' });
}

function read(text, limits, { title = 'vercel.json' } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) return { doc: importMeta({ title, blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  let config;
  try {
    config = JSON.parse(src);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(config)) return fail('its root is not an object');

  const blocks = [];
  // A value as shown: charged in full, cut at VALUE_CUT, its secrets hidden.
  const shown = (v, code = false) => {
    const s = str(v);
    if (!s || !meter.spend(s.length)) return '';
    return hideSecrets(s.length > VALUE_CUT ? `${s.slice(0, VALUE_CUT)}...` : s, { code });
  };
  const words = (v) => t(shown(v).replace(/\s+/g, ' ').trim());
  const code = (v) => {
    const s = shown(v, true);
    return s ? [{ type: 'code', value: s }] : [];
  };
  // A destination: an http(s) address with nothing hidden is a link, anything else code.
  const target = (v) => {
    const s = shown(v, true);
    const href = s === str(v) && !s.includes(HIDDEN) && /^https?:\/\//i.test(s) ? safeUrl(s) : null;
    return href ? [{ type: 'link', href, children: t(s) }] : s ? [{ type: 'code', value: s }] : [];
  };
  const heading = (value, level = 2) => blocks.push({ type: 'heading', level, content: t(value) });
  // Each item of a list, or [key, value] of an object, charged before `row` makes it into a row (null skips it);
  // a row the budget ran out in is left out whole.
  const each = (v, row) => {
    const out = [];
    const take = (item) => {
      if (!meter.spend(ROW_WORK)) return false;
      const made = row(item);
      if (meter.over) return false;
      if (made) out.push(made);
      return true;
    };
    if (Array.isArray(v)) {
      for (const item of v) if (!take(item)) break;
    } else if (isObject(v)) for (const key in v) if (!take([key, v[key]])) break;
    return out;
  };
  const table = (head, rows) => {
    if (rows.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows });
  };
  // A section: its heading and line, then what `write` adds, when it has rows.
  const section = (label, line, rows, write) => {
    if (!rows.length) return;
    heading(label);
    if (line) blocks.push(para(line));
    write(rows);
  };
  // has and missing conditions in words: "has header x-flag = on", "missing cookie session".
  const conditions = (rule) => {
    const out = [];
    for (const [word, list] of [['has', rule.has], ['missing', rule.missing]]) {
      for (const c of each(list, (c) => isObject(c) && c)) {
        const hide = SECRET_NAME.test(str(c.key)) || c.type === 'cookie';
        const value = c.value === undefined ? '' : isObject(c.value) ? '(a match rule)' : hide ? HIDDEN : shown(c.value);
        const key = shown(c.key);
        out.push([word, shown(c.type), key, value && key ? `= ${value}` : value].filter(Boolean).join(' '));
      }
    }
    return t(out.join('; '));
  };

  const facts = [
    ['framework', words(config.framework)],
    ['build command', code(config.buildCommand)],
    ['output directory', code(config.outputDirectory)],
    ['clean URLs', t(config.cleanUrls === undefined ? '' : config.cleanUrls ? 'on: /about.html is served at /about' : 'off')],
    ['trailing slash', t(config.trailingSlash === undefined ? '' : config.trailingSlash ? 'added: /about redirects to /about/' : 'removed: /about/ redirects to /about')],
  ].filter(([, value]) => value.length);
  table(['Setting', 'Value'], facts.map(([key, value]) => [t(key), value]));

  const status = (r) => (r.statusCode !== undefined ? shown(r.statusCode) : r.permanent === false ? '307 temporary' : '308 permanent');
  const redirects = each(config.redirects, (r) => isObject(r) && [code(r.source), target(r.destination), t(status(r)), conditions(r)]);
  section('Redirects', 'Redirects apply in file order: the first whose source and conditions match wins.', redirects, (rows) => table(['Source', 'Destination', 'Status', 'Conditions'], rows));
  const rewrites = each(config.rewrites, (r) => isObject(r) && [code(r.source), target(r.destination), conditions(r)]);
  section('Rewrites', 'Rewrites apply in file order, after redirects and the files: the first whose source and conditions match wins.', rewrites, (rows) => table(['Source', 'Destination', 'Conditions'], rows));
  const header = (h) => isObject(h) && [code(h.key), SECRET_NAME.test(str(h.key)) ? t(HIDDEN) : code(h.value)];
  const headers = each(config.headers, (rule) => isObject(rule) && { source: shown(rule.source, true) || '(no source)', when: conditions(rule), rows: each(rule.headers, header) });
  section('Headers', 'Every rule whose source and conditions match adds its headers.', headers, (rules) => {
    for (const rule of rules) {
      heading(rule.source, 3);
      if (rule.when.length) blocks.push({ type: 'paragraph', content: [{ type: 'text', value: 'When: ' }, ...rule.when] });
      table(['Header', 'Value'], rule.rows);
    }
  });
  const unit = (v, end) => t(v === undefined ? '' : `${shown(v)} ${end}`);
  const functions = each(config.functions, ([glob, f]) => (isObject(f) ? [code(glob), code(f.runtime), unit(f.memory, 'MB'), unit(f.maxDuration, 's')] : null));
  section('Functions', '', functions, (rows) => table(['Glob', 'Runtime', 'Memory', 'Max duration'], rows));
  // A schedule in words, its text charged before it is split.
  const inWords = (v) => {
    const s = str(v).trim();
    if (!meter.spend(s.length + CELL_WORK)) return [];
    const parts = s.split(/\s+/);
    const got = parts.length === 5 ? describe(parts, meter) : null;
    return t(got?.words ?? (got?.bad ? `not read: ${got.bad}` : parts.length === 5 ? '' : 'not a five-field schedule'));
  };
  const crons = each(config.crons, (c) => isObject(c) && [code(c.path), code(c.schedule), inWords(c.schedule)]);
  section('Crons', '', crons, (rows) => table(['Path', 'Schedule', 'In words'], rows));
  for (const [label, env] of [['Environment', config.env], ['Build environment', isObject(config.build) ? config.build.env : undefined]]) {
    const names = each(env, ([key]) => shown(key));
    if (names.length) blocks.push(para(`${label} (values hidden): ${names.join(', ')}`));
  }

  const notices = [];
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ title, blocks }), notices };
}
