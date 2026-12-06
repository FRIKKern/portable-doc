// SPDX-License-Identifier: Apache-2.0
// fromBruno: a Bruno request file (.bru) as an API usage doc. Text only: no request is sent, no script or variable
// is evaluated, no named file is read and nothing is fetched. A `name {` line opens a block and a `}` line closes it
// (both at the start of a line); inside, key: value lines (~ marks one disabled) or, for body:json/xml/text/graphql/
// sparql, docs, script:* and tests, text less its two spaces of indent. Written, under meta's name (else the file
// name): docs (Markdown, its < escaped so tags stay text) as the intro; an api-endpoint block (url, params:query and
// params:path); a Headers table; auth:* by type, every value hidden; the body the method names (else every body) as
// code or a form table; vars:* as tables; asserts as a list. script:* and tests are left out with one notice, never
// run. Authorization, Cookie and any name holding KEY, TOKEN, SECRET, PASSWORD or AUTH is (hidden). All work is
// drawn from the import's work meter (import-work.js); where it runs out, the rest is left out with a notice.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';

/** The work of one line over its length. */
export const LINE_WORK = 8;
/** The notice for the script and tests blocks left out, never run: one for the file, with their count. */
export const LEFT_OUT = 'bruno_left_out';
/** What a hidden value is written as. */
export const HIDDEN = '(hidden)';
const CUT = "The rest of this file was not read: the import's work budget ran out.";
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD|AUTH/i;
const SECRET_HEADER = /^(?:authorization|proxy-authorization|cookie)$/i;
const METHODS = ['get', 'post', 'put', 'delete', 'patch', 'options', 'head', 'connect', 'trace'];
const TEXT_BLOCK = /^(?:body:(?:json|xml|text|graphql|graphql:vars|sparql)|docs|script:.*|tests)$/;
const KINDS = { formUrlEncoded: 'form-urlencoded', multipartForm: 'multipart-form' };
const LANGS = { json: 'json', xml: 'xml', graphql: 'graphql', 'graphql:vars': 'json', sparql: 'sparql' };

const t = (value) => [{ type: 'text', value }];
const code = (value) => [{ type: 'code', value }];
const shown = (e, header) => (SECRET_NAME.test(e.name) || (header && SECRET_HEADER.test(e.name)) ? t(HIDDEN) : e.value ? code(e.value) : []);
const named = (e) => t(e.off ? `${e.name} (disabled)` : e.name);

/** Markdown text with every < outside code spans and fences escaped, so readMarkdown keeps tags as text. */
export function escapeMarkdown(markdown) {
  let fence = null;
  return markdown.split('\n').map((line) => {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (f && (!fence || f[1][0] === fence[0] && f[1].length >= fence.length)) fence = fence ? null : f[1];
    return fence || f ? line : line.replace(/(`+)[^`]*?\1|</g, (m) => (m === '<' ? '\\<' : m));
  }).join('\n');
}

/**
 * A .bru file's text as { doc, notices }, by the rules above; `title` the doc's title when meta has no name.
 * `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromBruno(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^\uFEFF/, '');
  const found = new Map();
  let cur = null;
  let left = 0;
  let leftLine = 0;
  let line = 0;
  let at = 0;
  while (at <= src.length) {
    let end = src.indexOf('\n', at);
    if (end === -1) end = src.length;
    if (!meter.spend(end - at + LINE_WORK)) break;
    const raw = src.slice(at, end).replace(/\r$/, '');
    at = end + 1;
    line++;
    if (!cur) {
      const open = /^([A-Za-z][\w:-]*)\s*\{\s*$/.exec(raw);
      if (!open) continue;
      cur = { name: open[1], text: TEXT_BLOCK.test(open[1]), skip: /^(?:script:|tests$)/.test(open[1]) || found.has(open[1]), lines: [], entries: [] };
      if (/^(?:script:|tests$)/.test(open[1]) && !left++) leftLine = line;
      if (!cur.skip) found.set(cur.name, cur);
    } else if (/^\}\s*$/.test(raw)) cur = null;
    else if (cur.skip) continue;
    else if (cur.text) cur.lines.push(raw.replace(/^ {1,2}/, ''));
    else {
      const kv = /^\s*(~?)([^\s:~][^:]*?)\s*:\s?(.*)$/.exec(raw);
      if (kv && meter.spend(2 * CELL_WORK)) cur.entries.push({ name: kv[2], value: kv[3].trim(), off: kv[1] === '~' });
    }
  }

  const blocks = [];
  const notices = [];
  const dict = (name) => found.get(name)?.entries ?? [];
  const value = (name, key) => dict(name).find((e) => e.name === key)?.value ?? '';
  const heading = (words) => blocks.push({ type: 'heading', level: 1, content: t(words) });
  const table = (head, rows) => {
    if (rows.length && meter.spend((rows.length + 1) * head.length * CELL_WORK)) blocks.push({ type: 'table', head: head.map(t), rows });
  };
  const docs = found.get('docs')?.lines.join('\n') ?? '';
  if (docs.trim() && meter.spend(docs.length)) {
    const read = readMarkdown(escapeMarkdown(docs), meter);
    const base = blocks.length;
    for (const n of read.notices) notices.push(typeof n.path === 'string' ? { ...n, path: n.path.replace(/^\/blocks\/(\d+)/, (_, i) => `/blocks/${Number(i) + base}`) } : n);
    for (const b of read.blocks) blocks.push(b);
  }
  const method = METHODS.find((m) => found.has(m));
  if (method) {
    const params = ['query', 'path'].flatMap((where) => dict(`params:${where}`).map((e) => ({ name: e.name, in: where, ...(SECRET_NAME.test(e.name) ? { value: HIDDEN } : e.value ? { value: e.value } : {}), ...(e.off ? { disabled: true, description: 'disabled' } : {}) })));
    blocks.push({ type: 'api-endpoint', method: method.toUpperCase(), path: value(method, 'url'), ...(params.length ? { params } : {}) });
  }
  if (dict('headers').length) heading('Headers');
  table(['Header', 'Value'], dict('headers').map((e) => [named(e), shown(e, true)]));
  const auth = [...found.keys()].find((k) => k.startsWith('auth:'));
  if (auth) {
    heading('Auth');
    blocks.push({ type: 'paragraph', content: [...t('Type: '), ...code(auth.slice(5))] });
    table(['Field', 'Value'], dict(auth).map((e) => [named(e), e.value ? t(HIDDEN) : []]));
  }
  const given = method ? value(method, 'body') : '';
  const kind = KINDS[given] ?? given;
  const bodies = [...found.keys()].filter((k) => k.startsWith('body:') && kind !== 'none' && (!found.has(`body:${kind}`) || k === `body:${kind}` || k === `body:${kind}:vars`));
  for (const name of bodies) {
    const b = found.get(name);
    heading(`Body (${name.slice(5)})`);
    if (!b.text) table(['Field', 'Value'], b.entries.map((e) => [named(e), shown(e, false)]));
    else {
      while (b.lines.length && !b.lines.at(-1).trim()) b.lines.pop();
      if (b.lines.length) blocks.push({ type: 'code', value: b.lines.join('\n'), ...(LANGS[name.slice(5)] ? { lang: LANGS[name.slice(5)] } : {}) });
    }
  }
  for (const name of [...found.keys()].filter((k) => k.startsWith('vars:'))) {
    heading(`Variables (${name.slice(5)})`);
    table(['Name', 'Value'], dict(name).map((e) => [named(e), shown(e, false)]));
  }
  const asserts = dict('assert').filter(() => meter.spend(CELL_WORK));
  if (asserts.length) {
    heading('Assertions');
    blocks.push({ type: 'list', ordered: false, items: asserts.map((e) => ({ content: [...code(`${e.name}: ${e.value}`), ...(e.off ? t(' (disabled)') : [])] })) });
  }

  if (left) notices.push({ code: LEFT_OUT, path: '', line: leftLine, fix: `script and tests blocks are not part of an API usage doc and are never run: ${left} left out` });
  if (meter.over) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, line + 1, 1));
  }
  const name = value('meta', 'name');
  return { doc: importMeta({ ...(name || title ? { title: name || title } : {}), blocks }), notices };
}
