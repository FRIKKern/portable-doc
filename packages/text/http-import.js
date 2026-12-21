// SPDX-License-Identifier: Apache-2.0
// fromHttp: a .http or .rest request file (VS Code REST Client, JetBrains HTTP Client) as an API usage doc. Text
// only: no request is sent, no script or variable is evaluated, no named file is read and nothing is fetched.
// Read line by line: requests split by ### lines (the text after ### is the request's title), # and // comment
// lines before a request line as its description (# @name x names an untitled one), the request line (METHOD URL
// [HTTP/x], or a bare URL for GET; indented ?/& lines carry on its query), header lines up to the first blank line,
// then the body up to the next ###. @name = value lines are the file's variables; {{name}} stays as written.
// < path lines name a body file, never read; > {% … %} and < {% … %} scripts and > path handlers are left out,
// never run. Written, under the file name as the title: a Variables table first (a KEY, TOKEN, SECRET or PASSWORD
// value hidden), then per request a heading, its description, an api-endpoint block, a headers table (Authorization,
// Cookie and KEY/TOKEN/SECRET/PASSWORD-named values hidden) and the body as code in the language its Content-Type names. A
// secret-named query parameter (in the heading and endpoint), JSON body key or form body field has its value hidden too,
// as the HAR import does. Every line and row is drawn from the import's work meter (import-work.js); where it runs out, the rest is left out, said in a last
// paragraph and the budget notice.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';

/** The work of one line over its length. */
export const LINE_WORK = 8;
/** The notice for the scripts and handlers left out, never run: one for the file, with their count. */
export const LEFT_OUT = 'http_left_out';
/** What a hidden value is written as. */
export const HIDDEN = 'hidden';
const CUT = "The rest of this file was not read: the import's work budget ran out.";
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSWORD/i;
const SECRET_HEADER = /^(?:authorization|proxy-authorization|cookie)$/i;
// A JSON string (a key when a : follows; an unclosed one runs to the end, so no match ever fails and the scan
// stays linear) or a number.
const JSON_TOKEN = /"((?:[^"\\]|\\[\s\S]?)*)"?(\s*:)?|-?\d[\d.eE+-]*/g;
const LANGS = [[/[/+]json\b/, 'json'], [/graphql/, 'graphql'], [/[/+]xml\b/, 'xml'], [/\/html\b/, 'html'], [/[/+]yaml\b/, 'yaml'], [/\/csv\b/, 'csv'], [/javascript/, 'javascript']];

const t = (value) => [{ type: 'text', value }];
const code = (value) => [{ type: 'code', value }];
const decode = (s) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return s;
  }
};
// name=value pairs joined by & with each secret-named value hidden; a part with no = is kept as written.
const hidePairs = (q) => q.split('&').map((part) => (part.includes('=') && SECRET_NAME.test(decode(part.slice(0, part.indexOf('='))))) ? `${part.slice(0, part.indexOf('='))}=${HIDDEN}` : part).join('&');
// A request URL with each secret query parameter's value hidden.
const hideUrl = (url) => (url.includes('?') ? `${url.slice(0, url.indexOf('?'))}?${hidePairs(url.slice(url.indexOf('?') + 1))}` : url);
// JSON text with the values after each secret-named key hidden: strings and numbers up to the next key.
function hideJson(text) {
  let hide = false;
  return text.replace(JSON_TOKEN, (m, key, colon) => {
    if (colon) {
      hide = SECRET_NAME.test(key);
      return m;
    }
    return hide ? `"${HIDDEN}"` : m;
  });
}
// A request line's address without its closing HTTP/x version, as url.replace(/\s+HTTP\/[\d.]+$/i, '') reads it, but
// in one pass: that regex tried again from each space of a run inside the address and scanned to its end, a square.
// The version is the trailing run of digits and dots, right after HTTP/ (any case) with white space before it.
function dropVersion(url) {
  let at = url.length;
  while (at > 0 && /[\d.]/.test(url[at - 1])) at--;
  if (at === url.length || at < 5 || !/^HTTP\/$/i.test(url.slice(at - 5, at))) return url;
  const head = url.slice(0, at - 5);
  const kept = head.trimEnd();
  return kept.length < head.length ? kept : url;
}
const comment = (line) => /^\s*(?:#|\/\/)/.test(line) && !/^\s*###/.test(line);

/**
 * A request file's text as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromHttp(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^﻿/, '');
  const vars = [];
  const requests = [];
  let req = null;
  let state = 'pre'; // pre (before the request line), headers, body, script (inside {% %}, back to `after`)
  let after = 'pre';
  let pending = { title: '', notes: [] };
  let left = 0;
  let leftLine = 0;
  let line = 0;
  let at = 0;
  const leave = () => (left++ || (leftLine = line));
  while (at <= src.length) {
    let end = src.indexOf('\n', at);
    if (end === -1) end = src.length;
    if (!meter.spend(end - at + LINE_WORK)) break;
    const raw = src.slice(at, end).replace(/\r$/, '');
    at = end + 1;
    line++;
    if (state === 'script') {
      if (raw.includes('%}')) state = after;
      continue;
    }
    if (/^###/.test(raw)) {
      req = null;
      state = 'pre';
      pending = { title: raw.replace(/^#+/, '').trim(), notes: [] };
      continue;
    }
    if (/^\s*[<>]\s*\{%/.test(raw)) {
      leave();
      if (!raw.includes('%}')) [after, state] = [state, 'script'];
      continue;
    }
    if (state === 'pre') {
      const v = /^\s*@([\w.-]+)\s*=\s*(.*)$/.exec(raw);
      if (v) {
        if (meter.spend(2 * CELL_WORK)) vars.push({ name: v[1], value: v[2].trim() });
      } else if (comment(raw)) {
        const note = raw.replace(/^\s*(?:#+|\/\/+)\s?/, '').trim();
        const named = /^@name\s+(.+)$/.exec(note);
        if (named) pending.title ||= named[1].trim();
        else if (note && !note.startsWith('@')) pending.notes.push(note);
      } else if (raw.trim() && meter.spend(4 * CELL_WORK)) {
        const m = /^([A-Z]+)\s+(\S.*)$/.exec(raw.trim());
        req = { ...pending, method: m ? m[1] : 'GET', url: dropVersion(m ? m[2] : raw.trim()), headers: [], body: [], files: [] };
        requests.push(req);
        pending = { title: '', notes: [] };
        state = 'headers';
      }
    } else if (state === 'headers') {
      if (/^\s+[?&]/.test(raw)) req.url += raw.trim();
      else if (!raw.trim()) state = 'body';
      else if (!comment(raw)) {
        const h = /^([^:\s][^:]*):\s*(.*)$/.exec(raw);
        if (h && meter.spend(2 * CELL_WORK)) req.headers.push({ name: h[1].trim(), value: h[2].trim() });
      }
    } else if (/^\s*>/.test(raw) || /^\s*<>/.test(raw)) leave();
    else if (/^\s*<@?\s+\S/.test(raw)) req.files.push(raw.replace(/^\s*<@?\s+/, '').trim());
    else req.body.push(raw);
  }

  const blocks = [];
  if (vars.length) {
    blocks.push({ type: 'heading', level: 1, content: t('Variables') });
    blocks.push({ type: 'table', head: [t('Name'), t('Value')], rows: vars.map((v) => [code(v.name), SECRET_NAME.test(v.name) ? t(HIDDEN) : v.value ? code(v.value) : []]) });
  }
  for (const r of requests) {
    r.url = hideUrl(r.url);
    blocks.push({ type: 'heading', level: 1, content: t(r.title || `${r.method} ${r.url}`) });
    if (r.notes.length) blocks.push({ type: 'paragraph', content: t(r.notes.join(' ')) });
    blocks.push({ type: 'api-endpoint', method: r.method, path: r.url });
    if (r.headers.length) {
      blocks.push({ type: 'table', head: [t('Header'), t('Value')], rows: r.headers.map((h) => [t(h.name), SECRET_HEADER.test(h.name) || SECRET_NAME.test(h.name) ? t(HIDDEN) : h.value ? code(h.value) : []]) });
    }
    while (r.body.length && !r.body.at(-1).trim()) r.body.pop();
    while (r.body.length && !r.body[0].trim()) r.body.shift();
    if (r.body.length) {
      const type = (r.headers.find((h) => /^content-type$/i.test(h.name))?.value ?? '').toLowerCase();
      const lang = LANGS.find(([re]) => re.test(type))?.[1];
      const body = hideJson(r.body.join('\n'));
      blocks.push({ type: 'code', value: /x-www-form-urlencoded/.test(type) ? body.split('\n').map(hidePairs).join('\n') : body, ...(lang ? { lang } : {}) });
    }
    for (const file of r.files) blocks.push({ type: 'paragraph', content: [...t('Body from the file '), ...code(file), ...t(' (not read).')] });
  }

  const notices = [];
  if (left) notices.push({ code: LEFT_OUT, path: '', line: leftLine, fix: `response handlers and scripts are not part of an API usage doc and are never run: ${left} left out` });
  if (meter.over) {
    blocks.push({ type: 'paragraph', content: t(CUT) });
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, line + 1, 1));
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
