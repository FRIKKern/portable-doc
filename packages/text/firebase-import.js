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
import { maskedDoc } from './import-mask.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, IMPORT_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText } from './number-text.js';
import { stripJsonc } from './renovate-import.js';
import { safeUrl } from './util.js';

// Work charged per emitted block or list/rule item (8 table cells, matching sibling importers).
const BLOCK_WORK = 8 * CELL_WORK;
const ITEM_WORK = 8 * CELL_WORK;
// The top-level keys of a firebase.json; a .json is one only when every top key is one of these and a service is there.
const KEYS = new Set(['$schema', 'hosting', 'functions', 'firestore', 'database', 'storage', 'emulators', 'remoteconfig', 'extensions', 'dataconnect', 'apphosting']);
let MAX_KEY_LEN = 0;
for (const k of KEYS) MAX_KEY_LEN = Math.max(MAX_KEY_LEN, k.length);
const MAX_ESCAPED_KEY_LEN = Math.max(128, MAX_KEY_LEN * 6);
const SERVICES = new Set(['hosting', 'functions', 'firestore', 'database', 'storage', 'emulators']);
const SHOWN = ['$schema', 'hosting', 'functions', 'firestore', 'database', 'storage', 'emulators', 'remoteconfig'];
// (hidden): a name that is an address whose password was hidden may have held one of these words.
const SECRET = /KEY|TOKEN|SECRET|PASSWORD|COOKIE|AUTHORIZATION|(?:^|[_-])AUTH(?:$|[_-])|\(hidden\)/i;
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

// Skip JSON whitespace and JSONC // or /* ... */ comments inline without copying; -1 on an unclosed /* comment.
function skipSpaceAndComments(s, i, len) {
  while (i < len) {
    const ch = s.charCodeAt(i);
    if (ch === 32 || ch === 9 || ch === 10 || ch === 13) {
      i++;
    } else if (ch === 47) {
      const next = s.charCodeAt(i + 1);
      if (next === 47) {
        const nl = s.indexOf('\n', i + 2);
        i = nl === -1 ? len : nl + 1;
      } else if (next === 42) {
        const end = s.indexOf('*/', i + 2);
        if (end === -1) return -1;
        i = end + 2;
      } else {
        return i;
      }
    } else {
      return i;
    }
  }
  return i;
}

const isHex = (ch) => (ch >= 48 && ch <= 57) || (ch >= 65 && ch <= 70) || (ch >= 97 && ch <= 102);

// End index of a valid JSON string starting at opening quote `i`, or -1 on unterminated string, invalid escape, or raw control char.
function scanString(s, i, len) {
  for (let j = i + 1; j < len; ) {
    const ch = s.charCodeAt(j);
    if (ch === 34) return j;
    if (ch === 92) {
      if (j + 1 >= len) return -1;
      const esc = s.charCodeAt(j + 1);
      if (esc === 34 || esc === 92 || esc === 47 || esc === 98 || esc === 102 || esc === 110 || esc === 114 || esc === 116) {
        j += 2;
      } else if (esc === 117) {
        if (
          j + 5 >= len ||
          !isHex(s.charCodeAt(j + 2)) ||
          !isHex(s.charCodeAt(j + 3)) ||
          !isHex(s.charCodeAt(j + 4)) ||
          !isHex(s.charCodeAt(j + 5))
        ) {
          return -1;
        }
        j += 6;
      } else {
        return -1;
      }
    } else if (ch < 32) {
      return -1;
    } else {
      j += 1;
    }
  }
  return -1;
}

// End index (exclusive) of a valid JSON number (-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?) starting at `i`, or -1 on error.
function scanNumber(s, i, len) {
  let j = i;
  if (j < len && s.charCodeAt(j) === 45) j++;
  if (j >= len) return -1;
  const first = s.charCodeAt(j);
  if (first === 48) {
    j++;
    if (j < len) {
      const next = s.charCodeAt(j);
      if (next >= 48 && next <= 57) return -1;
    }
  } else if (first >= 49 && first <= 57) {
    j++;
    while (j < len) {
      const d = s.charCodeAt(j);
      if (d >= 48 && d <= 57) j++;
      else break;
    }
  } else {
    return -1;
  }
  if (j < len && s.charCodeAt(j) === 46) {
    j++;
    const fracStart = j;
    while (j < len) {
      const d = s.charCodeAt(j);
      if (d >= 48 && d <= 57) j++;
      else break;
    }
    if (j === fracStart) return -1;
  }
  if (j < len) {
    const e = s.charCodeAt(j);
    if (e === 101 || e === 69) {
      j++;
      if (j < len) {
        const sign = s.charCodeAt(j);
        if (sign === 43 || sign === 45) j++;
      }
      const expStart = j;
      while (j < len) {
        const d = s.charCodeAt(j);
        if (d >= 48 && d <= 57) j++;
        else break;
      }
      if (j === expStart) return -1;
    }
  }
  return j;
}

// End index (exclusive) of a valid JSON primitive (string, number, true, false, null) starting at `i`, or -1 on error.
function scanPrimitive(s, i, len) {
  const ch = s.charCodeAt(i);
  if (ch === 34) {
    const end = scanString(s, i, len);
    return end === -1 ? -1 : end + 1;
  }
  if (ch === 116) return s.startsWith('true', i) ? i + 4 : -1;
  if (ch === 102) return s.startsWith('false', i) ? i + 5 : -1;
  if (ch === 110) return s.startsWith('null', i) ? i + 4 : -1;
  if (ch === 45 || (ch >= 48 && ch <= 57)) return scanNumber(s, i, len);
  return -1;
}

const STATE_VALUE = 0;
const STATE_OBJ_KEY = 1;
const STATE_ARR_VAL = 2;
const STATE_AFTER_VAL = 3;

// Validate a nested JSONC object or array starting at `i` ({ or [) in one iterative O(N) pass; returns index after closing bracket or -1.
function scanNested(s, i, len) {
  let low = 0;
  let high = null;
  let depth = 0;
  let state = STATE_VALUE;
  for (;;) {
    i = skipSpaceAndComments(s, i, len);
    if (i < 0 || i >= len) return -1;
    const ch = s.charCodeAt(i);
    if (state === STATE_AFTER_VAL) {
      const d = depth - 1;
      const isArr = d < 32
        ? (low & (1 << d)) !== 0
        : (high[(d - 32) >>> 5] & (1 << ((d - 32) & 31))) !== 0;
      if (ch === 44) {
        i++;
        state = isArr ? STATE_ARR_VAL : STATE_OBJ_KEY;
      } else if (ch === (isArr ? 93 : 125)) {
        depth--;
        i++;
        if (depth === 0) return i;
      } else {
        return -1;
      }
      continue;
    }
    if (state === STATE_OBJ_KEY) {
      if (ch === 125) {
        depth--;
        i++;
        if (depth === 0) return i;
        state = STATE_AFTER_VAL;
        continue;
      }
      if (ch !== 34) return -1;
      const end = scanString(s, i, len);
      if (end === -1) return -1;
      i = skipSpaceAndComments(s, end + 1, len);
      if (i < 0 || i >= len || s.charCodeAt(i) !== 58) return -1;
      i++;
      state = STATE_VALUE;
      continue;
    }
    if (state === STATE_ARR_VAL && ch === 93) {
      depth--;
      i++;
      if (depth === 0) return i;
      state = STATE_AFTER_VAL;
      continue;
    }
    if (ch === 123 || ch === 91) {
      if (depth + 3 > len - i) return -1;
      const isArr = ch === 91;
      if (depth < 32) {
        if (isArr) low |= 1 << depth;
        else low &= ~(1 << depth);
      } else {
        const idx = (depth - 32) >>> 5;
        if (high === null) {
          high = new Uint32Array(16);
        } else if (idx >= high.length) {
          const next = new Uint32Array(high.length * 2);
          next.set(high);
          high = next;
        }
        const bit = 1 << ((depth - 32) & 31);
        if (isArr) high[idx] |= bit;
        else high[idx] &= ~bit;
      }
      depth++;
      i++;
      state = isArr ? STATE_ARR_VAL : STATE_OBJ_KEY;
    } else {
      i = scanPrimitive(s, i, len);
      if (i === -1) return -1;
      state = STATE_AFTER_VAL;
    }
  }
}

/** True when `text` (within the import budget) holds a complete JSON(C) object whose top keys are all firebase.json keys, hosting, functions, firestore, database, storage or emulators among them. */
export function firebaseRoot(text) {
  const s = str(text);
  const len = s.length;
  let i = s.charCodeAt(0) === 0xfeff ? 1 : 0;
  if (len - i === 0 || len - i > IMPORT_WORK.budget) return false;
  i = skipSpaceAndComments(s, i, len);
  if (i < 0 || i >= len || s.charCodeAt(i) !== 123) return false;
  i++;
  let service = false;
  for (;;) {
    i = skipSpaceAndComments(s, i, len);
    if (i < 0 || i >= len) return false;
    const ch = s.charCodeAt(i);
    if (ch === 125) {
      i = skipSpaceAndComments(s, i + 1, len);
      return i === len && service;
    }
    if (ch !== 34) return false;
    const end = scanString(s, i, Math.min(len, i + MAX_ESCAPED_KEY_LEN + 2));
    if (end === -1) return false;
    const rawLen = end - i - 1;
    let hasEscape = false;
    for (let k = i + 1; k < end; k++) {
      if (s.charCodeAt(k) === 92) {
        hasEscape = true;
        break;
      }
    }
    let key;
    if (!hasEscape) {
      if (rawLen > MAX_KEY_LEN) return false;
      key = s.slice(i + 1, end);
    } else {
      try {
        key = JSON.parse(s.slice(i, end + 1));
      } catch {
        return false;
      }
    }
    if (!KEYS.has(key)) return false;
    service ||= SERVICES.has(key);
    i = skipSpaceAndComments(s, end + 1, len);
    if (i < 0 || i >= len || s.charCodeAt(i) !== 58) return false;
    i = skipSpaceAndComments(s, i + 1, len);
    if (i < 0 || i >= len) return false;
    const v = s.charCodeAt(i);
    if (v === 123 || v === 91) {
      i = scanNested(s, i, len);
    } else {
      i = scanPrimitive(s, i, len);
    }
    if (i === -1) return false;
    i = skipSpaceAndComments(s, i, len);
    if (i < 0 || i >= len) return false;
    const sep = s.charCodeAt(i);
    if (sep === 44) i++;
    else if (sep !== 125) return false;
  }
}

/**
 * A firebase.json (JSON text, comments and trailing commas allowed) as { doc, notices }, by the rules above; `title`
 * the doc's title (its file name). Text that is not JSON, or not an object, gives { doc: null, notices: [], failure }.
 * `limits` are the import's limits or its meter. Never throws, reads no file, runs nothing and fetches nothing.
 */
export function fromFirebase(text, limits, options) {
  return maskedDoc(read, text, limits, options, { units: 'escaped' });
}

function read(text, limits, { title = 'firebase.json' } = {}) {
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
    const href = w === s && !s.includes(HIDDEN) && /^https?:\/\//i.test(s) ? safeUrl(s) : null;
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
