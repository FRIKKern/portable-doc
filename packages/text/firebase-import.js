// SPDX-License-Identifier: Apache-2.0
// fromFirebase: a firebase.json (JSON, comments and trailing commas allowed) as a hosting and services doc.
//   title          the file's name
//   Hosting        per site (an array of them, or one), a heading by its site or target, a facts table (public,
//                  cleanUrls, trailingSlash, ignore), then Redirects, Rewrites (a destination, a function or a
//                  Cloud Run service) and Headers as tables in file order, as Hosting matches them: first wins
//   Functions      a table of source, codebase, runtime and predeploy commands as code (never run)
//   Rules and indexes   the files Firestore, Realtime Database, Storage and Remote Config name, never read
//   Emulators      a table of service and port
// Hidden: a Set-Cookie header's value, a value whose name holds KEY, TOKEN, SECRET or PASSWORD, and a URL's
// user and password (composer-import.js hideSecrets). Text only: the Firebase CLI never runs, nothing is
// deployed or fetched and no file is read. All the work is drawn from the import's work meter
// (import-work.js); where it runs out the rest is left out, said in a last paragraph and the budget notice.

import { hideSecrets } from './composer-import.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { safeUrl } from './util.js';

const ROOT_BYTES = 16_384;
const KEYS = new Set(['$schema', 'hosting', 'functions', 'firestore', 'database', 'storage', 'emulators', 'remoteconfig', 'extensions', 'dataconnect', 'apphosting']);
const SERVICES = ['hosting', 'functions', 'firestore', 'database', 'storage', 'emulators'];
const SECRET = /KEY|TOKEN|SECRET|PASSWORD/i;
const HIDDEN = '(hidden)';
const CUT = "The rest of this firebase.json was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });

/** `s` with its // and /* *\/ comments and its trailing commas left out, strings kept as written: one pass. */
export function stripJsonc(s) {
  const parts = [];
  let from = 0;
  let comma = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') continue;
    if (c === '/' && (s[i + 1] === '/' || s[i + 1] === '*')) {
      const line = s[i + 1] === '/';
      const end = line ? s.indexOf('\n', i) : s.indexOf('*/', i + 2);
      parts.push(s.slice(from, i), ' ');
      from = end === -1 ? s.length : line ? end : end + 2;
      i = from - 1;
      continue;
    }
    if (comma && c !== '}' && c !== ']') parts.push(',');
    comma = false;
    if (c === ',') {
      parts.push(s.slice(from, i));
      from = i + 1;
      comma = true;
    } else if (c === '"') for (i++; i < s.length && s[i] !== '"'; i++) if (s[i] === '\\') i++;
  }
  parts.push(comma ? ',' : '', s.slice(from));
  return parts.join('');
}

/** True when the first 16 kB of `text` are a JSON object whose keys are all firebase.json's and one names a service. */
export function firebaseRoot(text) {
  const s = str(text).slice(0, ROOT_BYTES);
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  const keys = [];
  let depth = 0;
  for (const m of stripJsonc(s).matchAll(/"((?:[^"\\]|\\.)*)"\s*(:)?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[2]) keys.push(m[1]);
  }
  return keys.length > 0 && keys.every((key) => KEYS.has(key)) && keys.some((key) => SERVICES.includes(key));
}

/**
 * A firebase.json as { doc, notices }, by the rules above; `title` the doc's title (the file's name). Text that is
 * not JSON, or not an object, gives { doc: null, notices: [], failure }. Never throws, reads no file, runs nothing.
 */
export function fromFirebase(text, limits, { title = 'firebase.json' } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^\uFEFF/, '');
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) return { doc: importMeta({ title, blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  let fb;
  try {
    fb = JSON.parse(stripJsonc(src));
  } catch {
    fb = null;
  }
  if (!isObject(fb)) return { doc: null, notices: [], failure: { kind: 'usage', message: 'not a firebase.json: its text is not a JSON object' } };

  const blocks = [];
  const words = (v) => (meter.spend(str(v).length) ? hideSecrets(str(v).replace(/\s+/g, ' ').trim()) : '');
  const cell = (v) => {
    const w = words(v);
    return w ? t(w) : [];
  };
  const code = (v) => (str(v) && meter.spend(str(v).length) ? [{ type: 'code', value: hideSecrets(str(v)) }] : []);
  const codes = (v) => list(v, 'one').flatMap((x, i) => [...(i ? t(', ') : []), ...code(x)]);
  const flag = (v) => (typeof v === 'boolean' ? t(v ? 'true' : 'false') : []);
  const link = (v) => {
    const shown = words(v);
    const href = shown === str(v).trim() && /^https?:/i.test(shown) ? safeUrl(shown) : null;
    return href ? [{ type: 'link', href, children: t(shown) }] : code(v);
  };
  const where = (name, region) => [...code(name), ...(str(region) ? t(` (${words(region)})`) : [])];
  const heading = (level, value) => {
    if (!meter.over) blocks.push({ type: 'heading', level, content: t(value) });
  };
  // A table: each row's cells charged before it is made; none when no row is.
  const table = (head, rows, row) => {
    const out = [];
    for (const r of rows) {
      if (!meter.spend(head.length * CELL_WORK)) break;
      out.push(row(r));
    }
    if (out.length) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: out });
  };
  // An array's items; with `one`, a value that is no array is one item; with `pairs`, an object's [key, value]
  // entries. Each charged before it is taken.
  function list(v, how = '') {
    const out = [];
    if (Array.isArray(v)) for (let i = 0; i < v.length && meter.spend(CELL_WORK); i++) out.push(v[i]);
    else if (how === 'pairs' && isObject(v)) {
      for (const key in v) {
        if (!meter.spend(CELL_WORK)) break;
        out.push([key, v[key]]);
      }
    } else if (how === 'one' && v !== undefined && v !== null && meter.spend(CELL_WORK)) out.push(v);
    return out;
  }
  const source = (r) => (r.regex !== undefined ? [...code(r.regex), ...t(' (regex)')] : code(r.source ?? r.glob));

  for (const site of list(fb.hosting, 'one').filter(isObject)) {
    const name = str(site.site) || str(site.target);
    heading(2, name ? `Hosting: ${words(name)}` : 'Hosting');
    const facts = [['public', code(site.public)], ['cleanUrls', flag(site.cleanUrls)], ['trailingSlash', flag(site.trailingSlash)], ['ignore', codes(site.ignore)]].filter(([, v]) => v.length);
    table(['Field', 'Value'], facts, ([key, value]) => [t(key), value]);
    const redirects = list(site.redirects).filter(isObject);
    if (redirects.length) heading(3, 'Redirects');
    table(['Source', 'Destination', 'Status'], redirects, (r) => [source(r), link(r.destination), t(numberText(r.type) || words(r.type) || '301')]);
    const rewrites = list(site.rewrites).filter(isObject);
    if (rewrites.length) heading(3, 'Rewrites');
    table(['Source', 'Goes to', 'Target'], rewrites, (r) => {
      const fn = isObject(r.function) ? r.function : { functionId: r.function };
      if (r.destination !== undefined) return [source(r), t('destination'), link(r.destination)];
      if (r.function !== undefined) return [source(r), t('function'), where(fn.functionId, fn.region)];
      if (isObject(r.run)) return [source(r), t('Cloud Run service'), where(r.run.serviceId, r.run.region)];
      return [source(r), t(r.dynamicLinks ? 'Dynamic Links' : '(unknown)'), []];
    });
    const headers = list(site.headers).filter(isObject).flatMap((r) => list(r.headers).filter(isObject).map((h) => [r, h]));
    if (headers.length) heading(3, 'Headers');
    table(['Source', 'Header', 'Value'], headers, ([r, h]) => [source(r), code(h.key), /^set-cookie$/i.test(str(h.key)) || SECRET.test(str(h.key)) ? t(HIDDEN) : code(h.value)]);
  }

  const functions = list(fb.functions, 'one').filter(isObject);
  if (functions.length) heading(2, 'Functions');
  table(['Source', 'Codebase', 'Runtime', 'Predeploy'], functions, (f) => [code(f.source), cell(f.codebase), cell(f.runtime), codes(f.predeploy)]);

  const named = [];
  for (const [key, label, of] of [['firestore', 'Firestore', 'database'], ['database', 'Realtime Database', 'instance'], ['storage', 'Storage', 'bucket'], ['remoteconfig', 'Remote Config', '']]) {
    for (const s of list(fb[key], 'one').filter(isObject)) {
      for (const kind of ['rules', 'indexes', 'template']) if (str(s[kind])) named.push([label, str(s[of]) || str(s.target), kind, s[kind]]);
    }
  }
  if (named.length) heading(2, 'Rules and indexes');
  table(['Service', 'Target', 'Kind', 'File'], named, ([label, target, kind, file]) => [t(label), cell(target), t(kind), code(file)]);
  if (named.length && !meter.over) blocks.push(para('Each file is named only: none was read.'));

  const emulators = list(fb.emulators, 'pairs').filter(([, v]) => isObject(v));
  if (emulators.length) heading(2, 'Emulators');
  table(['Service', 'Port'], emulators, ([key, e]) => [cell(key), t(numberText(e.port) || words(e.port) || '(default)')]);

  const notices = [];
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ title, blocks }), notices };
}
