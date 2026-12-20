// SPDX-License-Identifier: Apache-2.0
// fromBruno: a Bruno .bru request file as an API usage doc. Text only: no request is sent, no script or variable is
// evaluated, no @file() is read and nothing is fetched. A line `name {` at the start opens a named block and a line of
// only `}` at the start closes it, so braces in an indented body never close one. Dictionary blocks hold `key: value`
// lines (~ marks a disabled one); text blocks (text bodies, docs, script:*, tests) keep their lines. Written: meta's
// name as the title, docs (Markdown, on the same meter) as the intro, an api-endpoint block, then headers, auth (every
// value hidden), body, vars and asserts. script and tests are left out with one notice, never run. Secret-named values
// are (hidden). All work is drawn from the import's meter (import-work.js); values are text nodes, never markup.

import { readMarkdown } from './heading-attrs.js';
import { readJsonTokens } from './url-mask-readers.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';

/** The work of one line over its length. */
export const LINE_WORK = 8;
/** The notice for the script and tests blocks left out, never run: one for the file, with their count. */
export const LEFT_OUT = 'bruno_left_out';
/** What a hidden value is written as. */
export const HIDDEN = '(hidden)';
const CUT = "The rest of this file was not read: the import's work budget ran out.";
const SECRET = /KEY|TOKEN|SECRET|PASSWORD|AUTH|^cookie$/i;
const METHODS = new Set(['get', 'post', 'put', 'delete', 'patch', 'options', 'head', 'connect', 'trace']);
const TEXT_BLOCK = /^(?:body:(?!form-urlencoded$|multipart-form$).+|docs|script:.*|tests)$/;
const FORM_MODES = { formUrlEncoded: 'form-urlencoded', multipartForm: 'multipart-form' };
const LANGS = { json: 'json', xml: 'xml', graphql: 'graphql', 'graphql:vars': 'json', sparql: 'sparql', text: '' };

const t = (value) => [{ type: 'text', value }];
const code = (value) => [{ type: 'code', value }];
const value = (name, v) => (SECRET.test(name) ? t(HIDDEN) : v ? code(v) : []);
const named = (e) => (e.off ? `${e.key} (disabled)` : e.key);

// Preserve spelling and spacing, including escapes in the key. Only the
// direct string value of a secret-named field belongs to this mask.
function hideJsonFields(body) {
  const tokens = readJsonTokens(body, (key) => SECRET.test(key), { urls: false });
  let shown = '', from = 0;
  for (const token of tokens) {
    const [start, end] = token.layers[0][0];
    shown += body.slice(from, start) + HIDDEN;
    from = end;
  }
  return shown + body.slice(from);
}

/** The URL with a user and password before its host, and the value of each secret-named query parameter, hidden. */
const hideUrl = (url) =>
  url.replace(/^([a-z][\w+.-]*:\/\/)[^/?#]*@/i, `$1${HIDDEN}@`).replace(/([?&])([^=&#]*)=([^&#]*)/g, (all, sep, key) => (SECRET.test(key) ? `${sep}${key}=${HIDDEN}` : all));

/**
 * A .bru file's text as { doc, notices }, by the rules above; `title` the doc's title when meta names none (the
 * file name). `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromBruno(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  const blocks = new Map(); // name → { text: [lines] } or { entries: [{ key, value, off }] }, the first of each name
  let open = null;
  let line = 0;
  let at = 0;
  let left = 0;
  let leftLine = 0;
  while (at <= src.length) {
    let end = src.indexOf('\n', at);
    if (end === -1) end = src.length;
    if (!meter.spend(end - at + LINE_WORK)) break;
    const raw = src.slice(at, end).replace(/\r$/, '');
    at = end + 1;
    line++;
    if (!open) {
      const m = /^([\w][\w:-]*)\s*\{\s*$/.exec(raw);
      if (!m) continue;
      const name = m[1];
      if (/^(?:script:|tests$)/.test(name) && !left++) leftLine = line;
      open = TEXT_BLOCK.test(name) ? { text: [] } : { entries: [] };
      if (!blocks.has(name)) blocks.set(name, open);
    } else if (/^\}\s*$/.test(raw)) open = null;
    else if (open.text) open.text.push(raw.replace(/^ {2}/, ''));
    else {
      const trimmed = raw.trim();
      const colon = trimmed.indexOf(':');
      if (colon < 1 || !meter.spend(2 * CELL_WORK)) continue;
      const off = trimmed[0] === '~';
      open.entries.push({ key: trimmed.slice(off ? 1 : 0, colon).trim(), value: trimmed.slice(colon + 1).trim(), off });
    }
  }

  const out = [];
  const notices = [];
  const entries = (name) => blocks.get(name)?.entries ?? [];
  const textOf = (name) => {
    const lines = blocks.get(name)?.text ?? [];
    while (lines.length && !lines.at(-1).trim()) lines.pop();
    while (lines.length && !lines[0].trim()) lines.shift();
    return lines.join('\n');
  };
  const section = (heading) => out.push({ type: 'heading', level: 1, content: t(heading) });
  // A table, under `heading` when one is given, only when its cells are charged.
  const table = (heading, head, rows) => {
    if (!rows.length || !meter.spend((rows.length + 1) * 2 * CELL_WORK)) return;
    if (heading) section(heading);
    out.push({ type: 'table', head: head.map(t), rows });
  };
  const get = (name, key) => entries(name).find((e) => e.key === key && !e.off)?.value ?? '';

  const docs = textOf('docs');
  if (docs.trim() && !meter.over) {
    const read = readMarkdown(docs, meter);
    for (const n of read.notices) notices.push(n);
    for (const b of read.blocks) out.push(b);
  }
  const method = [...blocks.keys()].find((name) => METHODS.has(name));
  if (method) {
    const params = ['query', 'path'].flatMap((where) => entries(`params:${where}`).map((e) => ({ name: e.key, in: e.off ? `${where} (disabled)` : where, ...(e.value ? { description: SECRET.test(e.key) ? HIDDEN : e.value } : {}) })));
    out.push({ type: 'api-endpoint', method: method.toUpperCase(), path: hideUrl(get(method, 'url')), ...(params.length ? { params } : {}) });
  }
  table('Headers', ['Header', 'Value'], entries('headers').map((e) => [t(named(e)), value(e.key, e.value)]));
  const authMode = method ? get(method, 'auth') : '';
  const auths = [...blocks.keys()].filter((name) => name.startsWith('auth:') && (!authMode || name === `auth:${authMode}`));
  if (auths.length || (authMode && authMode !== 'none')) {
    section('Auth');
    out.push({ type: 'paragraph', content: [...t('Type: '), ...code(authMode || auths[0].slice(5))] });
    for (const name of auths) table('', ['Key', 'Value'], entries(name).map((e) => [t(named(e)), e.value ? t(HIDDEN) : []]));
  }
  // The method block names a form's kind as formUrlEncoded or multipartForm; its block is body:form-urlencoded or body:multipart-form.
  const mode = method ? get(method, 'body') : '';
  const bodyMode = Object.hasOwn(FORM_MODES, mode) ? FORM_MODES[mode] : mode;
  for (const name of [...blocks.keys()].filter((n) => n.startsWith('body:') && (!bodyMode || n === `body:${bodyMode}` || n === `body:${bodyMode}:vars`))) {
    const kind = name.slice(5);
    const heading = kind === 'graphql:vars' ? 'GraphQL variables' : 'Body';
    const body = blocks.get(name).text ? textOf(name) : '';
    if (!body) table(heading, ['Field', 'Value'], entries(name).map((e) => [t(named(e)), value(e.key, e.value)]));
    else {
      section(heading);
      const lang = Object.hasOwn(LANGS, kind) ? LANGS[kind] : undefined;
      const shown = lang === 'json' ? hideJsonFields(body) : body;
      out.push({ type: 'code', value: shown, ...(lang ? { lang } : {}) });
    }
  }
  for (const name of [...blocks.keys()].filter((n) => n.startsWith('vars:'))) {
    table(`Variables (${name.slice(5)})`, ['Name', 'Value'], entries(name).map((e) => [t(named(e)), value(e.key, e.value)]));
  }
  if (entries('assert').length && meter.spend(entries('assert').length * CELL_WORK)) {
    section('Assertions');
    out.push({ type: 'list', ordered: false, items: entries('assert').map((e) => ({ content: [...code(`${e.key}: ${e.value}`), ...(e.off ? t(' (disabled)') : [])] })) });
  }

  if (left) notices.push({ code: LEFT_OUT, path: '', line: leftLine, fix: `scripts and tests are not part of an API usage doc and are never run: ${left} left out` });
  if (meter.over && !notices.some((n) => n.code === meter.limits.notice)) {
    out.push({ type: 'paragraph', content: t(CUT) });
    notices.push(budgetNotice(meter, `/blocks/${out.length - 1}`, line + 1, 1));
  }
  const name = get('meta', 'name');
  return { doc: importMeta({ ...(name || title ? { title: name || title } : {}), blocks: out }), notices };
}
