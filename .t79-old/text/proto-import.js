// SPDX-License-Identifier: Apache-2.0
// fromProto: a Protocol Buffers definition (.proto, proto2 or proto3) as an API reference doc. Read by a small
// reader of its own: syntax (or edition), package, import lines (listed by name, never read), services and
// their rpcs, messages with their fields (repeated, optional, required, map<K, V>, oneof groups, reserved),
// nested messages and enums, and enum values. option lines and extend blocks are dropped. A // or /* */
// comment right before a definition (no blank line between) is its description; a // comment after a
// field or value on its own line is its description when it has none before it. Written:
//   the package as the title (else the file name), then Syntax and Imports lines,
//   # Services   a heading per service with a table of rpcs: name, request, response, streaming, description
//   # Messages   a heading per message (nested ones by their dotted name, one level down) with a fields
//                table: number, name, type, label, description; reserved numbers and names as a line
//   # Enums      a heading per enum with a values table: name, number, description
// and a type defined in the file a link to its heading. Nesting is read with a stack, never by recursion.
// Every token, name, cell and table is drawn from the import's work meter (import-work.js) before it is
// read; where it runs out the rest is left out, said in a last paragraph and the budget notice. All text is
// kept as text nodes, so { } < > stay as typed. Nothing is fetched and no file is read, an import's least of all.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The work of one token over its length. */
export const TOKEN_WORK = 8;
/** The notice for text the reader stops at: what was read before it is kept. */
export const SYNTAX = 'proto_syntax';
const CUT = "The rest of this file was not read: the import's work budget ran out.";
const SCALARS = new Set('double float int32 int64 uint32 uint64 sint32 sint64 fixed32 fixed64 sfixed32 sfixed64 bool string bytes'.split(' '));
// Whitespace; a // comment; a /* opening; a string; a (dotted) name; a number; a punctuator.
const TOKEN = /([\s﻿]+)|\/\/([^\n\r]*)|(\/\*)|("(?:[^"\\\n\r]|\\.)*"|'(?:[^'\\\n\r]|\\.)*')|(\.?[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)|(-?(?:0[xX][0-9a-fA-F]+|\d[\w.]*(?:[eE][+-]?\d+)?))|([{}()<>;=,[\]:+-])/y;

const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const words = (s) => s.replace(/\s+/g, ' ').trim();
const unquote = (s) => s.slice(1, -1).replace(/\\(.)/g, '$1');

/** The tokens of `src` as { k: 'name' | 'str' | 'num' | 'punct', v, at, doc, trail }, charged to `meter`; `stop` set where it could not go on. */
function tokenize(src, meter) {
  const out = [];
  let doc = [];
  let newline = true; // a line end since the last token
  let at = 0;
  while (at < src.length) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(src);
    if (!m) return { out, stop: { at, why: `a character .proto does not use: ${JSON.stringify(src[at])}` } };
    let len = m[0].length;
    let note = null;
    if (m[3]) {
      // A /* comment: its */ found by one scan forward, charged before it is kept.
      const end = src.indexOf('*/', at + 2);
      len = (end === -1 ? src.length : end + 2) - at;
      if (!meter.spend(TOKEN_WORK + len)) return { out, stop: { at, budget: true } };
      if (end === -1) return { out, stop: { at, why: 'a /* comment that is never closed' } };
      note = src.slice(at + 2, end).replace(/^[ \t]*\*(?!\/)/gm, '');
    } else if (!meter.spend(TOKEN_WORK + len)) return { out, stop: { at, budget: true } };
    if (m[1]) {
      if (/\n[ \t\r\f\v]*\n/.test(m[1])) doc = []; // a blank line: the comments before it describe nothing
      if (/[\n\r]/.test(m[1])) newline = true;
    } else if (m[2] !== undefined || note !== null) {
      const text = note ?? m[2];
      if (!newline && m[2] !== undefined && out.length) out.at(-1).trail = text;
      else doc.push(text);
    } else {
      out.push({ k: m[4] ? 'str' : m[5] ? 'name' : m[6] ? 'num' : 'punct', v: m[4] ? unquote(m[4]) : m[0], at, doc: words(doc.join(' ')) });
      doc = [];
      newline = false;
    }
    at += len;
  }
  return { out, stop: null };
}

class Stop extends Error {}

/** The definitions in `tokens`: { syntax, pkg, imports, services, messages, enums, done: tokens read, why, budget }. */
function parse(tokens, meter) {
  let i = 0;
  let why = '';
  let budget = false;
  const read = { syntax: '', pkg: '', imports: [], services: [], messages: [], enums: [] };
  const peek = (v) => tokens[i]?.v === v && tokens[i].k !== 'str';
  const fail = (what) => {
    why = tokens[i] ? `${what}, found ${JSON.stringify(tokens[i].v.slice(0, 40))}` : `${what}, found the end`;
    throw new Stop();
  };
  const take = (v) => (peek(v) ? (i++, true) : false);
  const want = (v) => take(v) || fail(`expected ${v}`);
  const name = () => (tokens[i]?.k === 'name' ? tokens[i++].v : fail('expected a name'));
  const str = () => (tokens[i]?.k === 'str' ? tokens[i++].v : fail('expected a string'));
  const num = () => (tokens[i]?.k === 'num' ? tokens[i++].v : fail('expected a number'));
  // An option statement, [ … ] field options or an extend block, passed over by a count, never recursed into.
  function skip(close) {
    let depth = 0;
    for (; i < tokens.length; i++) {
      const v = tokens[i].k === 'punct' ? tokens[i].v : '';
      if (v === '{' || v === '[' || v === '(') depth++;
      else if (v === '}' || v === ']' || v === ')') depth--;
      if (depth < 0) break;
      if (depth === 0 && v === close) return i++;
    }
    return fail(`expected ${close}`);
  }
  // The description of a statement: the comment before its first token, else the one after its last.
  const describe = (first) => first.doc || words(tokens[i - 1]?.trail ?? '');
  const scope = (top) => (top.full ? `${top.full}.` : '');

  const stack = [{ kind: 'file' }];
  try {
    while (i < tokens.length || stack.length > 1) {
      const top = stack.at(-1);
      if (i >= tokens.length) fail('expected }');
      const first = tokens[i];
      if (top.kind !== 'file' && take('}')) {
        stack.pop();
        continue;
      }
      if (take(';')) continue;
      if (take('option')) {
        skip(';');
        continue;
      }
      if (peek('extend')) {
        skip('}');
        continue;
      }
      if ((top.kind === 'file' || top.kind === 'message') && (peek('message') || peek('enum'))) {
        const kind = tokens[i++].v;
        const n = name();
        want('{');
        const full = scope(top) + n;
        if (!meter.spend(TOKEN_WORK + full.length)) {
          budget = true;
          fail('out of work');
        }
        const def = { full, depth: stack.length - 1, desc: first.doc, fields: [], values: [], reserved: [] };
        (kind === 'message' ? read.messages : read.enums).push(def);
        stack.push({ kind, full, def });
        continue;
      }
      if (top.kind === 'file') {
        if (take('syntax') || take('edition')) {
          want('=');
          read.syntax = `${first.v === 'edition' ? 'edition ' : ''}${str()}`;
          want(';');
        } else if (take('package')) {
          read.pkg = name();
          want(';');
        } else if (take('import')) {
          take('public') || take('weak');
          read.imports.push(str());
          want(';');
        } else if (take('service')) {
          const def = { full: name(), desc: first.doc, rpcs: [] };
          want('{');
          read.services.push(def);
          stack.push({ kind: 'service', def });
        } else fail('expected a definition (syntax, package, import, option, service, message or enum)');
      } else if (top.kind === 'service') {
        want('rpc');
        const rpc = { name: name() };
        want('(');
        rpc.inStream = take('stream');
        rpc.req = name();
        want(')');
        want('returns');
        want('(');
        rpc.outStream = take('stream');
        rpc.res = name();
        want(')');
        if (peek('{')) skip('}');
        else want(';');
        rpc.desc = describe(first);
        top.def.rpcs.push(rpc);
      } else if (top.kind === 'enum') {
        if (take('reserved')) {
          top.def.reserved.push(tokens.slice(i, skip(';')).map((x) => (x.k === 'str' ? JSON.stringify(x.v) : x.v)).join(' ').replace(/ ,/g, ','));
          continue;
        }
        const value = { name: name() };
        want('=');
        value.number = num();
        if (peek('[')) skip(']');
        want(';');
        value.desc = describe(first);
        top.def.values.push(value);
      } else if (take('reserved') || take('extensions')) {
        const from = i;
        const to = skip(';');
        if (first.v === 'reserved') top.def.reserved.push(tokens.slice(from, to).map((x) => (x.k === 'str' ? JSON.stringify(x.v) : x.v)).join(' ').replace(/ ,/g, ','));
      } else if (top.kind === 'message' && take('oneof')) {
        const oneof = name();
        want('{');
        stack.push({ kind: 'oneof', def: top.def, full: top.full, oneof });
      } else {
        // A field: [label] type name = number [options];, or map<K, V> name = number;
        let label = top.oneof ? `oneof ${top.oneof}` : '';
        if (!top.oneof && (take('repeated') || take('optional') || take('required'))) label = first.v;
        let type;
        if (take('map')) {
          want('<');
          const key = name();
          want(',');
          type = { key, value: name() };
          want('>');
        } else type = { value: name() };
        const field = { label, type, name: name() };
        want('=');
        field.number = num();
        if (peek('[')) skip(']');
        want(';');
        field.desc = describe(first);
        top.def.fields.push(field);
      }
    }
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
  }
  return { ...read, done: i, why, budget };
}

/**
 * A .proto file's text as { doc, notices }, by the rules above; `title` the doc's title when the file names
 * no package (the file name). `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromProto(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = typeof text === 'string' ? text : '';
  const lineAt = (at) => src.slice(0, at).split(/\r\n|[\n\r]/).length;
  const { out: tokens, stop } = tokenize(src, meter);
  const read = parse(tokens, meter);
  const blocks = [];
  const notices = [];
  const cut = () => meter.over || read.budget;
  const defined = new Set([...read.messages, ...read.enums].map((d) => d.full));

  // A written type as the full name of a type in the file, looked up from `where` outward, as protoc does; each try charged.
  function resolve(written, where) {
    if (SCALARS.has(written)) return null;
    let n = written.replace(/^\./, '');
    if (read.pkg && n.startsWith(`${read.pkg}.`) && (written.startsWith('.') || !defined.has(n))) n = n.slice(read.pkg.length + 1);
    if (written.startsWith('.')) return defined.has(n) ? n : null;
    const parts = where ? where.split('.') : [];
    for (let k = parts.length; k >= 0; k--) {
      const full = [...parts.slice(0, k), n].join('.');
      if (!meter.spend(TOKEN_WORK + full.length)) return null;
      if (defined.has(full)) return full;
    }
    return null;
  }
  const typeLink = (written, where) => {
    const full = resolve(written, where);
    const href = full ? safeUrl(`#${full}`) : null;
    return href ? [{ type: 'link', href, children: t(written) }] : t(written);
  };
  const typeCell = (type, where) => (type.key ? [...t(`map<${type.key}, `), ...typeLink(type.value, where), ...t('>')] : typeLink(type.value, where));
  const cell = (s) => (s && meter.spend(s.length) ? t(s) : []);
  function table(head, rows) {
    if (rows.length && meter.spend((rows.length + 1) * head.length * CELL_WORK)) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: rows.map((r) => r()) });
    else if (rows.length) read.budget = true;
  }
  const heading = (level, id, text, desc) => {
    blocks.push({ type: 'heading', level, ...(id ? { id } : {}), content: t(text) });
    if (desc) blocks.push(para(desc));
  };

  if (read.syntax) blocks.push(para(`Syntax: ${read.syntax}`));
  if (read.imports.length) blocks.push(para(`Imports: ${read.imports.join(', ')}`));
  if (read.services.length && !cut()) blocks.push({ type: 'heading', level: 1, content: t('Services') });
  for (const s of read.services) {
    if (cut() || !meter.spend(CELL_WORK)) break;
    heading(2, `service-${s.full}`, s.full, s.desc);
    const streaming = (r) => (r.inStream && r.outStream ? 'both' : r.inStream ? 'client' : r.outStream ? 'server' : '');
    table(['RPC', 'Request', 'Response', 'Streaming', 'Description'], s.rpcs.map((r) => () => [t(r.name), typeLink(r.req, ''), typeLink(r.res, ''), cell(streaming(r)), cell(r.desc)]));
  }
  for (const [list, title, head, row] of [
    [read.messages, 'Messages', ['Number', 'Field', 'Type', 'Label', 'Description'], (d) => d.fields.map((f) => () => [t(f.number), t(f.name), typeCell(f.type, d.full), cell(f.label), cell(f.desc)])],
    [read.enums, 'Enums', ['Value', 'Number', 'Description'], (d) => d.values.map((v) => () => [t(v.name), t(v.number), cell(v.desc)])],
  ]) {
    if (!list.length || cut()) continue;
    blocks.push({ type: 'heading', level: 1, content: t(title) });
    for (const d of list) {
      if (cut() || !meter.spend(CELL_WORK + d.full.length)) break;
      heading(d.depth ? 3 : 2, d.full, d.full, d.desc);
      table(head, row(d));
      if (d.reserved.length) blocks.push(para(`Reserved: ${d.reserved.join('; ')}`));
    }
  }

  if (cut() || stop?.budget) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, lineAt(stop?.at ?? tokens[read.done]?.at ?? src.length), src.split('\n').length));
  } else if (stop || read.why) {
    const at = stop ? stop.at : (tokens[read.done]?.at ?? src.length);
    notices.push({ code: SYNTAX, path: '', line: lineAt(at), fix: `the file was read up to here: ${stop ? stop.why : read.why}` });
  }
  const name = read.pkg || title;
  return { doc: importMeta({ ...(name ? { title: name } : {}), blocks }), notices };
}
