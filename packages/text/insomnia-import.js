// SPDX-License-Identifier: Apache-2.0
// fromInsomnia: an Insomnia v4 export (JSON: _type "export", __export_format 4) as an API usage doc.
//   workspace      its name the doc's title (more than one: a heading each), its description (Markdown) first
//   request_group  a heading, nested by parentId, at most six levels deep, with its description
//   request        a heading under its group: its description, an api-endpoint block (method, url with its
//                  {{ tags }} kept as text), Parameters and Headers tables, the body (form fields as a table,
//                  else code by its content type) and its authentication by type only
//   environment    under Environments: a table each, the base one first, nested values as dotted names
// Cookie jars, API specs and tests are left out; nothing is sent, run or evaluated, and no named file is read.
// A value is shown as (hidden) when its name is Authorization or Cookie or holds KEY, TOKEN, SECRET, PASSWORD
// or AUTH (a string value in a JSON body or GraphQL variables too), and every value of a private environment
// is. A group or request whose parentId chain is a cycle is left out with a notice. All the work is drawn
// from the import's work meter (import-work.js); where it runs out the rest is left out, said in a last
// paragraph and the budget notice.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';

/** The work of one resource over its words. */
export const ITEM_WORK = 256;
/** The most rows in one table. */
export const MAX_ROWS = 500;
/** The most parts in an environment value's dotted name. */
export const NAME_PARTS = 6;
/** The notice for groups and requests left out because their parentId chain is a cycle. */
export const PARENT_CYCLE = 'insomnia_parent_cycle';
/** What a secret value is shown as. */
export const HIDDEN = '(hidden)';
const TOP_HEADING = 6;
const NESTED = '(nested more than six names deep, not shown)';
const CUT = "The rest of this export was not read: the import's work budget ran out.";
const SECRET = /key|token|secret|password|auth|^cookie$/i;
const LANGS = [['json', 'json'], ['graphql', 'graphql'], ['xml', 'xml'], ['yaml', 'yaml'], ['html', 'html']];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not an Insomnia export: ${message}` } });

/** True when a name marks its value as secret. */
export const isSecret = (name) => SECRET.test(str(name));

/**
 * JSON text with each string value whose key marks it as secret shown as "(hidden)", the rest as written. One
 * pass over the text (its caller has charged its length): a string right after a string key and a colon is a
 * value; any other character but white space ends the key.
 */
export function hideJson(text) {
  const s = str(text);
  let out = '';
  let last = 0;
  let key = null;
  let name = null;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 34) {
      let j = i + 1;
      while (j < s.length && s.charCodeAt(j) !== 34) j += s.charCodeAt(j) === 92 ? 2 : 1;
      if (name !== null && isSecret(name)) {
        out += `${s.slice(last, i)}"${HIDDEN}"`;
        last = Math.min(j + 1, s.length);
      }
      key = name === null ? s.slice(i + 1, j) : null;
      name = null;
      i = j;
    } else if (c === 58 && key !== null) [name, key] = [key, null];
    else if (c !== 32 && c !== 9 && c !== 10 && c !== 13) [name, key] = [null, null];
  }
  return out + s.slice(last);
}

/** True when the first 4 kB of `text` are a JSON object whose top-level _type is "export" and __export_format is 4. */
export function insomniaRoot(text) {
  const s = str(text).slice(0, 4096);
  if (!/^﻿?\s*\{/.test(s)) return false;
  let depth = 0;
  const seen = new Set();
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:\s*(?:"export"|4(?![\d.eE])))?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[2] && (m[1] === '_type' ? m[2].includes('"') : m[1] === '__export_format' && !m[2].includes('"'))) seen.add(m[1]);
    if (seen.size === 2) return true;
  }
  return false;
}

/**
 * An Insomnia v4 export (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when no
 * workspace names one. Text that is not JSON, or not an object with _type "export" and __export_format 4,
 * gives { doc: null, notices: [], failure }. `limits` are readMarkdown's, or the import's meter. Never
 * throws, reads no file and fetches nothing.
 */
export function fromInsomnia(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^﻿/, '');
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) return { doc: importMeta({ ...(title ? { title } : {}), blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  let data;
  try {
    data = JSON.parse(src);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(data) || data._type !== 'export' || data.__export_format !== 4) return fail('it needs _type "export" and __export_format 4');

  const blocks = [];
  const notices = [];
  const cut = () => meter.over;
  const words = (v) => (meter.spend(str(v).length) ? str(v).replace(/\s+/g, ' ').trim() : '');
  const cell = (v) => {
    const w = words(v);
    return w ? t(w) : [];
  };
  const heading = (level, value) => blocks.push({ type: 'heading', level: Math.min(level, TOP_HEADING), content: t(value) });

  function markdown(text) {
    if (!str(text).trim() || cut()) return;
    const read = readMarkdown(str(text), meter);
    const at = blocks.length;
    for (const x of read.notices) notices.push(typeof x.path === 'string' ? { ...x, path: x.path.replace(/^\/blocks\/(\d+)/, (_, i) => `/blocks/${Number(i) + at}`) } : x);
    for (const b of read.blocks) blocks.push(b);
  }

  function table(head, rows) {
    if (rows.length && meter.spend((rows.length + 1) * head.length * CELL_WORK)) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows });
  }

  // Name and value pairs ({ name, value, disabled }) as a table, secret values hidden.
  function pairs(head, list, valueOf = (p) => p.value) {
    const rows = [];
    for (const p of Array.isArray(list) ? list : []) {
      if (rows.length === MAX_ROWS || !meter.spend(2 * CELL_WORK)) break;
      if (!isObject(p) || !str(p.name)) continue;
      rows.push([cell(`${p.name}${p.disabled === true ? ' (disabled)' : ''}`), cell(isSecret(p.name) ? HIDDEN : valueOf(p))]);
    }
    table(head, rows);
  }

  function body(b) {
    if (!isObject(b) || !meter.spend(ITEM_WORK)) return;
    const type = str(b.mimeType).toLowerCase();
    if (Array.isArray(b.params) && /form/.test(type)) {
      blocks.push(para(`Body: ${words(type)}`));
      return pairs(['Field', 'Value'], b.params, (p) => (p.type === 'file' ? `file ${str(p.fileName)} (not read)` : str(p.value)));
    }
    if (str(b.fileName)) return void blocks.push(para(`Body: the file ${words(b.fileName)} (not read)`));
    const value = str(b.text);
    if (!value || !meter.spend(value.length)) return;
    if (type.includes('graphql')) {
      let q;
      try {
        q = JSON.parse(value);
      } catch {}
      if (isObject(q) && typeof q.query === 'string') {
        blocks.push(para('Body: GraphQL'), { type: 'code', value: q.query, lang: 'graphql' });
        let vars = '';
        try {
          vars = isObject(q.variables) && Object.keys(q.variables).length ? hideJson(JSON.stringify(q.variables, null, 2)) : '';
        } catch {}
        if (vars && meter.spend(vars.length)) blocks.push(para('Variables:'), { type: 'code', value: vars, lang: 'json' });
        return;
      }
    }
    const lang = LANGS.find(([part]) => type.includes(part))?.[1];
    blocks.push(para(`Body${type ? `: ${words(type)}` : ''}`), { type: 'code', value: lang === 'json' ? hideJson(value) : value, ...(lang ? { lang } : {}) });
  }

  function request(r, level) {
    const method = words(r.method).toUpperCase() || 'GET';
    const url = str(r.url).replace(/([?&])([^=&#]*)=([^&#]*)/g, (all, sep, name) => (isSecret(name) ? `${sep}${name}=${HIDDEN}` : all));
    heading(level, words(r.name) || `${method} ${words(url)}`);
    markdown(r.description);
    blocks.push({ type: 'api-endpoint', method, path: words(url) });
    pairs(['Parameter', 'Value'], r.parameters);
    pairs(['Header', 'Value'], r.headers);
    body(r.body);
    const auth = isObject(r.authentication) ? words(r.authentication.type) : '';
    if (auth && auth !== 'none') blocks.push(para(`Authentication: ${auth}${r.authentication.disabled === true ? ' (disabled)' : ''}`));
  }

  // An environment's data as rows: nested values as dotted names, at most NAME_PARTS parts and MAX_ROWS rows.
  function environment(env, base) {
    const rows = [];
    const stack = Object.entries(isObject(env.data) ? env.data : {}).reverse().map(([k, v]) => [k, v, 1]);
    while (stack.length && rows.length < MAX_ROWS && meter.spend(2 * CELL_WORK)) {
      const [name, value, parts] = stack.pop();
      const open = value !== null && typeof value === 'object' && parts < NAME_PARTS && !isSecret(name) && env.isPrivate !== true;
      if (open && meter.spend(Object.keys(value).length)) for (const [k, v] of Object.entries(value).reverse()) stack.push([`${name}.${k}`, v, parts + 1]);
      else if (!open) {
        const shown = isSecret(name) || env.isPrivate === true ? HIDDEN : value !== null && typeof value === 'object' ? NESTED : typeof value === 'string' ? value : JSON.stringify(value) ?? '';
        rows.push([cell(name), cell(shown)]);
      }
    }
    blocks.push(para(`${words(env.name) || 'Environment'}${base ? ` (over ${words(base.name) || 'the base environment'})` : ''}${env.isPrivate === true ? ', private' : ''}`));
    table(['Name', 'Value'], rows);
  }

  // Every resource by its parentId, each list in metaSortKey order (file order where it has none).
  const kids = new Map();
  const ids = new Map();
  const workspaces = [];
  const items = [];
  const envs = [];
  for (const r of Array.isArray(data.resources) ? data.resources : []) {
    if (!meter.spend(ITEM_WORK / 8)) break;
    if (!isObject(r) || typeof r._type !== 'string') continue;
    if (r._type === 'workspace') workspaces.push(r);
    else if (r._type === 'request' || r._type === 'request_group') items.push(r);
    else if (r._type === 'environment') envs.push(r);
    else continue;
    if (typeof r._id === 'string') ids.set(r._id, r);
    if (!kids.has(r.parentId)) kids.set(r.parentId, []);
    kids.get(r.parentId).push(r);
  }
  const key = (r) => (typeof r.metaSortKey === 'number' ? r.metaSortKey : 0);
  const count = items.length + envs.length + workspaces.length;
  if (meter.spend(count * Math.ceil(Math.log2(count + 2)))) for (const list of kids.values()) list.sort((a, b) => key(a) - key(b));
  // The resources under `id` of one of `types`, charged by all under it first.
  const childrenOf = (id, types) => {
    const list = kids.get(id) ?? [];
    return meter.spend(list.length) ? list.filter((r) => types.includes(r._type)) : [];
  };

  const placed = new Set();
  function tree(top, level) {
    const stack = [];
    for (let i = top.length - 1; i >= 0; i--) stack.push([top[i], level]);
    while (stack.length && !cut() && meter.spend(ITEM_WORK)) {
      const [r, at] = stack.pop();
      if (placed.has(r)) continue;
      placed.add(r);
      if (r._type === 'request') {
        request(r, at);
        continue;
      }
      heading(at, words(r.name) || 'Folder');
      markdown(r.description);
      const inner = childrenOf(r._id, ['request', 'request_group']);
      for (let i = inner.length - 1; i >= 0; i--) stack.push([inner[i], at + 1]);
    }
  }

  // Groups and requests under a workspace sit at its top; those whose parent is not in the file, after them.
  const name = words(workspaces[0]?.name);
  const many = workspaces.length > 1;
  if (!many) markdown(workspaces[0]?.description);
  for (const w of workspaces) {
    if (cut()) break;
    if (many) {
      heading(1, words(w.name) || 'Workspace');
      markdown(w.description);
    }
    tree(childrenOf(w._id, ['request', 'request_group']), many ? 2 : 1);
  }
  const orphans = [];
  const homes = ['workspace', 'request_group'];
  for (const r of items) if (meter.spend(1) && !homes.includes(ids.get(r.parentId)?._type)) orphans.push(r);
  tree(orphans, many ? 2 : 1);

  // Base environments (whose parent is no environment), each followed by its sub-environments.
  const shown = [];
  for (const base of envs) {
    if (!meter.spend(ITEM_WORK)) break;
    if (ids.get(base.parentId)?._type === 'environment') continue;
    shown.push([base, null]);
    for (const sub of childrenOf(base._id, ['environment'])) shown.push([sub, base]);
  }
  if (shown.length && !cut()) heading(1, 'Environments');
  for (const [env, base] of shown) {
    if (cut()) break;
    environment(env, base);
  }

  let lost = 0;
  for (const r of items) if (meter.spend(1) && !placed.has(r)) lost++;
  if (lost && !cut()) notices.push({ code: PARENT_CYCLE, path: `/blocks/${blocks.length}`, count: lost, fix: 'each group or request whose parentId chain loops back on itself is left out: point its parentId at the workspace or a folder' });
  if (cut()) {
    blocks.push(para(CUT));
    if (!notices.some((x) => x.code === meter.limits.notice && x.rule === 'budget')) notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ ...(name ? { title: name } : title ? { title } : {}), blocks }), notices };
}
