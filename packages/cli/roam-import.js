// SPDX-License-Identifier: Apache-2.0
// `import roam.json -o folder`: a Roam Research JSON export (an array of pages), one doc per page.
//   title                                  the doc's title; the file <slug of it>.json (-2, -3 for a clash)
//   create-time, edit-time (ms)            meta.date and meta.updated, ISO 8601
//   a top-level block, heading 1 to 3      a heading; any other top-level block a paragraph
//   its children, nested                   a list under it, nested as they are
//   {{[[TODO]]}} / {{[[DONE]]}} words      a checklist item, DONE checked
//   uid                                    a top-level paragraph's or heading's id
//   ((uid))                                a link to the doc and top-level block that holds the block,
//                                          its words the block's first words; an unknown uid stays as
//                                          written, one roam_ref_kept_as_text notice a page
//   [[Page]] #tag #[[Long page]] **b**     as the outliner import reads them (wikilinks, tags, marks);
//   __italics__                            Roam's italics as *italics*
// Each page is written out as Markdown and read with readMarkdown. The walk over every page's nested
// blocks charges each step on the import's one meter (import-work.js), and readMarkdown and every
// ((ref)) draw on the same meter, so a deep or huge export is cut where the work passes the budget.
// The input file is the one thing read: no address is fetched, no other file opened.
// It is no row of import's table (import-formats.js): .json is a doc to convert and the playground, so
// import alone tells a Roam export by its content.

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

/** The most pages one export imports; past it the rest are left out with one notice. */
export const MAX_PAGES = 10_000;
/** The largest export read, in bytes. */
export const MAX_ROAM = 256 * 1024 * 1024;
/** The code of the one notice a page gives for its ((uid)) refs that name no block of the export. */
export const ROAM_REF_KEPT_AS_TEXT = 'roam_ref_kept_as_text';
// How many list levels the Markdown indents; a block deeper sits at this level (readMarkdown keeps it as text).
const INDENT_CAP = 100;
const TASK = /^\{\{(?:\[\[)?(TODO|DONE)(?:\]\])?\}\}[ \t]*/;
const UID = /^[\w-]{1,64}$/;

/** A .json file whose text opens as an array of objects with a "title": a Roam export, not a doc. */
export function isRoam(file) {
  if (typeof file !== 'string' || !/\.json$/i.test(file)) return false;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(4096);
      const text = head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8');
      return /^\uFEFF?\s*\[\s*\{/.test(text) && /"title"\s*:/.test(text);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const iso = (ms) => (Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString().replace(/\.000Z$/, 'Z') : undefined);
// A uid as a block id: letters, digits and - (each other character a -).
const idOf = (uid) => uid.replace(/[^A-Za-z0-9-]/g, '-');
// A block's first words as plain text, for a ((ref)) to it.
const wordsOf = (s) =>
  s
    .slice(0, 400)
    .replace(TASK, '')
    .replace(/\(\([\w-]+\)\)|[[\]#*_`~\\^]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .join(' ');
// Each white-space run that holds a line end as one space, the rest as written: one pass however long a run is
// (a heading's /\s*\n\s*/ tried again from each space of a long run with no line end in it).
const oneLine = (s) => s.replace(/\s+/g, (run) => (run.includes('\n') ? ' ' : run));

/**
 * `text` with each ((uid)) (letters, digits, _ and -, at most 64) as `link(uid, ref)` gives it, the rest as
 * written once it gives undefined: one scan, the next )) kept between refs, so a million refs, or a run
 * of (( with no )), cost one pass.
 */
function eachRef(text, link) {
  const parts = [];
  let from = 0;
  let end = -1;
  for (let at = text.indexOf('(('); at >= 0; at = text.indexOf('((', at + 2)) {
    if (end < at + 2) end = text.indexOf('))', at + 2);
    if (end < 0) break;
    if (end - at - 2 > 64 || !UID.test(text.slice(at + 2, end))) continue;
    const said = link(text.slice(at + 2, end), text.slice(at, end + 2));
    if (said === undefined) break;
    parts.push(text.slice(from, at), said);
    from = end + 2;
    at = end;
  }
  parts.push(text.slice(from));
  return parts.join('');
}

/**
 * An export's text as { docs: [{ name, doc, notices }], notices } (each doc named `name`.json), or
 * { error: { kind, message } } when it is not an array of pages. `limits` are readMarkdown's; the walk,
 * the refs and each page's read draw on one meter. Fetches nothing.
 */
export function readRoam(text, limits) {
  let pages;
  try {
    pages = JSON.parse(typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '');
  } catch {
    return { error: { kind: 'read', message: notJson(typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '') } };
  }
  if (!Array.isArray(pages) || !isObject(pages[0]) || typeof pages[0].title !== 'string') {
    return { error: { kind: 'read', message: 'not a Roam export: its top level is not an array of pages, each with a title' } };
  }
  const meter = meterFor(limits);
  const notices = [];
  if (pages.length > MAX_PAGES) notices.push({ code: 'roam_pages_left_out', path: 'export', count: pages.length - MAX_PAGES, fix: `an export imports at most ${MAX_PAGES} pages; split the graph` });
  // The walk: each page's blocks in order as { depth, s, heading, task, id, top }, every step charged on
  // the meter (an element that is no page too); where it runs out, the rest of the export is left out.
  const taken = new Set();
  const next = new Map();
  const index = new Map(); // uid -> { p, top, s }: the first block with it, its page and top-level block
  const kept = [];
  let left = 0;
  for (let at = 0; at < Math.min(pages.length, MAX_PAGES) && !left; at++) {
    const page = pages[at];
    const title = isObject(page) && typeof page.title === 'string' ? page.title : null;
    if (!meter.spend(2 + (title ?? '').length)) left = Math.min(pages.length, MAX_PAGES) - at;
    if (title === null || left) continue;
    const p = { title: title.trim(), page, name: unique(slug(title).slice(0, 80).replace(/-+$/, '') || 'page', taken, next), entries: [], ids: new Set() };
    kept.push(p);
    const stack = [];
    const push = (children, depth, top) => {
      for (let i = (Array.isArray(children) ? children.length : 0) - 1; i >= 0; i--) stack.push({ node: children[i], depth, top });
    };
    push(page.children, 0, null);
    while (stack.length) {
      const { node, depth, top } = stack.pop();
      const s = isObject(node) && typeof node.string === 'string' ? node.string : '';
      if (!meter.spend(2 + s.length)) {
        left = Math.min(pages.length, MAX_PAGES) - at;
        break;
      }
      if (!isObject(node)) continue;
      const uid = typeof node.uid === 'string' && UID.test(node.uid) ? node.uid : '';
      const entry = { depth, s, heading: depth === 0 && [1, 2, 3].includes(node.heading) ? node.heading : 0, task: TASK.exec(s), top };
      // A top-level paragraph or heading with words carries its uid as its id, once a page.
      if (depth === 0 && uid && !entry.task && wordsOf(s) && !p.ids.has(idOf(uid))) p.ids.add((entry.id = idOf(uid)));
      p.entries.push(entry);
      if (uid && !index.has(uid)) index.set(uid, { p, top: top ?? entry, s });
      push(node.children, depth + 1, top ?? entry);
    }
  }
  if (left) notices.push({ code: meter.limits.notice, rule: 'budget', path: 'export', pages: left, fix: `the export is over the import budget: ${left} page(s) not read whole; split the graph` });

  const docs = kept.map((p) => {
    const missing = { count: 0, ids: [] };
    const links = new Map(); // uid -> its link's Markdown, made once however many refs name it
    // One ref's Markdown: a link to the block that holds it, else the ref as written (counted when no block
    // has the uid); undefined once the meter is spent, so the rest stays as written.
    const link = (uid, ref) => {
      if (meter.over) return undefined;
      const target = index.get(uid);
      if (!target) {
        missing.count += 1;
        if (missing.ids.length < 10 && !missing.ids.includes(uid)) missing.ids.push(uid);
        return ref;
      }
      if (!links.has(uid)) {
        const href = `${target.p === p ? '' : `./${target.p.name}.json`}${target.top.id ? `#${target.top.id}` : ''}` || `./${p.name}.json`;
        links.set(uid, `[${(wordsOf(target.s) || uid).replace(/[[\]\\]/g, '\\$&')}](${href})`);
      }
      const md = links.get(uid);
      return meter.spend(md.length) ? md : ref;
    };
    // One line's text: ((uid)) through link, #[[Long page]] as [[Long page]], __x__ as *x*; code spans as written.
    const inline = (line) =>
      line
        .split(/(`+[^`]*`+)/)
        .map((part, i) => (i % 2 ? part : eachRef(part.replace(/#\[\[([^[\]\n]+)\]\]/g, '[[$1]]').replace(/(^|[^\w])__(?=\S)([^_\n]*?\S)__(?!\w)/g, '$1*$2*'), link)))
        .join('');
    const out = [];
    let last = null; // the kind of the last top-level block: a task item continues a checklist
    for (const e of p.entries) {
      const said = inline(e.s.replace(TASK, '').replace(/^\s+/, ''));
      if (e.depth === 0) {
        if (!(e.task && last === 'task')) out.push('');
        last = e.task ? 'task' : 'block';
        const tail = e.id ? ` ^${e.id}` : '';
        if (e.task) out.push(`- [${e.task[1] === 'DONE' ? 'x' : ' '}] ${said.replace(/\n/g, '\n  ')}`);
        else if (e.heading && said.trim()) out.push(`${'#'.repeat(e.heading)} ${oneLine(said)}${tail}`);
        else if (said.trim()) out.push(`${said}${tail}`);
        continue;
      }
      // A child: an item of the list under its top-level block ('*' under a paragraph, so a checklist after it is its own list).
      const level = Math.min(INDENT_CAP, e.top.task ? e.depth : e.depth - 1);
      if (!e.top.task && last !== 'list') out.push('');
      if (!e.top.task) last = 'list';
      const pad = '  '.repeat(level);
      const box = e.task ? `[${e.task[1] === 'DONE' ? 'x' : ' '}] ` : '';
      out.push(`${pad}${e.top.task ? '-' : '*'} ${box}${said.replace(/\n/g, `\n${pad}  `)}`);
    }
    const read = readMarkdown(out.join('\n').replace(/^\n+/, ''), meter);
    const meta = Object.fromEntries([['date', iso(p.page['create-time'])], ['updated', iso(p.page['edit-time'])]].filter(([, v]) => v));
    const doc = importMeta({ ...(p.title ? { title: p.title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
    const own = missing.count ? [{ code: ROAM_REF_KEPT_AS_TEXT, path: '/blocks', count: missing.count, ids: missing.ids, fix: 'no block of the export has that uid; the ref stays as written' }] : [];
    return { name: p.name, doc, notices: [...own, ...read.notices] };
  });
  return { docs, notices };
}

/** Import the Roam export `file` into `folder`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importRoam(file, folder, { ids = false } = {}) {
  let text;
  try {
    if (fs.statSync(file).size > MAX_ROAM) return { error: { kind: 'read', message: `the export is over ${MAX_ROAM} bytes; split the graph` } };
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  const got = readRoam(text);
  if (got.error) return got;
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch (error) {
    return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(folder) };
  }
  const docs = [];
  for (const page of got.docs) {
    if (ids) withIds(page.doc, page.notices);
    const target = path.join(folder, `${page.name}.json`);
    try {
      fs.writeFileSync(target, jsonText(page.doc));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
    docs.push({ output: shown(target), notices: page.notices.map((n) => ({ ...n, page: `${page.name}.json` })) });
  }
  return { docs, notices: got.notices };
}

/** `import roam.json -o folder`: one doc per page; 0, or 2 when the export cannot be read or a file written. */
export function importRoamExport(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Roam export needs -o naming a folder');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a Roam export`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a Roam export');
  const got = importRoam(file, output, { ids: opts.ids });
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
