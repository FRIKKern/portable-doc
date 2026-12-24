// SPDX-License-Identifier: Apache-2.0
// `import wiki.html -o folder` or `import tiddlers.json -o folder`: a TiddlyWiki, one doc per tiddler.
//   a saved wiki (.html)          its tiddler stores (<script class="tiddlywiki-tiddler-store">) or its
//                                 older storeArea <div title=...><pre>...</pre></div> tiddlers
//   tiddlers.json                 an exported array of tiddler objects
//   title                         the doc's title; the file <slug of it>.json (-2, -3 for a clash)
//   tags "a [[multi word]]"       meta.tags
//   created, modified             meta.date and meta.updated (YYYYMMDDhhmmssSSS, UTC) as ISO 8601
//   $:/ tiddlers                  left out, counted (tiddlywiki_system_left_out); so are tiddlers of a
//                                 type that is not TiddlyWiki markup or Markdown (tiddlywiki_type_left_out)
// The text is read as TiddlyWiki markup: ! to !!!!!! headings, ''bold'', //italic//, `code`, ``` fences,
// * and # lists, |table| rows with |! head cells, [[Title]] and [[words|Title]] as wikilinks (an address
// as a link), [img[src]] as an image keeping its address (a bare path led by ./), <<macros>> kept as written, one
// tiddlywiki_macro_kept_as_text notice a name. It is written out as Markdown and read with readMarkdown.
// Every step (each store, each tiddler, each line) is charged on the import's one meter (import-work.js),
// and readMarkdown draws on the same meter, so a huge wiki is cut where the work passes the budget.
// The input file is the one thing read: no address is fetched, no other file opened.
// .json is a doc to convert and .html a page, so this is no row of import's table (import-formats.js):
// import alone tells a wiki by its content.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor, readMarkdown } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { notJson } from './json.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** The largest wiki read, in bytes. */
export const MAX_WIKI = 256 * 1024 * 1024;
/** What one tiddler costs the meter on top of its text: a parse and a file each, so 100,000 tiny ones are cut (about 4,000 a budget). */
export const TIDDLER_WORK = 4_000;
export const TIDDLYWIKI_MACRO_KEPT_AS_TEXT = 'tiddlywiki_macro_kept_as_text';
const MARKUP = new Set(['', 'text/vnd.tiddlywiki', 'text/x-tiddlywiki']);
const MARKDOWN = new Set(['text/markdown', 'text/x-markdown']);
// How many list levels the Markdown indents; a deeper item sits at this level.
const INDENT_CAP = 50;
const STORE = 'tiddlywiki-tiddler-store';

/** A .html file marked as TiddlyWiki, or a .json file that opens as an array of tiddlers: a wiki, not a page or doc. */
export function isTiddlyWiki(file) {
  if (typeof file !== 'string' || !/\.(?:json|html?)$/i.test(file)) return false;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(8192);
      const text = head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8');
      if (/\.json$/i.test(file)) return /^\uFEFF?\s*\[\s*\{/.test(text) && /"title"\s*:/.test(text) && /"(?:text|created|modified|tags)"\s*:\s*"/.test(text) && !/"(?:children|uid|create-time)"\s*:/.test(text);
      return /<meta\s+name="application-name"\s+content="TiddlyWiki"|class="tiddlywiki-tiddler-store"|id="storeArea"/i.test(text);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const decode = (s) =>
  s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,5}));/gi, (all, dec, hex, name) => {
    const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : -1;
    if (code >= 0) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
    return ENTITIES[name.toLowerCase()] ?? all;
  });

// Each step below reads in one pass: no run of <div, [[, <pre>, word characters or spaces is read again
// from each of its places, so a hostile page or line costs its length, not its length squared.

/** Where `<div\s[^>]*id="storeArea"` (any case) first matches in `text`, or -1. */
function storeAreaAt(text) {
  const opens = /<div\s/gi;
  const ids = /id="storeArea"/gi;
  let id = -2; // the first id="storeArea" from the open's attributes on (-1: none left)
  let gt = -2; // the first > from there (-1: none left)
  for (let m = opens.exec(text); m; m = opens.exec(text)) {
    const from = m.index + 5;
    if (id !== -1 && id < from) {
      ids.lastIndex = from;
      id = ids.exec(text)?.index ?? -1;
    }
    if (id === -1) return -1;
    if (gt !== -1 && gt < from) gt = text.indexOf('>', from);
    if (gt === -1 || gt > id) return m.index;
  }
  return -1;
}

const WORD = /[\w-]/;

/** A tag's `([\w-]+)="([^"]*)"` pairs, in order, as [all, key, value]. */
function attrsOf(tag) {
  const pairs = [];
  for (let from = 0; ; ) {
    let eq = tag.indexOf('="', from + 1);
    while (eq >= 0 && !WORD.test(tag[eq - 1])) eq = tag.indexOf('="', eq + 1);
    if (eq < 0) return pairs;
    const end = tag.indexOf('"', eq + 2);
    if (end < 0) return pairs;
    let start = eq - 1;
    while (start > from && WORD.test(tag[start - 1])) start -= 1;
    pairs.push([tag.slice(start, end + 1), tag.slice(start, eq), tag.slice(eq + 2, end)]);
    from = end + 1;
  }
}

/** What `/<pre>([\s\S]*)<\/pre>/` captures in `body`: from the first <pre> to the last </pre>; null without both. */
function preOf(body) {
  const open = body.indexOf('<pre>');
  if (open < 0) return null;
  const close = body.lastIndexOf('</pre>');
  return close >= open + 5 ? body.slice(open + 5, close) : null;
}

/** The tiddlers of a wiki's text (a saved .html or a tiddlers.json), each store and div charged on `meter`; { tiddlers, cut } or { error }. */
function tiddlersOf(text, meter) {
  if (/^\uFEFF?\s*\[/.test(text)) {
    try {
      const got = JSON.parse(text.replace(/^\uFEFF/, ''));
      return Array.isArray(got) ? { tiddlers: got, cut: false } : { error: 'not an array of tiddlers' };
    } catch {
      return { error: notJson(text.replace(/^\uFEFF/, '')) };
    }
  }
  const tiddlers = [];
  for (let at = text.indexOf(STORE); at >= 0; at = text.indexOf(STORE, at + STORE.length)) {
    const open = text.indexOf('>', at);
    const close = open < 0 ? -1 : text.indexOf('</script>', open);
    if (close < 0) break;
    if (!meter.spend(close - open)) return { tiddlers, cut: true };
    try {
      const got = JSON.parse(text.slice(open + 1, close));
      if (Array.isArray(got)) for (const t of got) tiddlers.push(t);
    } catch {
      // a store that is not JSON holds no tiddlers
    }
    at = close;
  }
  const area = storeAreaAt(text);
  for (let at = area < 0 ? -1 : text.indexOf('<div', area + 4); at >= 0; at = text.indexOf('<div', at + 4)) {
    const end = text.indexOf('</div>', at);
    if (end < 0) break;
    if (!meter.spend(end - at)) return { tiddlers, cut: true };
    const tag = text.slice(at, text.indexOf('>', at) + 1);
    const t = {};
    for (const [, key, value] of attrsOf(tag)) t[key] = decode(value);
    const body = text.slice(at + tag.length, end);
    const pre = preOf(body);
    t.text = decode(pre ?? body);
    if (typeof t.title === 'string') tiddlers.push(t);
    at = end;
    if (/^\s*<\/div>/.test(text.slice(end + 6, end + 70))) break; // the storeArea's own end
  }
  return tiddlers.length || text.includes(STORE) || area >= 0 ? { tiddlers, cut: false } : { error: 'no tiddler store in the page' };
}

/** "a [[multi word]] b" (or an array) as ['a', 'multi word', 'b']. */
export const tagsOf = (tags) => (Array.isArray(tags) ? tags.filter((t) => typeof t === 'string') : typeof tags === 'string' ? tagWords(tags) : []).filter(Boolean);

// The words `/\[\[([^\]]+)\]\]|(\S+)/g` matches, each trimmed; the first ] after each [[ is found once, not per [[.
function tagWords(tags) {
  const words = [];
  const run = /\S+/y;
  let close = -2; // the first ] from the last [[ on (-1: none left)
  for (let at = 0; at < tags.length; ) {
    if (tags.startsWith('[[', at)) {
      if (close !== -1 && close < at + 2) close = tags.indexOf(']', at + 2);
      if (close > at + 2 && tags[close + 1] === ']') {
        words.push(tags.slice(at + 2, close).trim());
        at = close + 2;
        continue;
      }
    }
    run.lastIndex = at;
    if (run.test(tags)) {
      words.push(tags.slice(at, run.lastIndex).trim());
      at = run.lastIndex;
    } else at += 1;
  }
  return words;
}

/** A YYYYMMDDhhmmssSSS stamp (UTC) as ISO 8601, .000 dropped; undefined when it is no date. */
export function isoOf(stamp) {
  const m = typeof stamp === 'string' ? /^(\d{4})(\d\d)(\d\d)(\d\d)?(\d\d)?(\d\d)?(\d{3})?$/.exec(stamp) : null;
  if (!m) return undefined;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0), +(m[7] ?? 0)));
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString().replace(/\.000Z$/, 'Z');
}

const isAddress = (s) => /^[a-z][\w+.-]*:/i.test(s);
// A bare path (beds.png) is led by ./ so the Markdown reader keeps it, as the TextBundle import does; never fetched.
const dotted = (src) => (isAddress(src) || /^[/.#?]/.test(src) ? src : `./${src}`);
const img = (alt, src) => `![${alt.replace(/[[\]\\]/g, '\\$&')}](${/[\s()<>]/.test(src) ? `<${dotted(src).replace(/[<>]/g, '')}>` : dotted(src)})`;
const link = (words, target, cell) => {
  const t = target.trim();
  if (isAddress(t)) return `[${(words ?? t).replace(/[[\]\\]/g, '\\$&')}](${/[\s()<>]/.test(t) ? `<${t.replace(/[<>]/g, '')}>` : t})`;
  return words && !cell ? `[[${t}|${words}]]` : `[[${t}]]`;
};

/** One line of TiddlyWiki inline markup as Markdown; code spans and <<macros>> kept as written, each macro's name counted in `macros`. */
function inline(line, macros, cell = false) {
  return line
    .split(/(`+[^`]*`+|<<[^<>]*>>)/)
    .map((part, i) => {
      if (i % 2) {
        const name = /^<<([^\s>]+)/.exec(part)?.[1];
        if (!name) return part;
        macros.set(name, (macros.get(name) ?? 0) + 1);
        // Each punctuation mark escaped, so the macro stays text: no <tag>, link or mark is read in it.
        return part.replace(/[!-/:-@[-`{-~]/g, '\\$&');
      }
      return part
        .replace(/\[img(?:\s[^[\]]*)?\[(?:([^[\]|]*)\|)?([^[\]]+)\]\]/g, (_, alt, src) => img(alt ?? '', src.trim()))
        .replace(/\[\[(?:([^[\]|]*)\|)?([^[\]|]+)\]\]/g, (_, words, target) => link(words, target, cell))
        .replace(/''(?=\S)(.+?)''/g, '**$1**')
        .replace(/(^|[^:])\/\/(?=\S)(.+?)\/\//g, '$1*$2*');
    })
    .join('');
}

const SPACES = /\s*/y;
const BREAK = /[\n\r\u2028\u2029]/;

/**
 * What `^(M)\s*(.*)$` gives `line`, M being `limit` marks of `marks` (/^(!{1,6})\s*(.*)$/ or /^([*#]+)\s*(.*)$/):
 * [line, marks, rest] or null. The rest after the spaces holding a line break is no match whatever the split,
 * so the marks and spaces are read once, not once for each way to share them out.
 */
function lead(line, marks, limit = Infinity) {
  let n = 0;
  while (n < limit && n < line.length && marks.includes(line[n])) n += 1;
  if (!n) return null;
  SPACES.lastIndex = n;
  SPACES.test(line);
  const rest = line.slice(SPACES.lastIndex);
  return BREAK.test(rest) ? null : [line, line.slice(0, n), rest];
}

// A row's cells: split at each | outside a [[link]], in one pass (no look-ahead per |).
function cellsOf(row) {
  const cells = [''];
  row.split(/(\[\[[^[\]]*\]\])/).forEach((part, i) => {
    if (i % 2) cells.push(cells.pop() + part);
    else part.split('|').forEach((bit, j) => (j ? cells.push(bit) : cells.push(cells.pop() + bit)));
  });
  return cells;
}

/** A tiddler's TiddlyWiki markup as Markdown, each line charged on `meter`; the rest of the text as written once it is spent. */
export function markupToMarkdown(text, meter, macros = new Map()) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let fence = false;
  let table = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!meter.spend(2 + line.length)) {
      out.push(lines.slice(i).join(' '));
      break;
    }
    if (/^```/.test(line)) fence = !fence;
    if (fence || /^```/.test(line)) {
      out.push(line);
      continue;
    }
    const heading = lead(line, '!', 6);
    const item = lead(line, '*#');
    const row = /^\|(.*)\|([kchf]?)\s*$/.exec(line);
    if (!row && table) out.push('');
    table = table && !!row;
    if (heading) out.push('', `${'#'.repeat(heading[1].length)} ${inline(heading[2], macros)}`, '');
    else if (item) {
      const marks = item[1].slice(0, INDENT_CAP);
      const pad = [...marks.slice(0, -1)].map((c) => (c === '#' ? '   ' : '  ')).join('');
      out.push(`${pad}${marks.endsWith('#') ? '1.' : '-'} ${inline(item[2], macros)}`);
    } else if (row && row[2] === 'c') {
      out.push('', inline(row[1].trim(), macros), '');
      table = false;
    } else if (row && row[2] !== 'k') {
      // A row's cells split at each | outside a [[link]]; the first row is the head (TiddlyWiki marks it with |!).
      const cells = cellsOf(row[1]).map((c) => inline(c.replace(/^\s*!/, '').trim(), macros, true).replace(/\|/g, '\\|') || ' ');
      if (!table) out.push('', `| ${cells.join(' | ')} |`, `|${cells.map(() => ' --- |').join('')}`);
      else out.push(`| ${cells.join(' | ')} |`);
      table = true;
    } else out.push(inline(line, macros));
  }
  return out.join('\n');
}

/**
 * A wiki's text as { docs: [{ name, doc, notices }], notices } (each doc named `name`.json), or
 * { error: { kind, message } }. `limits` are readMarkdown's; every step draws on one meter. Fetches nothing.
 */
export function readTiddlyWiki(text, limits) {
  const meter = meterFor(limits);
  const got = tiddlersOf(typeof text === 'string' ? text : '', meter);
  if (got.error) return { error: { kind: 'read', message: `not a TiddlyWiki: ${got.error}` } };
  const notices = [];
  const taken = new Set();
  const next = new Map();
  const docs = [];
  let system = 0;
  const types = new Map();
  let left = 0;
  for (let at = 0; at < got.tiddlers.length; at++) {
    const t = got.tiddlers[at];
    const title = isObject(t) && typeof t.title === 'string' ? t.title.trim() : '';
    const body = isObject(t) && typeof t.text === 'string' ? t.text : '';
    if (!meter.spend(TIDDLER_WORK + title.length + body.length)) {
      left = got.tiddlers.length - at;
      break;
    }
    if (!title) continue;
    if (title.startsWith('$:/')) {
      system += 1;
      continue;
    }
    const type = typeof t.type === 'string' ? t.type.trim() : '';
    if (!MARKUP.has(type) && !MARKDOWN.has(type)) {
      types.set(type, (types.get(type) ?? 0) + 1);
      continue;
    }
    const macros = new Map();
    const md = MARKDOWN.has(type) ? body : markupToMarkdown(body, meter, macros);
    const read = md.trim() ? readMarkdown(md, meter) : { blocks: [], notices: [] };
    const tags = tagsOf(t.tags);
    const meta = Object.fromEntries([['date', isoOf(t.created)], ['updated', isoOf(t.modified)], ['tags', tags.length ? tags : undefined]].filter(([, v]) => v));
    const doc = importMeta({ title, ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
    const own = [...macros].map(([name, count]) => ({ code: TIDDLYWIKI_MACRO_KEPT_AS_TEXT, path: '/blocks', name, count, fix: `<<${name}>> is a TiddlyWiki macro; it is kept as written` }));
    docs.push({ name: unique(slug(title).slice(0, 80).replace(/-+$/, '') || 'tiddler', taken, next), doc, notices: [...own, ...read.notices] });
  }
  if (system) notices.push({ code: 'tiddlywiki_system_left_out', path: 'wiki', count: system, fix: '$:/ tiddlers are settings and code of the wiki itself' });
  if (types.size) notices.push({ code: 'tiddlywiki_type_left_out', path: 'wiki', count: [...types.values()].reduce((a, b) => a + b, 0), types: [...types.keys()].slice(0, 10), fix: 'only TiddlyWiki markup and Markdown tiddlers become docs' });
  if (left || got.cut) notices.push({ code: meter.limits.notice, rule: 'budget', path: 'wiki', ...(left ? { tiddlers: left } : {}), fix: `the wiki is over the import budget: ${left ? `${left} tiddler(s)` : 'its store'} not read whole; split it` });
  return { docs, notices };
}

/** Import the wiki `file` into `folder`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importTiddlyWiki(file, folder, { ids = false } = {}) {
  let text;
  try {
    if (fs.statSync(file).size > MAX_WIKI) return { error: { kind: 'read', message: `the wiki is over ${MAX_WIKI} bytes; split it` } };
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  const got = readTiddlyWiki(text);
  if (got.error) return got;
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch (error) {
    return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(folder) };
  }
  const docs = [];
  for (const tiddler of got.docs) {
    if (ids) withIds(tiddler.doc, tiddler.notices);
    const target = path.join(folder, `${tiddler.name}.json`);
    try {
      fs.writeFileSync(target, jsonText(tiddler.doc));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
    docs.push({ output: shown(target), notices: tiddler.notices.map((n) => ({ ...n, page: `${tiddler.name}.json` })) });
  }
  return { docs, notices: got.notices };
}

/** `import wiki.html -o folder`: one doc per tiddler; 0, or 2 when the wiki cannot be read or a file written. */
export function importTiddlyWikiFile(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a TiddlyWiki needs -o naming a folder');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a TiddlyWiki`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a TiddlyWiki');
  const got = importTiddlyWiki(file, output, { ids: opts.ids });
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(file)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(file)} -> ${d.output}\n`).join(''));
    const all = [...got.notices, ...got.docs.flatMap((d) => d.notices)];
    const lines = all.map((n) => `${shown(file)}${n.page ? `:${n.page}` : ''}${n.line ? `:${n.line}` : ''}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
