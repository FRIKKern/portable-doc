// SPDX-License-Identifier: Apache-2.0
// fromSql: a SQL schema file (CREATE TABLE statements, PostgreSQL, MySQL or SQLite) as a database reference
// doc. Read by a small tokenizer of its own: CREATE TABLE [IF NOT EXISTS] with its columns (type and size,
// NOT NULL, NULL, DEFAULT, PRIMARY KEY, UNIQUE, REFERENCES, MySQL COMMENT) and table constraints (PRIMARY
// KEY, UNIQUE, FOREIGN KEY, MySQL KEY/INDEX); CREATE [UNIQUE] INDEX; COMMENT ON TABLE/COLUMN; and -- lines
// right above a table or a column as its description. Every other statement is skipped, one notice per
// kind. Written: # Tables, then a heading per table (schema.table) with its description, a columns table
// (column, type, null, default, key, description) with each foreign key a link to its table's heading, and
// its indexes as a list. Every token is drawn from the import's work meter (import-work.js) before it is
// read, every heading and cell before it is written. No SQL is run, nothing is fetched or read.

import { importMeta } from './import-meta.js';
import { CELL_WORK, budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const STATEMENTS = new Set(
  (
    'ALTER ANALYZE AS ATTACH BEGIN CALL CLUSTER COMMENT COMMIT COPY CREATE DEALLOCATE DECLARE DELETE DELIMITER DENY DESCRIBE DETACH DO DROP END EXEC EXECUTE EXPLAIN GO GRANT IF INSERT LOAD LOCK MERGE NOTIFY ' +
    'OPTIMIZE PRAGMA PREPARE PRINT REFRESH REINDEX RELEASE RENAME REPLACE RESET REVOKE ROLLBACK SAVEPOINT SELECT SET SHOW START TABLE TRUNCATE UNLOCK UPDATE USE VACUUM VALUES WITH ' +
    'AGGREGATE CAST COLLATION CONVERSION DATABASE DEFINER DOMAIN EVENT EXTENSION FOREIGN FULLTEXT FUNCTION GLOBAL INDEX LANGUAGE LOCAL LOGIN MATERIALIZED OPERATOR OR POLICY PROCEDURE PUBLICATION ROLE RULE SCHEMA ' +
    'SEQUENCE SERVER SPATIAL STATISTICS SUBSCRIPTION SYNONYM TABLESPACE TEMP TEMPORARY TRIGGER TYPE UNIQUE UNLOGGED USER VIEW VIRTUAL'
  ).split(' '),
);

/** The work of one token over its length. */
export const TOKEN_WORK = 8;
/** The notice for a statement that is not read (one per kind): it is skipped, never run. */
export const SKIPPED = 'sql_skipped';
/** The notice for a file with no CREATE TABLE. */
export const NO_TABLES = 'sql_no_tables';
/** The notice for text the reader stops at: what was read before it is kept. */
export const SYNTAX = 'sql_syntax';
const CUT = "The rest of this schema was not read: the import's work budget ran out.";
// Whitespace; a -- comment; a /* comment; a quote; a $tag$ quote; a word; a number; an operator or one character.
const TOKEN = /(\s+)|(--[^\n\r]*)|(\/\*)|(['"`])|(\$(?:[A-Za-z_]\w*)?\$)|([A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*)|(\d[\d.]*(?:[eE][+-]?\d+)?)|(::|<>|<=|>=|!=|\|\||[\s\S])/y;
// Words that end a column's type or default.
const STOP = new Set(['NOT', 'NULL', 'DEFAULT', 'PRIMARY', 'UNIQUE', 'REFERENCES', 'CHECK', 'CONSTRAINT', 'COLLATE', 'GENERATED', 'AUTO_INCREMENT', 'AUTOINCREMENT', 'COMMENT', 'ON']);

const t = (value) => [{ type: 'text', value }];
const para = (value) => ({ type: 'paragraph', content: t(value) });
const words = (s) => s.replace(/\s+/g, ' ').trim();
const newlines = (s) => s.split('\n').length - 1;

/** The tokens of `src`, each { k: 'word' | 'id' | 'str' | 'num' | 'op', v, up, line, note }, charged to `meter`; `stop` where it could not go on. */
function tokenize(src, meter) {
  const out = [];
  let at = 0;
  let line = 1;
  let fresh = true;
  let note = [];
  while (at < src.length) {
    TOKEN.lastIndex = at;
    const m = TOKEN.exec(src);
    let end = at + m[0].length;
    if (m[3] || m[4] || m[5]) {
      // A comment or quoted text: its close found by indexOf hops, each charged; a doubled quote or \ escape is inside it.
      const close = m[3] ? '*/' : m[5] || m[4];
      let from = end;
      let slash = m[4] === "'" ? src.indexOf('\\', from) : -1;
      for (end = -1; meter.spend(TOKEN_WORK); ) {
        const next = src.indexOf(close, from);
        if (slash !== -1 && slash < from) slash = src.indexOf('\\', from);
        if (next !== -1 && slash !== -1 && slash < next) from = slash + 2;
        else if (next !== -1 && m[4] && src[next + 1] === m[4]) from = next + 2;
        else {
          end = next === -1 ? -1 : next + close.length;
          break;
        }
      }
      if (!meter.spend((end === -1 ? src.length : end) - at)) return { out, stop: { line, budget: true } };
      if (end === -1) return { out, stop: { line, why: `${m[3] ? 'a /* comment' : `a ${close} quote`} that is never closed` } };
    } else if (!meter.spend(TOKEN_WORK + m[0].length)) return { out, stop: { line, budget: true } };
    const v = src.slice(at, end);
    if (m[1]) {
      if (v.includes('\n')) fresh = true;
      if (/\n[^\S\n]*\n/.test(v)) note = [];
    } else if (m[2]) {
      if (fresh) note.push(v.slice(2).trim());
    } else if (!m[3]) {
      const k = m[6] ? 'word' : m[4] === "'" || m[5] ? 'str' : m[4] ? 'id' : m[7] ? 'num' : 'op';
      out.push({ k, v, up: m[6] ? v.toUpperCase() : '', line, note: note.join(' ') });
      note = [];
      fresh = false;
    }
    line += newlines(v);
    at = end;
  }
  return { out, stop: null };
}

// A token's value: a quoted name or string without its quotes.
const unquote = (tok) => (tok.k === 'id' || (tok.k === 'str' && tok.v[0] === "'") ? tok.v.slice(1, -1).split(tok.v[0] + tok.v[0]).join(tok.v[0]) : tok.k === 'str' ? tok.v.replace(/^\$\w*\$|\$\w*\$$/g, '') : tok.v);
// Tokens a to b as SQL text: a space between words, none inside ( ) or before a comma.
function joined(tokens, a, b) {
  let s = '';
  for (let i = a; i < b; i++) {
    const v = tokens[i].v;
    s += i > a && !/^[(),.[\]]$|^::$/.test(v) && !/[([.]$|::$/.test(tokens[i - 1].v) ? ` ${v}` : v;
  }
  return s;
}
const nest = (tok) => (tok.v === '(' ? 1 : tok.v === ')' ? -1 : 0);

/**
 * A SQL schema (DDL text) as { doc, notices }, by the rules above; `title` the doc's title (the file name).
 * `limits` are the import's limits or its meter. Never throws, runs no SQL, reads no file and fetches nothing.
 */
export function fromSql(source, limits, { title } = {}) {
  const meter = meterFor(limits);
  const src = (typeof source === 'string' ? source : '').replace(/^\uFEFF/, '');
  const { out: tokens, stop } = tokenize(src, meter);
  const tables = new Map();
  const byName = new Map();
  const notices = [];
  const kinds = new Set();
  let why = null;
  const key = (parts) => parts.map((p) => p.toLowerCase()).join('.');
  const find = (parts) => tables.get(key(parts)) ?? (parts.length === 1 ? byName.get(key(parts)) : undefined);
  const word = (i, ...ups) => tokens[i] !== undefined && ups.includes(tokens[i].up);
  const open = (i, end) => {
    while (i < end && tokens[i].v !== '(') i++;
    return i;
  };
  // A dotted name from i: { parts, i } past it.
  function qname(i) {
    const parts = [];
    while (tokens[i] && (tokens[i].k === 'word' || tokens[i].k === 'id')) {
      parts.push(unquote(tokens[i++]));
      if (tokens[i]?.v !== '.') break;
      i++;
    }
    return { parts, i };
  }
  // The tokens inside the ( at i, split at its own commas: { list: [[a, b], …], i } with i past its ).
  function items(i, end) {
    const list = [];
    let depth = 0;
    let from = i + 1;
    for (; i < end; i++) {
      depth += nest(tokens[i]);
      if (depth === 0 && tokens[i].v === ')') {
        list.push([from, i]);
        return { list, i: i + 1 };
      }
      if (depth === 1 && tokens[i].v === ',') {
        list.push([from, i]);
        from = i + 1;
      }
    }
    why ??= { line: tokens[end - 1].line, why: 'a ( that is never closed' };
    list.push([from, end]);
    return { list, i: end };
  }
  const names = (i, end) => (tokens[i]?.v === '(' ? items(i, end).list.map(([a, b]) => (b === a + 1 ? unquote(tokens[a]) : joined(tokens, a, b))) : []);
  const column = (table, n) => table.columns.find((c) => c.name.toLowerCase() === n.toLowerCase()) ?? {};
  // A table constraint from a to b, read into `table`; false when it is a column.
  function constraint(table, a, b) {
    const label = word(a, 'CONSTRAINT') && tokens[a + 1] ? unquote(tokens[a + 1]) : '';
    if (label) a += 2;
    const at = open(a, b);
    if (word(a, 'PRIMARY')) for (const n of names(at, b)) Object.assign(column(table, n), { pk: true, nulls: 'no' });
    else if (word(a, 'FOREIGN')) {
      const past = items(at, b).i;
      const target = qname(past + (word(past, 'REFERENCES') ? 1 : 0));
      const to = names(target.i, b);
      names(at, b).forEach((n, k) => Object.assign(column(table, n), { fk: { parts: target.parts, col: to[k] ?? '' } }));
    } else if (word(a, 'UNIQUE', 'KEY', 'INDEX', 'FULLTEXT', 'SPATIAL')) {
      const cols = names(at, b);
      const named = at > a && !word(at - 1, 'UNIQUE', 'KEY', 'INDEX') ? unquote(tokens[at - 1]) : label;
      if (word(a, 'UNIQUE') && cols.length === 1 && column(table, cols[0]).name) column(table, cols[0]).uk = true;
      else table.indexes.push({ name: named, cols, unique: word(a, 'UNIQUE') });
    } else return word(a, 'CHECK', 'EXCLUDE');
    return true;
  }
  function columnOf(table, a, b) {
    const col = { name: unquote(tokens[a]), type: '', nulls: '', def: '', desc: tokens[a].note };
    let i = a + 1;
    // Tokens up to the next STOP word outside ( ), as text.
    const scan = () => {
      const from = i;
      for (let depth = 0; i < b && (depth > 0 || i === from || !STOP.has(tokens[i].up)); i++) depth += nest(tokens[i]);
      return joined(tokens, from, i);
    };
    if (i < b && !STOP.has(tokens[i].up)) col.type = scan();
    while (i < b) {
      const tok = tokens[i++];
      if (tok.up === 'NOT' && word(i, 'NULL')) (col.nulls = 'no'), i++;
      else if (tok.up === 'NULL' && !col.nulls) col.nulls = 'yes';
      else if (tok.up === 'DEFAULT' && i < b) col.def = scan();
      else if (tok.up === 'PRIMARY') Object.assign(col, { pk: true, nulls: 'no' });
      else if (tok.up === 'UNIQUE') col.uk = true;
      else if (tok.up === 'REFERENCES') {
        const target = qname(i);
        col.fk = { parts: target.parts, col: names(target.i, b)[0] ?? '' };
        i = target.i;
      } else if (tok.up === 'COMMENT' && tokens[i]?.k === 'str') col.desc = unquote(tokens[i++]);
      else if (tok.v === '(') {
        // A CHECK or GENERATED expression: passed to its ), counted, never recursed into.
        for (let depth = 1; i < b && depth > 0; i++) depth += nest(tokens[i]);
      }
    }
    table.columns.push(col);
  }
  // One notice per kind of statement skipped, for the first 32 kinds; the rest share one.
  const skip = (named, line) => {
    // Named by SQL's own words.
    const kind = (kinds.size < 32 || kinds.has(named)) && named.split(' ').every((one) => STATEMENTS.has(one)) ? named : 'Other';
    if (kinds.has(kind)) return;
    kinds.add(kind);
    notices.push({ code: SKIPPED, path: '', line, fix: `${kind} statements are not read: this reads table definitions only, and nothing is run` });
  };

  // Each statement up to its ; outside ( ).
  for (let s = 0; s < tokens.length; ) {
    let end = s;
    for (let depth = 0; end < tokens.length && !(depth === 0 && tokens[end].v === ';'); end++) depth += nest(tokens[end]);
    let i = s;
    const create = word(i, 'CREATE');
    if (create) while (word(++i, 'OR', 'REPLACE', 'GLOBAL', 'LOCAL', 'TEMP', 'TEMPORARY', 'UNLOGGED'));
    const named = create && word(i, 'TABLE') ? qname(i + (word(i + 1, 'IF') ? 4 : 1)) : null;
    if (named?.parts.length && tokens[named.i]?.v === '(') {
      const table = { parts: named.parts, desc: tokens[s].note, columns: [], indexes: [], line: tokens[s].line };
      tables.set(key(named.parts), table);
      if (!byName.has(key(named.parts.slice(-1)))) byName.set(key(named.parts.slice(-1)), table);
      const body = items(named.i, end);
      for (const [a, b] of body.list) if (a < b && !constraint(table, a, b)) columnOf(table, a, b);
      // A MySQL table option COMMENT = '…' after the ).
      for (let j = body.i; j < end; j++) if (word(j, 'COMMENT') && tokens[j + 1]?.v === '=' && tokens[j + 2]?.k === 'str') table.desc = unquote(tokens[j + 2]);
    } else if (create && (word(i, 'INDEX') || (word(i, 'UNIQUE') && word(i + 1, 'INDEX')))) {
      let on = i;
      while (on < end && !word(on, 'ON')) on++;
      const target = qname(on + (word(on + 1, 'ONLY') ? 2 : 1));
      const label = !word(on - 1, 'INDEX', 'CONCURRENTLY', 'EXISTS') ? unquote(tokens[on - 1]) : '';
      if (on < end) find(target.parts)?.indexes.push({ name: label, cols: names(open(target.i, end), end), unique: word(i, 'UNIQUE') });
    } else if (word(s, 'COMMENT') && word(s + 1, 'ON') && word(s + 2, 'TABLE', 'COLUMN') && word(end - 2, 'IS')) {
      const { parts } = qname(s + 3);
      const desc = tokens[end - 1].k === 'str' ? unquote(tokens[end - 1]) : '';
      const table = find(word(s + 2, 'TABLE') ? parts : parts.slice(0, -1));
      const target = table && word(s + 2, 'COLUMN') ? table.columns.find((c) => c.name.toLowerCase() === parts.at(-1).toLowerCase()) : table;
      if (target) target.desc = desc;
    } else if (s < end) skip(named ? 'CREATE TABLE AS' : create ? `CREATE ${tokens[i]?.up || ''}`.trim() : tokens[s].up || tokens[s].v, tokens[s].line);
    s = end + 1;
  }

  // Written. What was read before a cut is kept: its tokens are charged already.
  const readOver = meter.over;
  const pay = (n) => readOver || meter.spend(n);
  const blocks = [];
  const ids = new Set();
  for (const table of tables.values()) {
    const base = key(table.parts).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'table';
    let id = base;
    for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
    ids.add(id);
    table.id = id;
  }
  const cell = (s) => (s && pay(s.length) ? t(words(s)) : []);
  const keyCell = (c) => {
    const tags = [c.pk ? 'PK' : '', c.uk ? 'UK' : '', c.fk ? 'FK → ' : ''].filter(Boolean).join(', ');
    if (!c.fk) return tags ? t(tags) : [];
    const to = find(c.fk.parts);
    const label = words([...c.fk.parts, c.fk.col].filter(Boolean).join('.'));
    const href = to ? safeUrl(`#${to.id}`) : null;
    return t(tags).concat(href ? [{ type: 'link', href, children: t(label) }] : t(label));
  };
  let cutAt = null;
  if (tables.size) blocks.push({ type: 'heading', level: 1, content: t('Tables') });
  for (const table of tables.values()) {
    if (!pay(CELL_WORK * (1 + (table.columns.length + 1) * 6 + table.indexes.length))) {
      cutAt = table.line;
      break;
    }
    blocks.push({ type: 'heading', level: 2, id: table.id, content: t(words(table.parts.join('.'))) });
    if (table.desc) blocks.push(para(words(table.desc)));
    if (table.columns.length) {
      const rows = table.columns.map((c) => [t(words(c.name)), cell(c.type), c.nulls ? t(c.nulls) : [], cell(c.def), keyCell(c), cell(c.desc)]);
      blocks.push({ type: 'table', head: ['Column', 'Type', 'Null', 'Default', 'Key', 'Description'].map((h) => t(h)), rows });
    }
    if (table.indexes.length) {
      const list = table.indexes.map((x) => ({ content: t(words(`${x.name || 'unnamed'} on (${x.cols.join(', ')})${x.unique ? ', unique' : ''}`)) }));
      blocks.push(para('Indexes:'), { type: 'list', ordered: false, items: list });
    }
  }
  if (!tables.size && !readOver) notices.push({ code: NO_TABLES, path: '', line: 1, fix: 'this file has no CREATE TABLE statement, so the doc is empty' });
  if (readOver || cutAt !== null) {
    blocks.push(para(CUT));
    notices.push(budgetNotice(meter, `/blocks/${blocks.length - 1}`, stop?.line ?? cutAt ?? 1, newlines(src) + 1));
  } else if (stop || why) {
    const at = stop ?? why;
    notices.push({ code: SYNTAX, path: '', line: at.line, fix: `the schema was read up to here: ${at.why}` });
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
