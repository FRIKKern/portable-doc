// SPDX-License-Identifier: Apache-2.0
// fromInsomnia: an Insomnia v4 export (JSON: _type "export", __export_format 4, a resources list) as an API usage
// doc. The first workspace's name is the title and its description (Markdown) the intro; each request_group is a
// heading nested by parentId (at most level 6); each request a heading with its description (Markdown), an
// api-endpoint block (method and URL, {{ tags }} kept as text), its parameters and headers as tables, its body
// (text as code by type, a form as a table) and its authentication by type only; then each environment (base,
// then the ones under it) as a table. Always "(hidden)": Authorization, Cookie, and any header, parameter, form
// field, JSON key or variable whose name holds KEY, TOKEN, SECRET, PASSWORD or AUTH. Cookie jars, specs and tests
// are counted, never shown or run; a request or group whose parents lead to no workspace (a parentId cycle) is
// left out with a notice. Every step is drawn from the import's work meter (import-work.js); where it runs out
// the rest is left out, said in a last paragraph and the budget notice. Nothing is sent, run or read besides.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { numberText, stringOf } from './number-text.js';

/** The work of one request or group's heading and endpoint. */
export const ENTRY_WORK = 256;
/** What a secret value is shown as. */
export const HIDDEN = '(hidden)';
/** The notice for requests and groups no workspace holds. */
export const UNREACHED = 'insomnia_unreached';
const SECRET = /KEY|TOKEN|SECRET|PASSWORD|AUTH|^\s*cookie\s*$/i;
const LANG = [[/json|graphql/i, 'json'], [/html/i, 'html'], [/xml/i, 'xml'], [/yaml/i, 'yaml'], [/javascript/i, 'javascript']];
const JSON_PAIR = /"((?:[^"\\]|\\.)*)"(\s*:\s*)("(?:[^"\\]|\\.)*"|-?\d[\d.eE+-]*)/g;
const LEFT_OUT = { cookie_jar: 'cookie jar', api_spec: 'API spec', unit_test_suite: 'test suite', unit_test: 'test' };
const CUT = "The rest of this export was not read: the import's work budget ran out.";

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const list = (v) => (Array.isArray(v) ? v : []);
const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const cell = (v) => (v ? t(v) : []);
const count = (n, word) => `${numberText(n)} ${word}${n === 1 ? '' : 's'}`;
const fail = (message) => ({ doc: null, notices: [], failure: { kind: 'usage', message: `not an Insomnia v4 export: ${message}` } });

/** True when the first 4 kB of `text` are a JSON object whose top level has _type "export" and __export_format 4. */
export function insomniaRoot(text) {
  const s = str(text).slice(0, 4096);
  if (!/^\uFEFF?\s*\{/.test(s)) return false;
  let depth = 0;
  const seen = new Set();
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"(\s*:\s*(?:"export"|4)(?=\s*[,}]))?|[{}[\]]/g)) {
    if (m[0] === '{' || m[0] === '[') depth++;
    else if (m[0] === '}' || m[0] === ']') depth--;
    else if (depth === 1 && m[2] && ((m[1] === '_type' && m[2].includes('"')) || (m[1] === '__export_format' && !m[2].includes('"')))) seen.add(m[1]);
  }
  return seen.size === 2;
}

/**
 * An Insomnia v4 export (JSON text) as { doc, notices }, by the rules above; `title` the doc's title when no
 * workspace has a name. Other JSON gives { doc: null, notices: [], failure }. `limits` are the import's limits
 * or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromInsomnia(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = str(text).replace(/^\uFEFF/, '');
  const lines = () => src.split('\n').length;
  if (!meter.spend(src.length)) return { doc: importMeta({ ...(title ? { title } : {}), blocks: [para(CUT)] }), notices: [budgetNotice(meter, '/blocks/0', 1, lines())] };
  let root;
  try {
    root = JSON.parse(src);
  } catch {
    return fail('its text is not JSON');
  }
  if (!isObject(root) || root._type !== 'export' || root.__export_format !== 4 || !Array.isArray(root.resources)) return fail('it needs _type "export", __export_format 4 and a resources list');

  const blocks = [];
  const notices = [];
  const words = (v) => (meter.spend(str(v).length) ? str(v).replace(/\s+/g, ' ').trim() : '');
  const secret = (name) => SECRET.test(name);
  function markdown(value) {
    if (!str(value).trim() || meter.over) return;
    const read = readMarkdown(str(value), meter);
    const at = blocks.length;
    for (const x of read.notices) notices.push(typeof x.path === 'string' ? { ...x, path: x.path.replace(/^\/blocks\/(\d+)/, (_, i) => `/blocks/${Number(i) + at}`) } : x);
    for (const b of read.blocks) blocks.push(b);
  }
  // Name/value rows, each secret value hidden and a disabled one marked; charged before any row is made.
  function pairs(label, given, valueOf = (p) => words(p.value)) {
    const rows = given.filter(isObject);
    if (!rows.length || !meter.spend((rows.length + 1) * 2 * CELL_WORK)) return;
    const made = rows.map((p) => {
      const name = words(p.name);
      const value = secret(name) ? HIDDEN : valueOf(p);
      return [cell(name), cell(p.disabled === true ? `${value} (off)`.trim() : value)];
    });
    blocks.push(para(`${label}:`), { type: 'table', head: [t('Name'), t('Value')], rows: made });
  }
  // A user and password before the host, and each secret query parameter's value, hidden.
  const hideUrl = (url) =>
    url.replace(/^([a-z][\w+.-]*:\/\/)[^/?#]*@/i, `$1${HIDDEN}@`).replace(/([?&])([^=&#]*)=([^&#]*)/g, (m, sep, name) => (secret(name) ? `${sep}${name}=${HIDDEN}` : m));

  // Every resource by its parent, charged one at a time; what is not shown is counted.
  const byParent = new Map();
  const workspaces = [];
  const environments = [];
  const others = new Map();
  for (const r of root.resources) {
    if (!meter.spend(CELL_WORK)) break;
    if (!isObject(r)) continue;
    if (r._type === 'workspace') workspaces.push(r);
    else if (r._type === 'environment') environments.push(r);
    else if (r._type === 'request' || r._type === 'request_group') {
      const kids = byParent.get(str(r.parentId)) ?? [];
      if (!kids.length) byParent.set(str(r.parentId), kids);
      kids.push(r);
    } else if (typeof r._type === 'string' && Object.hasOwn(LEFT_OUT, r._type)) others.set(r._type, (others.get(r._type) ?? 0) + 1);
  }
  // Siblings in Insomnia's own order (metaSortKey, then as written).
  const sortKey = (r) => (typeof r.metaSortKey === 'number' && Number.isFinite(r.metaSortKey) ? r.metaSortKey : 0);
  for (const kids of byParent.values()) if (meter.spend(kids.length * 16)) kids.sort((a, b) => sortKey(a) - sortKey(b));
  const ownTitle = workspaces.map((w) => words(w.name)).find(Boolean);
  if (workspaces.length === 1) markdown(workspaces[0].description);

  // Each workspace's tree, walked with a stack (never by recursion), each resource shown once.
  let shown = 0;
  const seen = new Set();
  const stack = [...workspaces].reverse().map((w) => ({ r: w, level: workspaces.length > 1 ? 1 : 0 }));
  while (stack.length && !meter.over) {
    const { r, level } = stack.pop();
    if (seen.has(r) || !meter.spend(ENTRY_WORK)) continue;
    seen.add(r);
    if (r._type === 'workspace' && workspaces.length > 1) {
      blocks.push({ type: 'heading', level: 1, content: t(words(r.name) || 'Workspace') });
      markdown(r.description);
    } else if (r._type === 'request_group') {
      shown++;
      blocks.push({ type: 'heading', level: Math.min(level, 6), content: t(words(r.name) || 'Folder') });
      markdown(r.description);
    } else if (r._type === 'request') {
      shown++;
      request(r, Math.min(level, 6));
    }
    const kids = r._type === 'request' ? [] : byParent.get(str(r._id)) ?? [];
    if (meter.spend(kids.length)) for (let i = kids.length - 1; i >= 0; i--) stack.push({ r: kids[i], level: level + 1 });
  }

  function request(r, level) {
    const method = words(r.method).toUpperCase() || 'GET';
    const url = hideUrl(words(r.url));
    blocks.push({ type: 'heading', level, content: t(words(r.name) || `${method} ${url}`) });
    markdown(r.description);
    if (meter.over) return;
    blocks.push({ type: 'api-endpoint', method, path: url });
    pairs('Parameters', list(r.parameters));
    pairs('Headers', list(r.headers));
    const body = isObject(r.body) ? r.body : {};
    const mime = words(body.mimeType);
    if (Array.isArray(body.params)) pairs(`Body (${mime || 'form'})`, body.params, (p) => (p.type === 'file' ? `file ${words(str(p.fileName).split(/[/\\]/).pop())}`.trim() : words(p.value)));
    else if (str(body.text) && meter.spend(str(body.text).length)) {
      const shownText = /json|graphql/i.test(mime) ? body.text.replace(JSON_PAIR, (m, k, c) => (secret(k) ? `"${k}"${c}"${HIDDEN}"` : m)) : body.text;
      const lang = LANG.find(([re]) => re.test(mime))?.[1];
      blocks.push(para(`Body (${mime || 'text'}):`), { type: 'code', value: shownText, ...(lang ? { lang } : {}) });
    }
    const auth = isObject(r.authentication) ? words(r.authentication.type) : '';
    if (auth && auth !== 'none') blocks.push(para(`Authentication: ${auth}${r.authentication.disabled === true ? ' (off)' : ''}.`));
  }

  // Environments: each base one (under a workspace), then the ones under it, a table of its variables each.
  const envIds = new Set(environments.map((e) => str(e._id)).filter(Boolean));
  const subs = new Map();
  for (const e of environments) {
    if (!envIds.has(str(e.parentId)) || e.parentId === e._id) continue;
    if (!subs.has(e.parentId)) subs.set(e.parentId, []);
    subs.get(e.parentId).push(e);
  }
  const envs = environments.filter((e) => !envIds.has(str(e.parentId))).flatMap((e) => [e, ...(subs.get(str(e._id)) ?? [])]);
  if (envs.length && !meter.over && meter.spend(environments.length * CELL_WORK)) {
    blocks.push({ type: 'heading', level: 1, content: t('Environments') });
    for (const e of envs) {
      if (meter.over || !meter.spend(ENTRY_WORK)) break;
      blocks.push({ type: 'heading', level: 2, content: t(words(e.name) || 'Environment') });
      const data = isObject(e.data) ? e.data : {};
      // A nested value is shown as dotted names, one layer at a time from a stack; hidden when any name is secret.
      const vars = [];
      const todo = Object.keys(data).reverse().map((k) => [k, data[k], secret(k)]);
      while (todo.length && meter.spend(CELL_WORK)) {
        const [name, value, hide] = todo.pop();
        const keys = isObject(value) && meter.spend(Object.keys(value).length) ? Object.keys(value) : null;
        if (keys) for (let i = keys.length - 1; i >= 0; i--) todo.push([`${name}.${keys[i]}`, value[keys[i]], hide || secret(keys[i])]);
        else vars.push({ name, value: hide ? HIDDEN : typeof value === 'string' ? value : Array.isArray(value) ? count(value.length, 'item') : stringOf(value) });
      }
      if (vars.length) pairs('Variables', vars);
      else blocks.push(para('No variables.'));
    }
  }

  const unreached = [...byParent.values()].reduce((n, kids) => n + kids.length, 0) - shown;
  if (!meter.over && unreached > 0) {
    const what = unreached === 1 ? 'one request or folder' : `${numberText(unreached)} requests and folders`;
    notices.push({ code: UNREACHED, path: `/blocks/${blocks.length}`, message: `${what} under no workspace (a parentId cycle or a missing parent) left out`, fix: 'give each request and folder a parentId that leads to a workspace' });
    blocks.push(para(`Left out: ${what} whose parents lead to no workspace.`));
  }
  if (!meter.over && others.size) blocks.push(para(`Not shown: ${[...others].map(([type, n]) => count(n, LEFT_OUT[type])).join(', ')}.`));
  const named = ownTitle || title;
  if (meter.over) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, 1, lines()));
  }
  return { doc: importMeta({ ...(named ? { title: named } : {}), blocks }), notices };
}
