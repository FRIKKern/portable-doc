// SPDX-License-Identifier: Apache-2.0
// fromPrisma: a Prisma schema (schema.prisma) as a data model reference doc. Read by a small reader of its
// own: datasource and generator blocks (their provider kept; url, env() and every other setting dropped,
// never read), model, view, type (composite) and enum blocks; fields with their type, ? optional and []
// list markers and their attributes (@id, @unique, @default(…), @relation(…), @map, @db.* …) kept as text;
// block attributes (@@id, @@unique, @@index, @@map …) as written. The /// comments right before a block,
// field or value (no blank line between) are its description; // comments are dropped. Written:
//   a line per datasource and generator: its name and provider,
//   # Models   a heading per model (views and types labelled) with its description, a fields table
//              (field, type, optional, list, default, key: id, unique, relation → Model.field,
//              attributes, description) and its block attributes as a list
//   # Enums    a heading per enum with a values table: value, database name (@map), description
// and a type that is a model, view, type or enum in the file a link to its heading. Every token, cell and
// table is drawn from the import's work meter (import-work.js) before it is read; where it runs out the rest
// is left out, said in a last paragraph and the budget notice. All text is kept as text nodes, so { } < >
// stay as typed. Nothing is fetched, no database is contacted and no file is read.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

/** The work of one token over its length. */
export const TOKEN_WORK = 8;
/** The notice for text the reader stops at: what was read before it is kept. */
export const SYNTAX = 'prisma_syntax';
const CUT = "The rest of this file was not read: the import's work budget ran out.";
const BLOCKS = new Set(['datasource', 'generator', 'model', 'view', 'type', 'enum']);
// Whitespace; a /// doc comment; a // comment; a string; a (dotted) name; a number; a punctuator.
const TOKEN = /(\s+)|\/\/\/([^\n\r]*)|\/\/([^\n\r]*)|("(?:[^"\\\n\r]|\\.)*")|([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)|(-?\d[\w.]*)|([{}()[\]?=,@:!.])/y;

const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const words = (s) => s.replace(/\s+/g, ' ').trim();

/** The tokens of `src` as { k, v, at, end, nl, doc }, charged to `meter`; `stop` set where it could not go on. */
function tokenize(src, meter) {
  const out = [];
  let doc = [];
  let nl = true; // a line end since the last token
  let at = 0;
  while (at < src.length) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(src);
    if (!m) {
      if (src[at] !== '"') return { out, stop: { at, why: `a character a Prisma schema does not use: ${JSON.stringify(src[at])}` } };
      // A string never closed on its line: the line charged before it is given up on.
      const line = src.slice(at).search(/[\n\r]/);
      if (!meter.spend(TOKEN_WORK + (line === -1 ? src.length - at : line))) return { out, stop: { at, budget: true } };
      return { out, stop: { at, why: 'a string that is never closed' } };
    }
    if (!meter.spend(TOKEN_WORK + m[0].length)) return { out, stop: { at, budget: true } };
    if (m[1]) {
      if (/\n[ \t\r\f\v]*\n/.test(m[1])) doc = []; // a blank line: the comments before it describe nothing
      if (/[\n\r]/.test(m[1])) nl = true;
    } else if (m[2] !== undefined) {
      if (nl) doc.push(m[2]);
    } else if (m[3] === undefined) {
      const k = m[4] ? 'str' : m[5] ? 'name' : m[6] ? 'num' : 'punct';
      out.push({ k, v: m[4] ? m[4].slice(1, -1).replace(/\\(.)/g, '$1') : m[0], at, end: at + m[0].length, nl, doc: words(doc.join(' ')) });
      doc = [];
      nl = false;
    }
    at += m[0].length;
  }
  return { out, stop: null };
}

class Stop extends Error {}

/** The blocks in `tokens`: { blocks: [{ kind, name, desc, provider, fields, values, attrs }], done: tokens read, why }. */
function parse(tokens, src) {
  let i = 0;
  let why = '';
  const blocks = [];
  const peek = (v) => tokens[i]?.v === v && tokens[i].k === 'punct';
  const fail = (what) => {
    why = tokens[i] ? `${what}, found ${JSON.stringify(tokens[i].v.slice(0, 40))}` : `${what}, found the end`;
    throw new Stop();
  };
  const take = (v) => (peek(v) ? (i++, true) : false);
  const want = (v) => take(v) || fail(`expected ${v}`);
  const name = () => (tokens[i]?.k === 'name' ? tokens[i++].v : fail('expected a name'));
  // ( … ) after an attribute or type, matched by a count, never by recursion: [from, to) of the tokens inside.
  function args() {
    const from = i;
    for (let depth = 0; i < tokens.length; i++) {
      if (tokens[i].k !== 'punct') continue;
      if (tokens[i].v === '(') depth++;
      else if (tokens[i].v === ')' && --depth === 0) return [from + 1, i++];
    }
    return fail('expected )');
  }
  // @name or @@name with its ( … ): { name, text as written, args: the tokens inside }.
  function attribute() {
    const start = tokens[i].at;
    want('@');
    take('@');
    const n = name();
    const [from, to] = peek('(') ? args() : [i, i];
    return { name: n, text: src.slice(start, tokens[i - 1].end), from, to };
  }
  const lineEnds = () => !tokens[i] || tokens[i].nl || peek('}');
  try {
    while (i < tokens.length) {
      const first = tokens[i];
      if (first.k !== 'name' || !BLOCKS.has(first.v)) fail('expected a block (datasource, generator, model, view, type or enum)');
      i++;
      const def = { kind: first.v, name: name(), desc: first.doc, provider: '', fields: [], values: [], attrs: [] };
      want('{');
      blocks.push(def);
      while (!take('}')) {
        if (i >= tokens.length) fail('expected }');
        const head = tokens[i];
        if (peek('@')) def.attrs.push(attribute().text);
        else if (def.kind === 'datasource' || def.kind === 'generator') {
          const key = name();
          want('=');
          if (lineEnds()) fail('expected a value');
          if (key === 'provider' && tokens[i].k === 'str') def.provider = tokens[i].v;
          while (!lineEnds()) i++; // url = env("…") and the rest: passed over, never kept
        } else if (def.kind === 'enum') {
          const value = { name: name(), desc: head.doc, map: '' };
          while (!lineEnds() && peek('@')) {
            const a = attribute();
            if (a.name === 'map' && tokens[a.from]?.k === 'str') value.map = tokens[a.from].v;
          }
          def.values.push(value);
        } else {
          const field = { name: name(), desc: head.doc, type: '', list: false, optional: false, attrs: [] };
          const typeAt = tokens[i]?.at;
          field.base = name();
          if (peek('(')) args(); // Unsupported("…")
          field.type = src.slice(typeAt, tokens[i - 1].end);
          if (take('[')) (want(']'), (field.list = true));
          field.optional = take('?');
          while (!lineEnds() && peek('@')) field.attrs.push(attribute());
          def.fields.push(field);
        }
        if (!lineEnds()) fail('expected the end of the line');
      }
    }
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
  }
  return { blocks, done: i, why };
}

/**
 * A Prisma schema's text as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * `limits` are the import's limits or its meter. Never throws, reads no file and fetches nothing.
 */
export function fromPrisma(text, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = typeof text === 'string' ? text : '';
  const lineAt = (at) => src.slice(0, at).split(/\r\n|[\n\r]/).length;
  const { out: tokens, stop } = tokenize(src, meter);
  const read = parse(tokens, src);
  const blocks = [];
  const notices = [];
  let budget = false;
  const cut = () => meter.over || budget;
  const defined = new Set(read.blocks.filter((d) => d.kind !== 'datasource' && d.kind !== 'generator').map((d) => d.name));

  const link = (target, words) => {
    const href = defined.has(target) ? safeUrl(`#${target}`) : null;
    return href ? [{ type: 'link', href, children: t(words) }] : t(words);
  };
  const cell = (s) => (s && meter.spend(s.length) ? t(s) : []);
  const inner = (a) => (a.to > a.from ? src.slice(tokens[a.from].at, tokens[a.to - 1].end) : '');
  // id, unique and relation → Model.field, read from the field's @relation(references: [ … ]).
  function key(f) {
    const parts = [...(f.attrs.some((a) => a.name === 'id') ? ['id'] : []), ...(f.attrs.some((a) => a.name === 'unique') ? ['unique'] : [])];
    const out = parts.length ? t(parts.join(', ')) : [];
    const rel = f.attrs.find((a) => a.name === 'relation');
    if (!rel) return out;
    const refs = [];
    for (let k = rel.from; k + 2 < rel.to; k++) {
      if (tokens[k].v !== 'references' || tokens[k + 1].v !== ':' || tokens[k + 2].v !== '[') continue;
      for (let j = k + 3; j < rel.to && tokens[j].v !== ']'; j++) if (tokens[j].k === 'name') refs.push(tokens[j].v);
      break;
    }
    return [...out, ...t(`${out.length ? ', ' : ''}relation${refs.length ? ' → ' : ''}`), ...(refs.length ? link(f.base, refs.map((r) => `${f.base}.${r}`).join(', ')) : [])];
  }
  function table(head, rows) {
    if (rows.length && meter.spend((rows.length + 1) * head.length * CELL_WORK)) blocks.push({ type: 'table', head: head.map((h) => t(h)), rows: rows.map((r) => r()) });
    else if (rows.length) budget = true;
  }
  function list(items) {
    if (items.length && meter.spend(items.length * CELL_WORK)) blocks.push({ type: 'list', ordered: false, items: items.map((s) => ({ content: t(s) })) });
    else if (items.length) budget = true;
  }

  for (const d of read.blocks) {
    if (d.kind === 'datasource' || d.kind === 'generator') blocks.push(para(`${d.kind === 'datasource' ? 'Datasource' : 'Generator'} ${d.name}${d.provider ? `: ${d.provider}` : ''}`));
  }
  for (const [kinds, title, head, row] of [
    [['model', 'view', 'type'], 'Models', ['Field', 'Type', 'Optional', 'List', 'Default', 'Key', 'Attributes', 'Description'], (d) => d.fields.map((f) => () => {
      const def = f.attrs.find((a) => a.name === 'default');
      const rest = f.attrs.filter((a) => !['id', 'unique', 'default'].includes(a.name)).map((a) => a.text).join(' ');
      return [t(f.name), link(f.base, f.type), cell(f.optional ? 'yes' : ''), cell(f.list ? 'yes' : ''), cell(def ? inner(def) : ''), key(f), cell(rest), cell(f.desc)];
    })],
    [['enum'], 'Enums', ['Value', 'Database name', 'Description'], (d) => d.values.map((v) => () => [t(v.name), cell(v.map), cell(v.desc)])],
  ]) {
    const defs = read.blocks.filter((d) => kinds.includes(d.kind));
    if (!defs.length || cut()) continue;
    blocks.push({ type: 'heading', level: 1, content: t(title) });
    for (const d of defs) {
      if (cut() || !meter.spend(CELL_WORK + d.name.length)) break;
      blocks.push({ type: 'heading', level: 2, id: d.name, content: t(d.kind === 'view' || d.kind === 'type' ? `${d.name} (${d.kind})` : d.name) });
      if (d.desc) blocks.push(para(d.desc));
      table(head, row(d));
      list(d.attrs);
    }
  }

  if (cut() || stop?.budget) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, lineAt(stop?.at ?? tokens[read.done]?.at ?? src.length), src.split('\n').length));
  } else if (stop || read.why) {
    // The parse's own stop, unless it only ran into the end of the tokens the tokenizer stopped at.
    const own = read.why && !(stop && read.done >= tokens.length);
    const at = own ? (tokens[read.done]?.at ?? src.length) : stop.at;
    notices.push({ code: SYNTAX, path: '', line: lineAt(at), fix: `the file was read up to here: ${own ? read.why : stop.why}` });
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
