// SPDX-License-Identifier: Apache-2.0
// `portable-doc strings`: a doc's words out as XLIFF 2.0 or gettext PO for translation tools, and the translation back in.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { loadDoc } from '../load-doc.js';
import { UsageError, errorLine, parseArgs, readUtf8, readWords, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 7.655;
export const synopsis = '<export or import> <doc> [file]';
export const summary = 'export a doc\'s words as XLIFF or PO for translation tools, and import the translation back';
export const usage = `Usage: portable-doc strings export <doc> --to <lang> [--format xliff|po] [-o <file>]
       portable-doc strings import <doc> <translation> [--to <lang>] [-o <file>]

export writes one unit per text a reader sees (title, headings, paragraphs, list items, table
cells, alt, caption), keyed by its JSON pointer, with the block type as a note. Marks, links and
inline nodes are placeholders: <pc>/<ph> in XLIFF 2.0, <1>…</1> and <2/> in PO; keep them in the
translation and they come back. Code, terminal, diff, equation and filetree blocks are left out.
import reads an XLIFF or PO file (by its content) and puts each translation at its pointer, sets
meta.lang, and keeps ids and structure. A unit with no translation, or with bad placeholders, keeps
its source words; one whose source changed since export is left alone; each is listed on stderr.
  --to <lang>       the target language (export: required; import: overrides the file's)
  --format F        xliff (the default) or po
  -o <file>         write here instead of stdout
Exit: 0 written, 1 the translated doc does not validate (nothing written), 2 usage error,
unreadable file, bad JSON or not a doc.`;

const flags = { '--to': 'to=', '--format': 'format=', '-o': 'out=', '--output': 'out=' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
export const LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;
/** Keys whose string a reader sees, wherever they sit: an image's alt, a figure's caption. */
const TEXT_KEYS = new Set(['alt', 'caption', 'title', 'text']);
/** Blocks whose strings are code or maths, not words to translate. */
const NOT_WORDS = new Set(['code', 'code-tabs', 'diff', 'equation', 'filetree', 'terminal']);
/** Inline nodes that hold words in children: a list holding one of them, or a text leaf, is an inline run. */
const WRAPS = new Set(['strong', 'bold', 'em', 'italic', 'strike', 's', 'strikethrough', 'underline', 'link']);
const step = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');
const unstep = (s) => s.replace(/~1/g, '/').replace(/~0/g, '~');
const leafKey = (n) => (n.type !== 'text' ? null : typeof n.value === 'string' ? 'value' : typeof n.text === 'string' ? 'text' : null);
const isRun = (v) => Array.isArray(v) && v.length > 0 && v.every((n) => isMap(n) && typeof n.type === 'string') && v.some((n) => leafKey(n) || WRAPS.has(n.type));

/**
 * An inline run as tokens ({ text } | { open } | { close } | { ph }, ids from 1) and the node each
 * id stands for: a text leaf with more than its words (marks, an id), a node with children, or
 * any other inline node, kept whole.
 */
function encode(nodes) {
  const tokens = [];
  const nodesById = new Map();
  const walk = (list, depth) => {
    for (const n of list) {
      const key = leafKey(n);
      if (key && Object.keys(n).length === 2) {
        tokens.push({ text: n[key] });
        continue;
      }
      const id = nodesById.size + 1;
      if (key) nodesById.set(id, { kind: 'leaf', key, node: n });
      else if (Array.isArray(n.children) && n.children.length && n.children.every(isMap) && depth < 50) nodesById.set(id, { kind: 'wrap', node: n });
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

/** Each text a reader sees in `doc`: [{ pointer, note, tokens, nodesById }], in reading order. */
export function extract(doc) {
  const units = [];
  const walk = (node, at, type) => {
    if (isRun(node)) {
      const { tokens, nodesById } = encode(node);
      if (tokens.some((t) => t.text?.trim())) units.push({ pointer: at, note: type, tokens, nodesById });
      return;
    }
    if (Array.isArray(node)) return node.forEach((v, i) => walk(v, `${at}/${i}`, type));
    if (!isMap(node) || NOT_WORDS.has(node.type)) return;
    const here = typeof node.type === 'string' ? node.type : type;
    for (const [key, v] of Object.entries(node)) {
      if (at === '' && key === 'meta') continue;
      const p = `${at}/${step(key)}`;
      if (typeof v === 'string' && v.trim() !== '' && TEXT_KEYS.has(key)) units.push({ pointer: p, note: at === '' ? key : here, tokens: [{ text: v }], nodesById: new Map(), plain: true });
      else walk(v, p, here);
    }
  };
  walk(doc, '', 'doc');
  return units;
}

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

// XLIFF 2.0.
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unxml = (s) => s.replace(/&(lt|gt|amp|quot|apos|#[0-9]+|#x[0-9A-Fa-f]+);/g, (m, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" })[e] ?? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))));
const xliffText = (tokens) => tokens.map((t) => (t.text !== undefined ? xml(t.text) : t.ph ? `<ph id="${t.ph}"/>` : t.open ? `<pc id="${t.open}">` : '</pc>')).join('');

function toXliff(units, from, to, original) {
  const body = units.map((u, i) => `    <unit id="u${i + 1}" name="${xml(u.pointer)}">\n      <notes><note category="type">${xml(u.note)}</note></notes>\n      <segment>\n        <source>${xliffText(u.tokens)}</source>\n      </segment>\n    </unit>\n`);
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
function readXliff(text) {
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

function toPo(units, from, to) {
  const head = `msgid ""\nmsgstr ""\n"Language: ${to}\\n"\n"MIME-Version: 1.0\\n"\n"Content-Type: text/plain; charset=UTF-8\\n"\n"Content-Transfer-Encoding: 8bit\\n"\n"X-Source-Language: ${from}\\n"\n`;
  return [head, ...units.map((u) => `#. ${u.note.replace(/\n/g, ' ')}\nmsgctxt ${poQuote(u.pointer)}\nmsgid ${poQuote(poText(u.tokens))}\nmsgstr ""\n`)].join('\n');
}
function poTokens(s) {
  const tokens = [];
  for (const [, close, open, ph, text] of s.matchAll(/<\/([0-9]+)>|<([0-9]+)>|<([0-9]+)\/>|([^<]+|<)/g)) {
    if (text !== undefined) tokens.push({ text: text.replace(/&(lt|amp);/g, (_, e) => (e === 'lt' ? '<' : '&')) });
    else tokens.push(close ? { close: Number(close) } : open ? { open: Number(open) } : { ph: Number(ph) });
  }
  return tokens;
}
function readPo(text) {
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

/** `doc` with each translation in `file` (read) put at its pointer: { doc, untranslated, stale, bad: [[pointer, why]] }. */
export function applyStrings(doc, file, lang) {
  const out = structuredClone(doc);
  const untranslated = [];
  const stale = [];
  const bad = [];
  const units = extract(doc);
  const known = new Set(units.map((u) => u.pointer));
  for (const u of units) {
    const entry = file.entries.get(u.pointer);
    if (!entry) { untranslated.push(u.pointer); continue; }
    let value;
    try {
      if (!sameTokens(file.tokens(entry.source), u.tokens)) { stale.push(u.pointer); continue; }
      if (entry.target.trim() === '') { untranslated.push(u.pointer); continue; }
      value = build(file.tokens(entry.target), u.nodesById, u.plain);
    } catch (error) {
      bad.push([u.pointer, error.message]);
      continue;
    }
    const steps = u.pointer.split('/').slice(1).map(unstep);
    const parent = steps.slice(0, -1).reduce((n, k) => n[k], out);
    parent[steps.at(-1)] = value;
  }
  for (const pointer of file.entries.keys()) if (!known.has(pointer)) stale.push(pointer);
  if (isMap(out)) out.meta = { ...(isMap(out.meta) ? out.meta : {}), lang };
  return { doc: out, untranslated, stale, bad };
}

/** What `strings export` writes for `doc`: { text, units }, units the count; `original` is XLIFF's file name. */
export function exportText(doc, format, to, original) {
  const from = isMap(doc) && isMap(doc.meta) && typeof doc.meta.lang === 'string' && LANG.test(doc.meta.lang) ? doc.meta.lang : 'en';
  const units = extract(doc);
  return { text: format === 'po' ? toPo(units, from, to) : toXliff(units, from, to, original), units: units.length };
}

/** A translation file's text read, XLIFF or PO by its content: { lang, entries, tokens }. */
export const readFile = (text) => (/^\s*(<\?xml|<xliff)/.test(text) ? readXliff(text) : readPo(text));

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
    if (format !== 'xliff' && format !== 'po') throw new UsageError(`--format takes xliff or po, not "${shown(format)}"`);
    const { text, units } = exportText(doc, format, opts.to, path.basename(docFile));
    write(text, opts.out, io, docFile);
    if (opts.out !== undefined && opts.out !== '-') io.stderr(`wrote ${shown(opts.out)}: ${units} ${units === 1 ? 'unit' : 'units'}\n`);
    return 0;
  }
  if (opts.format !== undefined) throw new UsageError('import reads the format from the file; --format is for export');
  let text;
  try {
    text = readUtf8(other).replace(/^﻿/, '');
  } catch (error) {
    return io.stderr(`${shown(other)}: ${readWords(error)}\n`), 2;
  }
  const file = readFile(text);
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
alt and caption), keyed by its JSON pointer, with the block type as a note;
code, terminal, diff, equation and filetree blocks are left out. \`--format po\` writes PO,
the pointer as each entry's \`msgctxt\`. Marks, links and other inline nodes are
placeholders, \`<pc id="1">…</pc>\` and \`<ph id="2"/>\` in XLIFF and
\`<1>…</1>\` and \`<2/>\` in PO; a translator keeps them around the right words
and they come back as they were. \`strings import\` reads the file (XLIFF or PO,
by its content), puts each translation at its pointer, sets \`meta.lang\` to the
file's target language (or \`--to\`) and keeps ids and structure. A unit with no
translation (or a fuzzy PO entry), or whose placeholders do not match the
source, keeps its source words; one whose source changed since the export is
left alone; each is listed on stderr. Exit 0 when written, 1 when the
translated doc does not validate (its errors are listed and nothing is
written), 2 for a usage error, an unreadable file, bad JSON or a file that is
not a doc.`;
