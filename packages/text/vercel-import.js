// SPDX-License-Identifier: Apache-2.0
// fromVercel: a vercel.json (JSON text) as a deployment reference doc, in the order Vercel applies it.
//   title          the file's name (vercel.json)
//   facts          a table: framework, build command, output directory, clean URLs and trailing slash in words
//   Headers        a table per source of each header and its value; Set-Cookie, Authorization and a
//                  secret-named header's value shown as (hidden)
//   Redirects      a table of source, destination, status in words and conditions, in file order: the first
//                  that matches wins
//   Rewrites       a table of source, destination and conditions, in file order: the first that matches wins
//   Functions      a table of glob, runtime, memory and max duration
//   Crons          a table of path and schedule, as written and in words
//   Environment    env and build.env names, every value hidden
// Hidden: a URL's user and password, and a value whose name holds KEY, TOKEN, SECRET or PASSWORD.
// Text only: nothing is deployed, requested or run, and no file is read. All the work is drawn from the
// import's work meter (import-work.js); where it runs out the rest is left out, said in a last paragraph and
// the budget notice.

import { hideSecrets } from './composer-import.js';
import { describe } from './crontab-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { safeUrl } from './util.js';

const ROOT_BYTES = 16_384;
const SCHEMA = /^https?:\/\/openapi\.vercel\.sh\/vercel\.json/;
// The keys of vercel.json; a .json is taken when its top-level keys are all among them and one is its own.
const KEYS = new Set(['$schema', 'version', 'name', 'alias', 'scope', 'env', 'build', 'builds', 'routes', 'images', 'github', 'git', 'public', 'regions', 'functionFailoverRegions', 'bunVersion', 'fluid', 'ignoreCommand', 'installCommand', 'devCommand', 'framework', 'buildCommand', 'outputDirectory', 'cleanUrls', 'trailingSlash', 'redirects', 'rewrites', 'headers', 'functions', 'crons']);
const OWN = /^(?:framework|buildCommand|outputDirectory|cleanUrls|trailingSlash|redirects|rewrites|headers|functions|crons|routes|regions)$/;
const SECRET = /KEY|TOKEN|SECRET|PASSWORD/i;
const SECRET_HEADER = /^(?:set-cookie|authorization|proxy-authorization|cookie)$/i;
const HIDDEN = '(hidden)';
const CUT = "The rest of this vercel.json was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' ? numberText(v) : typeof v === 'boolean' ? (v ? 'true' : 'false') : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a vercel.json: ${message}` } });

/** True when the first 16 kB of `text` are a JSON object with a vercel $schema, or whose top-level keys are all vercel.json's with one of its own. */
export function vercelRoot(text) {
  const s = (typeof text === 'string' ? text : '').slice(0, ROOT_BYTES);
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  let depth = 0;
  let own = false;
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:)?(?:\s*"((?:[^"\\]|\\.)*)")?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[2]) {
      if (m[1] === '$schema' && SCHEMA.test(m[3] ?? '')) return true;
      if (!KEYS.has(m[1])) return false;
      own ||= OWN.test(m[1]);
    }
  }
  return own;
}

/**
 * A vercel.json (JSON text) as { doc, notices }, by the rules above; `title` the doc's title (its file name).
 * Text that is not JSON, or not an object, gives { doc: null, notices: [], failure }. `limits` are the
 * import's. Never throws, reads no file, runs nothing and fetches nothing.
 */
export function fromVercel(text, limits, { title = 'vercel.json' } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) return { doc: importMeta({ title, blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  let cfg;
  try {
    cfg = JSON.parse(src);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(cfg)) return fail('its root is not an object');

  const blocks = [];
  const words = (v) => (meter.spend(str(v).length) ? hideSecrets(str(v).replace(/\s+/g, ' ').trim()) : '');
  const cell = (v) => {
    const w = words(v);
    return w ? t(w) : [];
  };
  const code = (v) => (str(v) && meter.spend(str(v).length) ? [{ type: 'code', value: hideSecrets(str(v)) }] : []);
  // A destination: an absolute http(s) address with nothing hidden is a link, else code.
  const target = (v) => {
    const href = /^https?:\/\/[^\s]*$/i.test(str(v)) && hideSecrets(str(v)) === str(v) ? safeUrl(str(v)) : null;
    return href ? [{ type: 'link', href, children: code(v) }] : code(v);
  };
  const section = (value) => {
    if (!meter.over) blocks.push({ type: 'heading', level: 2, content: t(value) });
  };
  // A table: each row's cells charged before it is made.
  const table = (head, rows, row) => {
    const out = [];
    for (const r of rows) {
      if (!meter.spend(head.length * CELL_WORK)) break;
      out.push(row(r));
    }
    if (out.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: out });
  };
  // An array's objects, or an object's entries, each charged before it is taken.
  const items = (v) => {
    const out = [];
    for (const x of Array.isArray(v) ? v : []) {
      if (!meter.spend(CELL_WORK)) break;
      if (isObject(x)) out.push(x);
    }
    return out;
  };
  const entries = (v) => {
    const out = [];
    if (!isObject(v)) return out;
    for (const key in v) {
      if (!meter.spend(CELL_WORK)) break;
      out.push([key, v[key]]);
    }
    return out;
  };
  // has and missing in words: "has header x-beta = 1; missing cookie session".
  const conditions = (rule) =>
    cell(
      [['has', rule.has], ['missing', rule.missing]]
        .flatMap(([word, list]) => items(list).map((c) => `${word} ${str(c.type)}${c.key !== undefined ? ` ${str(c.key)}` : ''}${c.value !== undefined ? ` = ${SECRET.test(str(c.key)) || SECRET_HEADER.test(str(c.key)) ? HIDDEN : str(c.value)}` : ''}`))
        .join('; '),
    );

  const facts = [
    ['framework', cell(cfg.framework === null ? 'none (other)' : cfg.framework)],
    ['build command', code(cfg.buildCommand)],
    ['output directory', code(cfg.outputDirectory)],
    ['clean URLs', typeof cfg.cleanUrls === 'boolean' ? t(cfg.cleanUrls ? 'yes: /about.html is served at /about' : 'no') : []],
    ['trailing slash', typeof cfg.trailingSlash === 'boolean' ? t(cfg.trailingSlash ? 'added: /about redirects to /about/' : 'removed: /about/ redirects to /about') : []],
  ].filter(([, value]) => value.length);
  table(['Setting', 'Value'], facts, ([key, value]) => [t(key), value]);

  const headers = items(cfg.headers);
  if (headers.length && !meter.over) {
    section('Headers');
    blocks.push(para('Every rule whose source matches adds its headers; for the same header a later rule wins.'));
    for (const rule of headers) {
      if (meter.over) break;
      blocks.push({ type: 'paragraph', content: [...t('Source '), ...code(rule.source), ...(rule.has || rule.missing ? [...t(', when it '), ...conditions(rule)] : [])] });
      table(['Header', 'Value'], items(rule.headers), (h) => [code(h.key), SECRET_HEADER.test(str(h.key)) || SECRET.test(str(h.key)) ? t(HIDDEN) : cell(h.value)]);
    }
  }

  const redirects = items(cfg.redirects);
  if (redirects.length && !meter.over) {
    section('Redirects');
    blocks.push(para('Tried in this order, before rewrites; the first that matches wins.'));
    const status = (r) => {
      const n = Number.isInteger(r.statusCode) ? r.statusCode : r.permanent === false ? 307 : 308;
      return `${numberText(n)} ${{ 301: 'moved permanently', 302: 'found', 303: 'see other', 307: 'temporary', 308: 'permanent' }[n] ?? ''}`.trim();
    };
    table(['Source', 'Destination', 'Status', 'Conditions'], redirects, (r) => [code(r.source), target(r.destination), t(status(r)), conditions(r)]);
  }

  const rewrites = items(cfg.rewrites);
  if (rewrites.length && !meter.over) {
    section('Rewrites');
    blocks.push(para("Tried in this order, after redirects and the deployment's own files; the first that matches wins."));
    table(['Source', 'Destination', 'Conditions'], rewrites, (r) => [code(r.source), target(r.destination), conditions(r)]);
  }

  const functions = entries(cfg.functions);
  if (functions.length && !meter.over) {
    section('Functions');
    table(['Files', 'Runtime', 'Memory', 'Max duration'], functions, ([glob, f]) => {
      const fn = isObject(f) ? f : {};
      return [code(glob), cell(fn.runtime ?? 'default'), cell(typeof fn.memory === 'number' ? `${numberText(fn.memory)} MB` : 'default'), cell(typeof fn.maxDuration === 'number' ? `${numberText(fn.maxDuration)} s` : 'default')];
    });
  }

  const crons = items(cfg.crons);
  if (crons.length && !meter.over) {
    section('Crons');
    table(['Path', 'Schedule', 'In words'], crons, (c) => {
      const parts = str(c.schedule).trim().split(/\s+/);
      const read = parts.length === 5 && str(c.schedule).length <= 200 ? describe(parts, meter) : { bad: 'not a five-field schedule' };
      return [code(c.path), code(c.schedule), cell(read ? (read.words ?? `not read: ${read.bad}`) : '')];
    });
  }

  const env = [...entries(cfg.env).map(([k]) => [k, 'env']), ...entries(isObject(cfg.build) ? cfg.build.env : null).map(([k]) => [k, 'build.env'])];
  if (env.length && !meter.over) {
    section('Environment');
    table(['Name', 'Set in', 'Value'], env, ([name, where]) => [code(name), t(where), t(HIDDEN)]);
  }

  const other = entries(cfg)
    .map(([k]) => k)
    .filter((k) => !/^(?:\$schema|framework|buildCommand|outputDirectory|cleanUrls|trailingSlash|headers|redirects|rewrites|functions|crons|env|build)$/.test(k));
  if (other.length && !meter.over) blocks.push(para(`Other settings, not read: ${words(other.join(', '))}`));

  const notices = [];
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ title, blocks }), notices };
}
