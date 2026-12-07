// SPDX-License-Identifier: Apache-2.0
// fromFirebase: a firebase.json (JSON with comments and trailing commas) as a hosting and services doc, titled by
// its file name:
//   Hosting        per site (or target) a heading, a facts table (public, cleanUrls, trailingSlash, ignore) and
//                  Redirects, Rewrites (to a path, a function or a Cloud Run service) and Headers tables in file
//                  order, under a line saying the first match wins; a Set-Cookie or secret-named header (hidden)
//   Functions      a table of each source, codebase, runtime and predeploy commands as code, never run
//   Rules and indexes  each rules, indexes or template file named, never read
//   Emulators      a table of each service and its port
//   Other settings their names only
// Hidden: a URL's user and password, and a value whose name holds KEY, TOKEN, SECRET or PASSWORD (composer-import's
// hideSecrets). Text only: the Firebase CLI never runs, nothing is deployed and no file it names is read. All the work
// is drawn from the import's work meter (import-work.js); where it runs out the rest is left out, said in a last
// paragraph and the budget notice.

import { hideSecrets } from './composer-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { stripJsonc } from './renovate-import.js';
import { safeUrl } from './util.js';

const ROOT_BYTES = 16_384;
// Work charged per emitted block or list/rule item (8 table cells, matching sibling importers).
const BLOCK_WORK = 8 * CELL_WORK;
const ITEM_WORK = 8 * CELL_WORK;
const SPACE = new Set([' ', '\t', '\n', '\r']);
// The top-level keys of a firebase.json; a .json is one only when every top key is one of these and a service is there.
const KEYS = new Set(['$schema', 'hosting', 'functions', 'firestore', 'database', 'storage', 'emulators', 'remoteconfig', 'extensions', 'dataconnect', 'apphosting']);
const SERVICES = ['hosting', 'functions', 'firestore', 'database', 'storage', 'emulators'];
const SHOWN = ['$schema', 'hosting', 'functions', 'firestore', 'database', 'storage', 'emulators', 'remoteconfig'];
const SECRET = /KEY|TOKEN|SECRET|PASSWORD|COOKIE|AUTHORIZATION|(?:^|[_-])AUTH(?:$|[_-])/i;
const HIDDEN = '(hidden)';
const CUT = "The rest of this firebase.json was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not a firebase.json: ${message}` } });

function countLines(s) {
  let n = 1;
  for (let i = s.indexOf('\n'); i !== -1; i = s.indexOf('\n', i + 1)) n++;
  return n;
}

/** True when the first 16 kB of `text` hold a complete JSON(C) object whose top keys are all firebase.json keys, hosting, functions, firestore, database, storage or emulators among them. */
export function firebaseRoot(text) {
  const s = stripJsonc(str(text).slice(0, ROOT_BYTES));
  if (s === null || !/^\uFEFF?\s*\{/.test(s)) return false;
  const stack = [];
  let closed = false;
  let service = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (closed) {
      if (!SPACE.has(c)) return false;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') j += s[j] === '\\' ? 2 : 1;
      if (j >= s.length) return false;
      if (stack.length === 1) {
        let k = j + 1;
        while (k < s.length && SPACE.has(s[k])) k++;
        if (s[k] === ':') {
          const key = s.slice(i + 1, j);
          if (!KEYS.has(key)) return false;
          service ||= SERVICES.includes(key);
        }
      }
      i = j;
    } else if (c === '{') {
      stack.push('}');
    } else if (c === '[') {
      if (!stack.length) return false;
      stack.push(']');
    } else if (c === '}' || c === ']') {
      if (stack.pop() !== c) return false;
      if (!stack.length) closed = true;
    }
  }
  return closed && service;
}

/**
 * A firebase.json (JSON text, comments and trailing commas allowed) as { doc, notices }, by the rules above; `title`
 * the doc's title (its file name). Text that is not JSON, or not an object, gives { doc: null, notices: [], failure }.
 * `limits` are the import's limits or its meter. Never throws, reads no file, runs nothing and fetches nothing.
 */
export function fromFirebase(text, limits, { title = 'firebase.json' } = {}) {
  const meter = meterFor(limits);
  const raw = str(text);
  const src = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const lines = () => countLines(src);
  if (!meter.spend(src.length)) return { doc: importMeta({ title, blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  const body = stripJsonc(src);
  if (body === null) return fail('a /* comment is never closed');
  let cfg;
  try {
    cfg = JSON.parse(body);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(cfg)) return fail('its root is not an object');

  const blocks = [];
  const plain = (v) => (typeof v === 'boolean' ? (v ? 'yes' : 'no') : typeof v === 'number' ? numberText(v) : str(v));
  const words = (v) => {
    const s = plain(v);
    return s && meter.spend(s.length) ? hideSecrets(s.replace(/\s+/g, ' ').trim()) : '';
  };
  const cell = (v) => {
    const w = words(v);
    return w ? t(w) : [];
  };
  const code = (s) => (s && meter.spend(s.length) ? [{ type: 'code', value: hideSecrets(s, { code: true }) }] : []);
  const codes = (list) => {
    const out = [];
    for (const s of list) {
      if (meter.over) break;
      if (!s) continue;
      if (!meter.spend(ITEM_WORK)) break;
      const item = code(s);
      if (!item.length) break;
      if (out.length) out.push({ type: 'text', value: ', ' });
      for (const node of item) out.push(node);
    }
    return out;
  };
  // A value that may be one or many: its items, the list charged before it is read.
  const many = (v) => (meter.over || v === undefined ? [] : Array.isArray(v) ? (meter.spend(v.length) ? v : []) : [v]);
  const strings = (v) => many(v).filter((x) => typeof x === 'string');
  const table = (head, rows, row) => {
    const out = [];
    for (const r of rows) {
      if (!meter.spend(ITEM_WORK + head.length * CELL_WORK)) break;
      out.push(row(r));
    }
    if (out.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: out });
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
  const heading = (level, value) => meter.spend(BLOCK_WORK) && blocks.push({ type: 'heading', level, content: t(value) });
  const match = (rule) => (str(rule.source) ? code(rule.source) : str(rule.regex) ? [...t('regex '), ...code(rule.regex)] : []);
  // A path stays code; an absolute http(s) address that safeUrl keeps is a link.
  const target = (s) => {
    const w = words(s);
    const href = w === s && /^https?:\/\//i.test(s) ? safeUrl(s) : null;
    return href ? [{ type: 'link', href, children: t(w) }] : code(s);
  };
  const where = (region) => {
    const w = words(str(region));
    return w ? t(` (${w})`) : [];
  };

  const sites = many(cfg.hosting).filter(isObject);
  for (let i = 0; i < sites.length; i++) {
    if (!meter.spend(BLOCK_WORK)) break;
    const site = sites[i];
    const name = words(site.site) || words(site.target);
    if (!heading(2, sites.length > 1 || name ? `Hosting: ${name || `site ${numberText(i + 1)}`}` : 'Hosting')) break;
    const facts = [
      ['public', code(str(site.public))],
      ['cleanUrls', typeof site.cleanUrls === 'boolean' ? cell(site.cleanUrls) : []],
      ['trailingSlash', typeof site.trailingSlash === 'boolean' ? cell(site.trailingSlash) : []],
      ['ignore', codes(strings(site.ignore))],
    ].filter(([, value]) => value.length);
    table(['Setting', 'Value'], facts, ([key, value]) => [t(key), value]);
    const redirects = many(site.redirects).filter(isObject);
    const rewrites = many(site.rewrites).filter(isObject);
    if ((redirects.length || rewrites.length) && !meter.over) blocks.push(para('Redirects are checked before rewrites, each in this order: the first rule that matches a request wins.'));
    if (redirects.length) heading(3, 'Redirects');
    table(['Source', 'Destination', 'Type'], redirects, (r) => [match(r), target(str(r.destination)), cell(r.type)]);
    if (rewrites.length) heading(3, 'Rewrites');
    table(['Source', 'Goes to'], rewrites, (r) => {
      const fn = isObject(r.function) ? r.function : { functionId: r.function, region: r.region };
      const run = isObject(r.run) ? r.run : null;
      const to = str(r.destination) ? target(r.destination)
        : str(fn.functionId) ? [...t('function '), ...code(fn.functionId), ...where(fn.region)]
        : run && str(run.serviceId) ? [...t('Cloud Run service '), ...code(run.serviceId), ...where(run.region)]
        : r.dynamicLinks === true ? t('Dynamic Links') : [];
      return [match(r), to];
    });
    const headers = many(site.headers).filter(isObject);
    if (headers.length) heading(3, 'Headers');
    table(['Source', 'Headers'], headers, (h) => {
      const pairs = many(h.headers).filter((p) => isObject(p) && str(p.key));
      const out = [];
      for (const p of pairs) {
        if (meter.over) break;
        if (!meter.spend(ITEM_WORK)) break;
        // A hidden value is never read, so the pair is written as is rather than through hideSecrets.
        const item = !SECRET.test(p.key)
          ? code(`${p.key}: ${plain(p.value)}`)
          : meter.spend(p.key.length) ? [{ type: 'code', value: `${hideSecrets(p.key, { code: true })}: ${HIDDEN}` }] : [];
        if (!item.length) break;
        if (out.length) out.push({ type: 'text', value: '; ' });
        for (const node of item) out.push(node);
      }
      return [match(h), out];
    });
  }

  const fns = many(cfg.functions).filter(isObject);
  if (fns.length && !meter.over && heading(2, 'Functions')) {
    blocks.push(para('Predeploy commands are shown as written, never run.'));
    table(['Source', 'Codebase', 'Runtime', 'Predeploy'], fns, (f) => [code(str(f.source)), cell(f.codebase), cell(f.runtime), codes(strings(f.predeploy))]);
  }

  const files = [];
  const named = (what, v, file) => {
    for (const item of many(v).filter(isObject)) {
      if (meter.over) break;
      if (!str(item[file])) continue;
      if (!meter.spend(ITEM_WORK)) break;
      const label = words(item.target) || words(item.instance) || words(item.bucket) || words(item.database);
      const path = code(item[file]);
      if (!path.length) break;
      files.push({ content: [...t(`${what}${label ? ` (${label})` : ''}: `), ...path] });
    }
  };
  named('Firestore rules', cfg.firestore, 'rules');
  named('Firestore indexes', cfg.firestore, 'indexes');
  named('Realtime Database rules', cfg.database, 'rules');
  named('Storage rules', cfg.storage, 'rules');
  named('Remote Config template', cfg.remoteconfig, 'template');
  if (files.length) {
    blocks.push({ type: 'heading', level: 2, content: t('Rules and indexes') });
    blocks.push(para('These files are named here, never read.'));
    blocks.push({ type: 'list', ordered: false, items: files });
  }

  const emulators = entries(cfg.emulators).filter(([, v]) => isObject(v));
  if (emulators.length && !meter.over && heading(2, 'Emulators')) {
    table(['Service', 'Port'], emulators, ([service, v]) => [cell(service), cell(typeof v.port === 'number' || typeof v.port === 'string' ? v.port : '')]);
  }

  const other = entries(cfg).map(([k]) => k).filter((k) => !SHOWN.includes(k));
  if (other.length && !meter.over) {
    const names = words(other.join(', '));
    if (names) blocks.push(para(`Other settings: ${names}`));
  }

  const notices = [];
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ title, blocks }), notices };
}
