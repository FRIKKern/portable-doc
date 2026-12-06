// SPDX-License-Identifier: Apache-2.0
// fromGraphql: a GraphQL schema (SDL: .graphql, .graphqls, .gql) as an API reference doc. Read by a small
// reader of its own: schema, type, interface, union, enum, input, scalar and directive definitions, each
// "…" or """…""" description, and extend forms merged into the type they extend. Written:
//   # Root types   the schema's query, mutation and subscription types (else Query, Mutation, Subscription)
//   # Objects, # Interfaces, # Unions, # Enums, # Inputs, # Scalars, # Directives   the rest, A to Z
// each type a heading (its id its name) with its description (Markdown) and what it implements; fields as a
// table (name, arguments as name: Type = default, type with ! and [ ], description and @deprecated reason),
// input fields and arguments the same, enum values as a table, union members as a list, and a named type in
// a cell a link to its heading. A query document (query, mutation, subscription, fragment or { … }) is
// refused: this reads schemas only. Every token, cell and description is drawn from the import's work meter
// (import-work.js) before it is read; where it runs out the rest is left out, said in a last paragraph and
// the budget notice. A @specifiedBy address is a link only when safeUrl takes it. Nothing is fetched or read.

import { readMarkdown } from './heading-attrs.js';
import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The work of one token over its length. */
export const TOKEN_WORK = 8;
/** The notice for text the reader stops at: what was read before it is kept. */
export const SYNTAX = 'graphql_syntax';
/** The notice for a query document, which is refused. */
export const NOT_A_SCHEMA = 'graphql_not_a_schema';
const CUT = "The rest of this schema was not read: the import's work budget ran out.";
const KINDS = [['type', 'Objects'], ['interface', 'Interfaces'], ['union', 'Unions'], ['enum', 'Enums'], ['input', 'Inputs'], ['scalar', 'Scalars']];
const ROOTS = ['query', 'mutation', 'subscription'];
// Whitespace, commas and comments (skipped); a block string's opening; a string; a name; a number; a punctuator.
const TOKEN = /([\s,﻿]+|#[^\n\r]*)|(""")|("(?:[^"\\\n\r]|\\.)*")|([_A-Za-z][_0-9A-Za-z]*)|(-?\d[\d.eE+-]*)|(\.\.\.|[!$&():=@[\]{|}])/y;

const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const words = (s) => s.replace(/\s+/g, ' ').trim();

// A """ string's value as the spec gives it: \""" unescaped, the common indent after line one and blank first and last lines dropped.
function blockValue(raw) {
  const lines = raw.replace(/\\"""/g, '"""').split(/\r\n|[\n\r]/);
  let indent = Infinity;
  for (const line of lines.slice(1)) {
    const at = line.search(/[^ \t]/);
    if (at !== -1 && at < indent) indent = at;
  }
  if (indent !== Infinity) for (let i = 1; i < lines.length; i++) lines[i] = lines[i].slice(indent);
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  return lines.join('\n');
}

function stringValue(raw) {
  try {
    return JSON.parse(raw.replace(/\\u\{([0-9A-Fa-f]{1,6})\}/g, (_, h) => JSON.stringify(String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff))).slice(1, -1)));
  } catch {
    return raw.slice(1, -1);
  }
}

/** The tokens of `src`, each { k: 'name' | 'str' | 'num' | 'punct', v, at }, charged to `meter`; `stop` set where it could not go on. */
function tokenize(src, meter) {
  const out = [];
  let at = 0;
  while (at < src.length) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(src);
    if (!m) return { out, stop: { at, why: `a character GraphQL does not use: ${JSON.stringify(src[at])}` } };
    if (m[2]) {
      // A block string: its closing """ found by one scan forward, past each \""".
      let end = src.indexOf('"""', at + 3);
      while (end !== -1 && src[end - 1] === '\\') end = src.indexOf('"""', end + 3);
      if (!meter.spend(TOKEN_WORK + (end === -1 ? src.length : end + 3) - at)) return { out, stop: { at, budget: true } };
      if (end === -1) return { out, stop: { at, why: 'a """ string that is never closed' } };
      out.push({ k: 'str', v: blockValue(src.slice(at + 3, end)), at });
      at = end + 3;
      continue;
    }
    if (!meter.spend(TOKEN_WORK + m[0].length)) return { out, stop: { at, budget: true } };
    if (!m[1]) out.push({ k: m[3] ? 'str' : m[4] ? 'name' : m[5] ? 'num' : 'punct', v: m[3] ? stringValue(m[3]) : m[0], at });
    at += m[0].length;
  }
  return { out, stop: null };
}

class Stop extends Error {}

/** The definitions in `tokens`: { types: Map, directives: [], roots: {}, done: tokens read, why }. A query document gives { query: true }. */
function parse(tokens) {
  let i = 0;
  let why = '';
  const types = new Map();
  const directives = [];
  const roots = {};
  const peek = (v) => tokens[i]?.v === v && tokens[i].k !== 'str';
  const fail = (what) => {
    why = tokens[i] ? `${what}, found ${JSON.stringify(tokens[i].v.slice(0, 40))}` : `${what}, found the end`;
    throw new Stop();
  };
  const take = (v) => (peek(v) ? (i++, true) : false);
  const want = (v) => take(v) || fail(`expected ${v}`);
  const name = () => (tokens[i]?.k === 'name' ? tokens[i++].v : fail('expected a name'));
  const description = () => (tokens[i]?.k === 'str' ? tokens[i++].v : '');

  // A type reference, [ ] and ! kept: the brackets counted, never recursed into.
  function typeRef() {
    let open = 0;
    while (take('[')) open++;
    const named = name();
    let text = `${'['.repeat(open)}${named}`;
    if (take('!')) text += '!';
    for (; open > 0; open--) {
      want(']');
      text += ']';
      if (take('!')) text += '!';
    }
    return { text, named, open: text.indexOf(named) };
  }
  // A constant value as written: lists and objects matched by a count, never recursed into.
  function value() {
    const parts = [];
    let depth = 0;
    do {
      const tok = tokens[i];
      if (!tok || (tok.k === 'punct' && !'[]{}:'.includes(tok.v)) || (depth === 0 && tok.k === 'punct' && ']}:'.includes(tok.v))) fail('expected a value');
      if (tok.k === 'punct') depth += '[{'.includes(tok.v) ? 1 : ']}'.includes(tok.v) ? -1 : 0;
      const prev = parts.at(-1);
      const sep = prev === undefined || '[{'.includes(prev) || (tok.k === 'punct' && ']}:'.includes(tok.v)) ? '' : prev === ':' ? ' ' : ', ';
      parts.push(sep, tok.k === 'str' ? JSON.stringify(tok.v) : tok.v);
      i++;
    } while (depth > 0);
    return parts.join('');
  }
  // Directives used on a definition: @deprecated's reason and @specifiedBy's url kept.
  function used() {
    const out = {};
    while (take('@')) {
      const at = name();
      const args = {};
      if (take('(')) {
        while (!take(')')) {
          const key = name();
          want(':');
          const was = tokens[i];
          args[key] = was?.k === 'str' ? (value(), was.v) : value();
        }
      }
      if (at === 'deprecated') out.deprecated = typeof args.reason === 'string' ? args.reason : 'No longer supported';
      if (at === 'specifiedBy' && typeof args.url === 'string') out.specifiedBy = args.url;
    }
    return out;
  }
  // Arguments or input fields: name: Type = default, with a description and directives each.
  function inputs(close) {
    const list = [];
    while (!take(close)) {
      const desc = description();
      const n = name();
      want(':');
      const type = typeRef();
      const def = take('=') ? value() : undefined;
      list.push({ name: n, desc, type, def, ...used() });
    }
    return list;
  }
  function typeOf(kind, n, extend) {
    if (!types.has(n)) types.set(n, { kind, name: n, desc: '', implements: [], fields: [], values: [], members: [] });
    const type = types.get(n);
    if (!extend) type.kind = kind;
    return type;
  }

  try {
    while (i < tokens.length) {
      const desc = description();
      const extend = take('extend');
      const tok = tokens[i];
      if (!extend && !desc && tok && (tok.v === '{' || (tok.k === 'name' && ['query', 'mutation', 'subscription', 'fragment'].includes(tok.v)))) return { query: true };
      const kind = tok?.k === 'name' ? tok.v : '';
      i++;
      if (kind === 'schema') {
        used();
        if (take('{')) {
          while (!take('}')) {
            const op = name();
            want(':');
            roots[op] = name();
          }
        }
      } else if (kind === 'directive') {
        want('@');
        const d = { name: name(), desc, args: take('(') ? inputs(')') : [] };
        d.repeatable = take('repeatable');
        want('on');
        take('|');
        d.on = [name()];
        while (take('|')) d.on.push(name());
        directives.push(d);
      } else if (KINDS.some(([k]) => k === kind)) {
        const type = typeOf(kind, name(), extend);
        if (desc) type.desc = desc;
        if (take('implements')) {
          take('&');
          do type.implements.push(name());
          while (take('&'));
        }
        Object.assign(type, used());
        if (kind === 'union' && take('=')) {
          take('|');
          do type.members.push(name());
          while (take('|'));
        } else if (kind === 'enum' && take('{')) {
          while (!take('}')) type.values.push({ desc: description(), name: name(), ...used() });
        } else if (kind === 'input' && take('{')) {
          for (const f of inputs('}')) type.fields.push(f);
        } else if ((kind === 'type' || kind === 'interface') && take('{')) {
          while (!take('}')) {
            const fieldDesc = description();
            const n = name();
            const args = take('(') ? inputs(')') : [];
            want(':');
            type.fields.push({ name: n, desc: fieldDesc, args, type: typeRef(), ...used() });
          }
        }
      } else {
        i--;
        fail('expected a definition (schema, type, interface, union, enum, input, scalar or directive)');
      }
    }
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
  }
  return { types, directives, roots, done: i, why };
}

/**
 * A GraphQL schema (SDL text) as { doc, notices }, by the rules above; `title` the doc's title (the file
 * name). A query document gives { doc: null, notices: [its notice], failure: { kind: 'usage', message } }.
 * `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromGraphql(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof text === 'string' ? text : '').replace(/^﻿/, '');
  const lineAt = (at) => src.slice(0, at).split(/\r\n|[\n\r]/).length;
  const { out: tokens, stop } = tokenize(src, meter);
  const read = parse(tokens);
  if (read.query) {
    const message = 'not a GraphQL schema: it is a query document (query, mutation, subscription or fragment); this reads schemas only';
    return { doc: null, notices: [{ code: NOT_A_SCHEMA, path: '', line: lineAt(tokens[0]?.at ?? 0), fix: 'import the schema (type definitions) instead' }], failure: { kind: 'usage', message } };
  }
  const { types, directives, roots } = read;
  const blocks = [];
  const notices = [];
  const cut = () => meter.over;

  const cell = (s) => (s && meter.spend(s.length) ? t(words(s)) : []);
  // A type reference as text, its named type a link to its heading when the schema defines it.
  const typeCell = (ref) => {
    const href = types.has(ref.named) ? safeUrl(`#${ref.named}`) : null;
    if (!href) return t(ref.text);
    const before = ref.text.slice(0, ref.open);
    const after = ref.text.slice(ref.open + ref.named.length);
    return [...(before ? t(before) : []), { type: 'link', href, children: t(ref.named) }, ...(after ? t(after) : [])];
  };
  const inputCell = (list) => list.flatMap((a, n) => [...t(`${n ? ', ' : ''}${a.name}: `), ...typeCell(a.type), ...(a.def === undefined ? [] : t(` = ${a.def}`))]);
  const describe = (item) => cell([item.desc, item.deprecated === undefined ? '' : `Deprecated: ${item.deprecated}`].filter(Boolean).join(' '));
  function table(head, rows) {
    if (rows.length && meter.spend((rows.length + 1) * head.length * CELL_WORK)) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows });
  }
  function markdown(desc) {
    if (!desc.trim() || cut()) return;
    const md = readMarkdown(desc, meter);
    const at = blocks.length;
    for (const x of md.notices) notices.push(typeof x.path === 'string' ? { ...x, path: x.path.replace(/^\/blocks\/(\d+)/, (_, n) => `/blocks/${Number(n) + at}`) } : x);
    for (const b of md.blocks) blocks.push(b);
  }
  const links = (names) => names.flatMap((n, k) => [...(k ? t(', ') : []), ...typeCell({ text: n, named: n, open: 0 })]);

  function writeType(type) {
    if (cut() || !meter.spend(CELL_WORK)) return;
    blocks.push({ type: 'heading', level: 2, id: type.name, content: t(type.name) });
    markdown(type.desc);
    if (type.implements.length) blocks.push({ type: 'paragraph', content: [...t('Implements: '), ...links(type.implements)] });
    if (type.specifiedBy) {
      const href = safeUrl(type.specifiedBy);
      blocks.push({ type: 'paragraph', content: [...t('Specified by: '), ...(href ? [{ type: 'link', href, children: t(words(type.specifiedBy)) }] : t(words(type.specifiedBy)))] });
    }
    if (type.deprecated !== undefined) blocks.push(para(`Deprecated: ${words(type.deprecated)}`));
    if (type.kind === 'union' && type.members.length && meter.spend(type.members.length * CELL_WORK)) {
      blocks.push(para('One of:'), { type: 'list', ordered: false, items: type.members.map((m) => ({ content: typeCell({ text: m, named: m, open: 0 }) })) });
    }
    if (type.kind === 'enum') table(['Value', 'Description'], type.values.map((v) => [t(v.name), describe(v)]));
    if (type.kind === 'input') table(['Field', 'Type', 'Default', 'Description'], type.fields.map((f) => [t(f.name), typeCell(f.type), f.def === undefined ? [] : t(f.def), describe(f)]));
    if (type.kind === 'type' || type.kind === 'interface') table(['Field', 'Arguments', 'Type', 'Description'], type.fields.map((f) => [t(f.name), inputCell(f.args), typeCell(f.type), describe(f)]));
  }

  // The root types first, by the schema block, else by their usual names.
  const rootNames = [];
  for (const op of ROOTS) {
    const n = roots[op] ?? op[0].toUpperCase() + op.slice(1);
    if (types.has(n) && !rootNames.includes(n)) rootNames.push(n);
  }
  if (rootNames.length) blocks.push({ type: 'heading', level: 1, content: t('Root types') });
  for (const n of rootNames) writeType(types.get(n));
  const rest = [...types.values()].filter((type) => !rootNames.includes(type.name)).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const [kind, heading] of KINDS) {
    const list = rest.filter((type) => type.kind === kind);
    if (!list.length || cut()) continue;
    blocks.push({ type: 'heading', level: 1, content: t(heading) });
    for (const type of list) writeType(type);
  }
  if (directives.length && !cut()) {
    blocks.push({ type: 'heading', level: 1, content: t('Directives') });
    for (const d of [...directives].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (cut() || !meter.spend(CELL_WORK)) break;
      blocks.push({ type: 'heading', level: 2, id: `directive-${d.name}`, content: t(`@${d.name}`) });
      markdown(d.desc);
      blocks.push(para(`${d.repeatable ? 'Repeatable, on' : 'On'}: ${d.on.join(', ')}`));
      table(['Argument', 'Type', 'Default', 'Description'], d.args.map((a) => [t(a.name), typeCell(a.type), a.def === undefined ? [] : t(a.def), describe(a)]));
    }
  }

  if (cut() || stop?.budget) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, lineAt(stop?.at ?? tokens[read.done]?.at ?? src.length), src.split('\n').length));
  } else if (stop || read.why) {
    const at = stop ? stop.at : (tokens[read.done]?.at ?? src.length);
    notices.push({ code: SYNTAX, path: '', line: lineAt(at), fix: `the schema was read up to here: ${stop ? stop.why : read.why}` });
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
