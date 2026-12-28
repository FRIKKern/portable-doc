// SPDX-License-Identifier: Apache-2.0
// `portable-doc strings`: a doc's words out as XLIFF 2.0, gettext PO or a CSV spreadsheet for translators, and the translation back in.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { csvRow } from '../csv.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, errorLine, parseArgs, readUtf8, readWords, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 7.655;
export const synopsis = '<export or import> <doc> [file]';
export const summary = 'export a doc\'s words as XLIFF, PO or CSV for translators, and import the translation back';
export const usage = `Usage: portable-doc strings export <doc> --to <lang> [--format xliff|po|csv] [-o <file>]
       portable-doc strings import <doc> <translation> [--to <lang>] [-o <file>]

export writes one unit per text a reader sees (title, headings, paragraphs, list items, table
cells, tab labels, expandable summaries, quote sources, button and note labels, bylines, alt,
caption), keyed by its JSON pointer, with the block type as a note. Marks, links and
inline nodes are placeholders: <pc>/<ph> in XLIFF 2.0, <1>…</1> and <2/> in PO and CSV; keep them
in the translation and they come back. Code, terminal, diff, equation and filetree blocks are left
out, and so is a label, quote source, byline item, plain list item or plain table cell that is only
an address, a number or an ISO date. Code inside a sentence is not translated either: it is a
placeholder, and the note shows the code it stands for. CSV is a spreadsheet: columns id, type,
source, target and note, UTF-8 with a BOM.
import reads an XLIFF, PO or CSV file (by its content; a CSV by its header row, separated by
commas, semicolons or tabs) and puts each translation at its pointer, sets
meta.lang, and keeps ids and structure. A unit with no translation, or with bad placeholders, keeps
its source words; one whose source changed since export is left alone; each is listed on stderr.
  --to <lang>          the target language (export: required; import: overrides the file's)
  --format F           xliff (the default), po or csv
  -o, --output <file>  write here instead of stdout
Exit: 0 written, 1 the translated doc does not validate (nothing written), 2 usage error,
unreadable file, bad JSON or not a doc.`;

export const flags = { '--to': 'to=', '--format': 'format=', '-o': 'out=', '--output': 'out=' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
export const LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;
/** Keys whose string a reader sees, wherever they sit: an image's alt, a figure's caption. */
const TEXT_KEYS = new Set(['alt', 'caption', 'title', 'text']);
const LABELS = new Set([
  'action.label', 'blockquote.cite', 'blockquote.attribution', 'quote.cite', 'quote.attribution',
  'expandable.summary', 'tabs.label', 'note.label', 'note.lead', 'notes.label', 'notes.lead', 'table.label',
]);
const STRING_ITEMS = new Set(['list', 'bulletList', 'bullet_list', 'bulleted-list', 'bulleted_list', 'numbered_list', 'ordered-list', 'byline']);
const HEADS = new Set(['columns', 'head', 'header']);
const CELLS = new Set([...HEADS, 'rows', 'cells']);
const METADATA = new Set(['meta', 'binding', 'layout', 'marks', 'attrs']);
// A byline, citation or cell can itself be an address, ISO date or number.
const machine = (s) => /^(?:(?:[a-z][\w+.-]*:\/\/|mailto:|tel:|www\.)\S+|[^\s@]+@[^\s@]+|\d{4}-\d\d-\d\d(?:T\S+)?|[+-]?\d+(?:\.\d+)?)$/i.test(s.trim());
/** Blocks whose strings are code or maths, not words to translate. */
const NOT_WORDS = new Set(['code', 'code-tabs', 'diff', 'equation', 'filetree', 'terminal']);
/** Inline nodes that hold words in children: a list holding one of them, or a text leaf, is an inline run. */
const WRAPS = new Set(['strong', 'bold', 'em', 'italic', 'strike', 's', 'strikethrough', 'underline', 'link']);
const step = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');
const unstep = (s) => s.replace(/~1/g, '/').replace(/~0/g, '~');
const leafKey = (n) => (n.type !== 'text' ? null : typeof n.value === 'string' ? 'value' : typeof n.text === 'string' ? 'text' : null);
const isRun = (v) => Array.isArray(v) && v.length > 0 && v.every((n) => isMap(n) && typeof n.type === 'string') && v.some((n) => leafKey(n) || WRAPS.has(n.type));
const isCode = (n) => n.type === 'code' || (Array.isArray(n.marks) && n.marks.some((m) => (m?.type ?? m) === 'code'));
/** The words of an inline code node, on one line for a note. */
const codeWords = (n, depth = 0) => {
  if (typeof n === 'string') return n.replace(/\s+/g, ' ');
  if (depth > 50) return '';
  if (Array.isArray(n)) return n.map((c) => codeWords(c, depth + 1)).join('');
  return isMap(n) ? codeWords([n.value, n.text].find((s) => typeof s === 'string') ?? n.children, depth + 1) : '';
};
/** A list item stored as the JSON text of an inline array, as the nodes every reader shows it as, or null for plain words. */
function storedNodes(item) {
  const text = item.trim();
  if (!text.startsWith('[')) return null;
  try {
    const nodes = JSON.parse(text);
    return Array.isArray(nodes) && isMap(nodes[0]) ? nodes : null;
  } catch {
    return null;
  }
}

/**
 * An inline run as tokens ({ text } | { open } | { close } | { ph }, ids from 1) and the node each
 * id stands for: a text leaf with more than its words (marks, an id), a node with children, or
 * any other inline node, kept whole. Code is kept whole too; `legacy` wraps it, as older exports did.
 */
function encode(nodes, legacy = false) {
  const tokens = [];
  const nodesById = new Map();
  const walk = (list, depth) => {
    for (const n of list) {
      const opaque = !legacy && isCode(n);
      const key = opaque ? null : leafKey(n);
      if (key && Object.keys(n).length === 2) {
        tokens.push({ text: n[key] });
        continue;
      }
      const id = nodesById.size + 1;
      if (key) nodesById.set(id, { kind: 'leaf', key, node: n });
      else if (!opaque && Array.isArray(n.children) && n.children.length && n.children.every(isMap) && depth < 50) nodesById.set(id, { kind: 'wrap', node: n });
      else {
        nodesById.set(id, { kind: 'ph', node: n });
        tokens.push({ ph: id });
        continue;
      }
      tokens.push({ open: id });
      if (key) tokens.push({ text: n[key] });
      else walk(n.children, depth + 1);
      tokens.push({ close: id });
    }
  };
  walk(nodes, 0);
  return { tokens, nodesById };
}

/**
 * Each text a reader sees in `doc`: [{ pointer, note, tokens, nodesById }], in reading order. With
 * `older`, also the texts that are all code, as older exports gave them, so their translations import.
 */
export function extract(doc, older = false) {
  const units = [];
  // The texts export always gave keep their XLIFF numbers, and are given whatever they hold: a date or
  // number among them may be translated in an older file. Only the newer fields leave those out.
  let number = 0;
  const plain = (value, pointer, note, existing = false) => {
    if (!value.trim()) return;
    const id = existing ? ++number : undefined;
    if (existing || !machine(value)) units.push({ pointer, note, tokens: [{ text: value }], nodesById: new Map(), plain: true, id });
  };
  // `head`: `node` is a table block's own head field, so in a run each node is one column. A row's cell
  // under a column key such as "header" is not.
  const walk = (node, at, type, field, rowKeys, head = false) => {
    const column = type === 'table' && field === 'columns';
    if (isRun(node)) {
      const unit = { pointer: at, note: type, ...encode(node), nodes: node, head };
      if (hasWords(unit.tokens)) units.push({ ...unit, id: ++number });
      else {
        const legacy = encode(node, true);
        if (hasWords(legacy.tokens)) {
          number++;
          if (older) units.push({ ...unit, ...legacy, id: number, older });
        }
      }
      // Typed columns with a text leaf already share a run. Its placeholders hide sibling labels.
      if (head && column) node.forEach((c, i) => {
        if (c.text == null && typeof c.label === 'string') plain(c.label, `${at}/${i}/label`, type);
      });
      return;
    }
    if (Array.isArray(node)) {
      const strings = (field === 'items' && STRING_ITEMS.has(type)) || (type === 'table' && CELLS.has(field));
      return node.forEach((v, i) => {
        const p = `${at}/${i}`;
        if (strings && typeof v === 'string') {
          const nodes = field === 'items' && type !== 'byline' ? storedNodes(v) : null;
          if (!nodes) return plain(v, p, type);
          if (!isRun(nodes)) return;
          const unit = { pointer: p, note: type, ...encode(nodes), nodes, stored: true };
          if (hasWords(unit.tokens) && !machine(unit.tokens.map((t) => t.text ?? '').join(''))) units.push(unit);
        } else walk(v, p, type, field, isMap(v) ? rowKeys : undefined);
      });
    }
    if (!isMap(node) || (!rowKeys && NOT_WORDS.has(node.type))) return;
    const here = !column && !rowKeys && typeof node.type === 'string' ? node.type : type;
    for (const [key, v] of Object.entries(node)) {
      if (rowKeys ? !rowKeys.has(key) : METADATA.has(key)) continue;
      if (column && key === 'label' && node.text != null) continue;
      const p = `${at}/${step(key)}`;
      if (typeof v === 'string') {
        if (key === 'attribution' && typeof node.cite === 'string' && node.cite.trim() && !machine(node.cite)) continue;
        if (TEXT_KEYS.has(key)) plain(v, p, at === '' ? key : here, true);
        else if (rowKeys || LABELS.has(`${here}.${key}`)) plain(v, p, here);
      } else {
        // A record row displays only values selected by column keys.
        const columns = here === 'table' && key === 'rows' && !node.head?.length && !node.header?.length && node.columns;
        const keyed = Array.isArray(columns) && columns.length && columns.every((c) => typeof c?.key === 'string' && c.key);
        const ownHead = !column && !rowKeys && node.type === 'table' && HEADS.has(key);
        walk(v, p, here, key, keyed ? new Set(columns.map((c) => c.key)) : undefined, ownHead);
      }
    }
  };
  walk(doc, '', 'doc');
  for (const unit of units) unit.id ??= ++number;
  return units;
}

const hasWords = (tokens) => tokens.some((t) => t.text?.trim());

/** Tokens back as nodes, or throws a plain reason when the placeholders do not match the source's. */
function build(tokens, nodesById, plain) {
  const root = { kids: [] };
  const stack = [root];
  for (const t of tokens) {
    const top = stack[stack.length - 1];
    if (t.text !== undefined) top.kids.push(t.text);
    else if (t.ph !== undefined) {
      if (nodesById.get(t.ph)?.kind !== 'ph') throw new Error(`placeholder ${t.ph} is not in the source`);
      top.kids.push(structuredClone(nodesById.get(t.ph).node));
    } else if (t.open !== undefined) {
      const kind = nodesById.get(t.open)?.kind;
      if (kind !== 'leaf' && kind !== 'wrap') throw new Error(`placeholder ${t.open} is not in the source`);
      stack.push({ id: t.open, kids: [] });
    } else {
      if (stack.length === 1 || (t.close !== null && t.close !== top.id)) throw new Error(`${t.close === null ? '</pc>' : `</${t.close}>`} closes nothing open`);
      stack.pop();
      const { kind, key, node } = nodesById.get(top.id);
      if (kind === 'leaf') {
        if (top.kids.some((k) => typeof k !== 'string')) throw new Error(`placeholder ${top.id} holds words only`);
        stack[stack.length - 1].kids.push({ ...structuredClone(node), [key]: top.kids.join('') });
      } else stack[stack.length - 1].kids.push({ ...structuredClone(node), children: asNodes(top.kids) });
    }
  }
  if (stack.length > 1) throw new Error(`placeholder ${stack[stack.length - 1].id} is not closed`);
  return plain ? root.kids.join('') : asNodes(root.kids);
}
const asNodes = (kids) => kids.reduce((out, k) => (typeof k !== 'string' ? [...out, k] : k === '' ? out : typeof out.at(-1) === 'string' ? [...out.slice(0, -1), out.at(-1) + k] : [...out, k]), []).map((k) => (typeof k === 'string' ? { type: 'text', value: k } : k));
const sameTokens = (a, b) => JSON.stringify(merged(a)) === JSON.stringify(merged(b));
// Adjacent words joined, and a close without its id (XLIFF's </pc>), so a file's source and the doc's compare.
const merged = (tokens) => tokens.reduce((out, t) => (t.text === undefined ? [...out, t.close !== undefined ? { close: 0 } : t] : t.text === '' ? out : out.at(-1)?.text !== undefined ? [...out.slice(0, -1), { text: out.at(-1).text + t.text }] : [...out, t]), []);
/** What stands at the top level of `tokens`, in order: each placeholder's id, and 'text' for words between them. */
function places(tokens) {
  let depth = 0;
  return merged(tokens).flatMap((t) => {
    if (t.close !== undefined) return depth--, [];
    const here = depth === 0 ? [t.open ?? t.ph ?? 'text'] : [];
    if (t.open !== undefined) depth++;
    return here;
  });
}
/** Throws when a table head's translation loses, adds or moves a column: its labels and rows go by place. */
function keepsColumns(source, target, before, after) {
  const [want, got] = [places(source), places(target)];
  const lost = want.find((id) => id !== 'text' && !got.includes(id));
  if (lost) throw new Error(`placeholder ${lost} is missing`);
  if (after.length !== before.length || want.join() !== got.join()) throw new Error('the placeholders do not keep the table columns in place');
}

// What each code placeholder of a unit stands for, for the note a translator reads.
const codeNotes = (u, tag) => [...u.nodesById].filter(([, n]) => n.kind === 'ph' && isCode(n.node)).map(([id, n]) => `${tag(id)} ${shape(n)}`);

// XLIFF 2.0.
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unxml = (s) => s.replace(/&(lt|gt|amp|quot|apos|#[0-9]+|#x[0-9A-Fa-f]+);/g, (m, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[e] ?? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
const xliffText = (tokens) => tokens.map((t) => (t.text !== undefined ? xml(t.text) : t.ph ? `<ph id="${t.ph}"/>` : t.open ? `<pc id="${t.open}">` : '</pc>')).join('');

export function toXliff(units, from, to, original) {
  const body = units.map((u, i) => `    <unit id="u${u.id ?? i + 1}" name="${xml(u.pointer)}">\n      <notes><note category="type">${xml(u.note)}</note>${codeNotes(u, (id) => `<ph id="${id}"/>`).map((n) => `<note category="code">${xml(n)}</note>`).join('')}</notes>\n      <segment>\n        <source>${xliffText(u.tokens)}</source>\n      </segment>\n    </unit>\n`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0" srcLang="${xml(from)}" trgLang="${xml(to)}">\n  <file id="f1" original="${xml(original)}">\n${body.join('')}  </file>\n</xliff>\n`;
}

const attr = (tag, name) => {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(tag);
  return m ? unxml(m[2] ?? m[3]) : undefined;
};
function xliffTokens(s) {
  const tokens = [];
  for (const [, cdata, tag, text] of s.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>|(<[^>]*>)|([^<]+)/g)) {
    if (cdata !== undefined || text !== undefined) tokens.push({ text: cdata ?? unxml(text) });
    else if (/^<\/pc\s*>$/.test(tag)) tokens.push({ close: null });
    else if (/^<(pc|ph)\s/.test(tag)) tokens.push({ [tag.startsWith('<pc') && !tag.endsWith('/>') ? 'open' : 'ph']: Number(attr(tag, 'id')) });
    else throw new Error(`${shown(tag)} is not a placeholder strings reads`);
  }
  return tokens;
}
export function readXliff(text) {
  const entries = new Map();
  for (const [, open, body] of text.matchAll(/(<unit\b[^>]*>)([\s\S]*?)<\/unit>/g)) {
    const part = (name) => [...body.matchAll(new RegExp(`<${name}\\b[^>]*?(?:/>|>([\\s\\S]*?)</${name}>)`, 'g'))].map((m) => m[1] ?? '');
    const pointer = attr(open, 'name');
    if (pointer !== undefined) entries.set(pointer, { source: part('source').join(''), target: /<target\b/.test(body) ? part('target').join('') : '' });
  }
  return { lang: attr(/<xliff\b[^>]*>/.exec(text)?.[0] ?? '', 'trgLang'), entries, tokens: xliffTokens };
}

// gettext PO. Tags are <1>, </1> and <2/>; a literal "<" that would read as one is written &lt;, so "&lt;" and "&amp;" are written with &amp;.
const poText = (tokens) => tokens.map((t) => (t.text !== undefined ? t.text.replace(/&(?=(?:lt|amp);)/g, '&amp;').replace(/<(?=\/?[0-9]+\/?>)/g, '&lt;') : t.ph ? `<${t.ph}/>` : t.open ? `<${t.open}>` : `</${t.close}>`)).join('');
const poQuote = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}"`;
const poUnquote = (s) => s.slice(1, -1).replace(/\\(.)/g, (_, c) => ({ n: '\n', r: '\r', t: '\t' })[c] ?? c);

export function toPo(units, from, to) {
  const head = `msgid ""\nmsgstr ""\n"Language: ${to}\\n"\n"MIME-Version: 1.0\\n"\n"Content-Type: text/plain; charset=UTF-8\\n"\n"Content-Transfer-Encoding: 8bit\\n"\n"X-Source-Language: ${from}\\n"\n`;
  return [head, ...units.map((u) => `#. ${[u.note.replace(/\n/g, ' '), ...codeNotes(u, (id) => `<${id}/>`)].join('\n#. ')}\nmsgctxt ${poQuote(u.pointer)}\nmsgid ${poQuote(poText(u.tokens))}\nmsgstr ""\n`)].join('\n');
}
function poTokens(s) {
  const tokens = [];
  for (const [, close, open, ph, text] of s.matchAll(/<\/([0-9]+)>|<([0-9]+)>|<([0-9]+)\/>|([^<]+|<)/g)) {
    if (text !== undefined) tokens.push({ text: text.replace(/&(lt|amp);/g, (_, e) => (e === 'lt' ? '<' : '&')) });
    else tokens.push(close ? { close: Number(close) } : open ? { open: Number(open) } : { ph: Number(ph) });
  }
  return tokens;
}
export function readPo(text) {
  const entries = new Map();
  let lang;
  for (const block of text.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const fields = {};
    let last = null;
    for (const line of block.split('\n')) {
      const m = /^(msgctxt|msgid|msgstr(?:\[0\])?)\s+(".*")\s*$/.exec(line);
      if (m) fields[(last = m[1].replace('[0]', ''))] = poUnquote(m[2]);
      else if (/^".*"\s*$/.test(line) && last) fields[last] += poUnquote(line.trim());
      else if (/^#,.*\bfuzzy\b/.test(line)) fields.fuzzy = true;
    }
    if (fields.msgid === '' && fields.msgctxt === undefined) lang = /^Language:\s*(\S+)/m.exec(fields.msgstr ?? '')?.[1];
    else if (fields.msgctxt !== undefined) entries.set(fields.msgctxt, { source: fields.msgid ?? '', target: fields.fuzzy ? '' : (fields.msgstr ?? '') });
  }
  return { lang, entries, tokens: poTokens };
}

// CSV for a spreadsheet: one row per unit, text in the PO form. A cell a spreadsheet would run as a
// formula gets a leading ' (csv.js), and so does one starting with ', so import takes exactly one off.
const sheetCell = (s) => (s.startsWith("'") ? `'${s}` : s);
const unsheet = (s) => (/^'['=+\-@\t\r]/.test(s) ? s.slice(1) : s);
const shape = ({ kind, node }) => (kind === 'ph' && isCode(node) ? `code \`${codeWords(node)}\`` : kind !== 'leaf' ? node.type : (Array.isArray(node.marks) ? node.marks.map((m) => (isMap(m) ? m.type : m)).filter((t) => typeof t === 'string').join('+') : '') || 'text');

function toCsv(units, from, to) {
  const note = (u) => [...u.nodesById].map(([id, n]) => `${n.kind === 'ph' ? `<${id}/>` : `<${id}>`} ${shape(n)}`).join(', ');
  const head = csvRow(['id', 'type', `source (${from})`, `target (${to})`, 'note']);
  return `\uFEFF${head}${units.map((u) => csvRow([u.pointer, u.note, sheetCell(poText(u.tokens)), '', note(u)])).join('')}`;
}
/** `text` as rows of cells, RFC 4180: quoted cells may hold `sep`, quotes doubled and line breaks; rows end in CRLF, LF or CR. */
function csvRows(text, sep) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') (cell += '"'), i++;
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) row.push(cell), (cell = '');
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      rows.push([...row, cell]), (row = []), (cell = '');
    } else cell += c;
  }
  if (cell !== '' || row.length) rows.push([...row, cell]);
  return rows;
}
function readCsv(text, name) {
  const first = text.split(/\r\n|\n|\r/, 1)[0];
  const sep = [';', '\t'].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a), ',');
  const [head, ...rows] = csvRows(text, sep);
  const [id, source, target] = ['id', 'source', 'target'].map((col) => head.findIndex((h) => new RegExp(`^\\s*${col}\\b`, 'i').test(h)));
  if (id < 0 || source < 0 || target < 0) throw new UsageError(`${shown(name)}: a CSV needs id, source and target columns`);
  const entries = new Map();
  for (const row of rows) if (row[id]?.trim()) entries.set(row[id].trim(), { source: unsheet(row[source] ?? ''), target: unsheet(row[target] ?? '') });
  return { lang: /\(\s*([^()\s]+)\s*\)/.exec(head[target])?.[1], entries, tokens: poTokens };
}

/** `doc` with each translation in `file` (read) put at its pointer: { doc, applied (how many), untranslated, stale, bad: [[pointer, why]] }. */
export function applyStrings(doc, file, lang) {
  const out = structuredClone(doc);
  const untranslated = [];
  const stale = [];
  const bad = [];
  let applied = 0;
  const units = extract(doc, true);
  const known = new Set(units.map((u) => u.pointer));
  for (const u of units) {
    const entry = file.entries.get(u.pointer);
    if (!entry) {
      if (!u.older) untranslated.push(u.pointer);
      continue;
    }
    let value;
    try {
      const source = file.tokens(entry.source);
      let encoding = u;
      // An older file may wrap inline code instead of using a placeholder.
      if (!sameTokens(source, u.tokens)) {
        encoding = u.nodes && encode(u.nodes, true);
        if (!encoding || !sameTokens(source, encoding.tokens)) { stale.push(u.pointer); continue; }
      }
      if (entry.target.trim() === '') { untranslated.push(u.pointer); continue; }
      const target = file.tokens(entry.target);
      value = build(target, encoding.nodesById, u.plain);
      if (u.head) keepsColumns(encoding.tokens, target, u.nodes, value);
      // An empty array would be shown as the text [].
      if (u.stored) value = value.length ? JSON.stringify(value) : '';
    } catch (error) {
      bad.push([u.pointer, error.message]);
      continue;
    }
    const steps = u.pointer.split('/').slice(1).map(unstep);
    const parent = steps.slice(0, -1).reduce((n, k) => n[k], out);
    parent[steps.at(-1)] = value;
    applied++;
  }
  for (const pointer of file.entries.keys()) if (!known.has(pointer)) stale.push(pointer);
  if (isMap(out)) out.meta = { ...(isMap(out.meta) ? out.meta : {}), lang };
  return { doc: out, applied, untranslated, stale, bad };
}

function write(text, out, io, input) {
  if (out === undefined || out === '-') return void io.stdout(text);
  if (sameFile(input, out)) throw new UsageError(`-o ${shown(out)} is the input doc; give another file`);
  try {
    fs.writeFileSync(out, text);
  } catch (error) {
    throw new UsageError(`cannot write ${shown(out)}: ${writeWords(error)}`);
  }
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const [way, docFile, other, ...rest] = files;
  if (way !== 'export' && way !== 'import') throw new UsageError(way === undefined ? 'give export or import' : `strings takes export or import, not "${shown(way)}"`);
  if (docFile === undefined || (way === 'import' && other === undefined)) throw new UsageError(way === 'export' ? 'give the doc to export' : 'give the doc and the translation file');
  if ((way === 'export' ? other : rest[0]) !== undefined) throw new UsageError('too many files');
  if ([docFile, other].includes('-')) throw new UsageError('strings reads files, not stdin');
  if (way === 'export' && opts.to === undefined) throw new UsageError('export needs --to <lang>');
  if (opts.to !== undefined && !LANG.test(opts.to)) throw new UsageError(`--to takes a language tag such as nb or pt-BR, not "${shown(opts.to)}"`);
  const input = await loadDoc(docFile, io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const doc = input.doc;
  if (way === 'export') {
    const format = opts.format ?? 'xliff';
    if (!['xliff', 'po', 'csv'].includes(format)) throw new UsageError(`--format takes xliff, po or csv, not "${shown(format)}"`);
    const from = isMap(doc) && isMap(doc.meta) && typeof doc.meta.lang === 'string' && LANG.test(doc.meta.lang) ? doc.meta.lang : 'en';
    const units = extract(doc);
    write(format === 'csv' ? toCsv(units, from, opts.to) : format === 'po' ? toPo(units, from, opts.to) : toXliff(units, from, opts.to, path.basename(docFile)), opts.out, io, docFile);
    if (opts.out !== undefined && opts.out !== '-') io.stderr(`wrote ${shown(opts.out)}: ${units.length} ${units.length === 1 ? 'unit' : 'units'}\n`);
    return 0;
  }
  if (opts.format !== undefined) throw new UsageError('import reads the format from the file; --format is for export');
  let text;
  try {
    text = readUtf8(other).replace(/^﻿/, '');
  } catch (error) {
    return io.stderr(`${shown(other)}: ${readWords(error)}\n`), 2;
  }
  const file = /^\s*(<\?xml|<xliff)/.test(text) ? readXliff(text) : /^"?id"?[,;\t]/i.test(text) ? readCsv(text, other) : readPo(text);
  const lang = opts.to ?? file.lang;
  if (lang === undefined || !LANG.test(lang)) throw new UsageError(`${shown(other)} names no target language; give --to <lang>`);
  const result = applyStrings(doc, file, lang);
  for (const p of result.untranslated) io.stderr(`untranslated: ${shown(p)}, source words kept\n`);
  for (const p of result.stale) io.stderr(`stale: ${shown(p)}, its source changed since export; export again\n`);
  for (const [p, why] of result.bad) io.stderr(`bad: ${shown(p)}: ${shown(why)}; source words kept\n`);
  const checked = validate(result.doc);
  if (!checked.ok) {
    for (const e of checked.errors) io.stderr(`${errorLine(input.name, e)}\n`);
    return 1;
  }
  write(`${JSON.stringify(result.doc, null, 2)}\n`, opts.out, io, docFile);
  return 0;
}

export const readme = `## Strings

\`\`\`console
$ npx portable-doc strings export guide.json --to nb -o guide.nb.xlf
wrote guide.nb.xlf: 6 units
$ npx portable-doc strings import guide.json guide.nb.xlf -o guide.nb.json
untranslated: /blocks/3/caption, source words kept
\`\`\`

Translation tools such as Weblate, Crowdin, Poedit and Lokalise read XLIFF 2.0
and gettext PO, not PortableDoc JSON. \`strings export\` writes one unit per
text a reader sees (the title, headings, paragraphs, list items, table cells,
tab labels, expandable summaries, quote sources, button and note labels,
bylines, alt and caption), keyed by its JSON pointer, with the block type as a
note; code, terminal, diff, equation and filetree blocks are left out, and so is
a label, quote source, byline item, plain list item or plain table cell that is
only an address, a number or an ISO date. Code inside a sentence is not
translated either: it is a placeholder, and the note shows the code it stands
for. \`--format po\` writes PO,
the pointer as each entry's \`msgctxt\`. \`--format csv\` writes a spreadsheet
for teams without a translation tool: columns \`id\` (the pointer), \`type\`,
\`source\`, an empty \`target\` and \`note\` (what each placeholder stands for),
UTF-8 with a BOM so Excel opens it, each cell guarded against formulas. Marks,
links and other inline nodes are placeholders, \`<pc id="1">…</pc>\` and
\`<ph id="2"/>\` in XLIFF and \`<1>…</1>\` and \`<2/>\` in PO and CSV; a
translator keeps them around the right words and they come back as they were.
\`strings import\` reads the file (XLIFF or PO by its content, CSV by its header
row, separated by commas, semicolons or tabs), puts each translation at its
pointer, sets \`meta.lang\` to the file's target language (or \`--to\`) and keeps
ids and structure. A unit with no translation (or a fuzzy PO entry), or whose
placeholders do not match the source, keeps its source words; one whose source
changed since the export is left alone; each is listed on stderr. Exit 0 when
written, 1 when the translated doc does not validate (its errors are listed and
nothing is written), 2 for a usage error, an unreadable file, bad JSON or a file
that is not a doc.`;
