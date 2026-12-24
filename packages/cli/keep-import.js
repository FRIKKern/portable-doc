// SPDX-License-Identifier: Apache-2.0
// `import Takeout/Keep -o folder`: a Google Keep export from Takeout, one doc per note .json file.
//   title (else the note's first words)      the doc's title and its name, <slug>.json (-2, -3 for a clash)
//   textContent                              plain text paragraphs, bare addresses as links
//   listContent [{ text, isChecked }]        a checklist, each item checked or not
//   labels [{ name }]                        meta.tags
//   createdTimestampUsec, userEdited…Usec    meta.date and meta.updated, ISO 8601
//   isPinned, isArchived                     meta.pinned, meta.archived (when true)
//   attachments [{ filePath, mimetype }]     copied to <doc>-files/, an image block or a link to it
//   isTrashed                                the note is skipped with a notice
// Each note draws on its own meter (import-work.js): its JSON is charged its length before it is parsed,
// and each label, paragraph, item and attachment its bytes and a block's work, in one loop (take). Past
// the budget the rest of the text is one plain paragraph and the rest of the labels and attachments are
// left out, with the meter's notice. Only the folder's own files are read; no address is fetched.

import fs from 'node:fs';
import path from 'node:path';
import { importMeta, meterFor } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { withIds } from './import-ids.js';
import { notJson } from './json.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

/** The largest attachment copied, in bytes; a larger one is left out with a notice. */
export const MAX_ATTACHMENT = 25 * 1024 * 1024;
// A block's work beyond its bytes, what a table cell costs (import-work.js CELL_WORK).
const BLOCK_WORK = 64;

const str = (v) => (typeof v === 'string' ? v : '');
const list = (v) => (Array.isArray(v) ? v : []);
const text = (value) => ({ type: 'text', value });
// A bare http(s) address, the punctuation that closes a sentence left out of it.
const ADDRESS = /\bhttps?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'}]/g;
const IMAGE = /^image\/(?:png|jpeg|gif|webp)$/;
// The note .json files directly in `folder` (a symlink is not one), sorted.
const noteFiles = (folder) => fs.readdirSync(folder, { withFileTypes: true }).filter((e) => e.isFile() && /\.json$/i.test(e.name)).map((e) => e.name).sort();
const keyed = (said) => /"(?:createdTimestampUsec|userEditedTimestampUsec)"\s*:/.test(said) && /"(?:textContent|listContent)"\s*:/.test(said);

/** A folder holding a Google Keep note: one of its first 20 .json files (each up to 1 MiB) has a Keep stamp and textContent or listContent. */
export function isKeep(folder) {
  try {
    const small = (file) => fs.statSync(file).size <= 1 << 20;
    return noteFiles(folder).slice(0, 20).some((name) => small(path.join(folder, name)) && keyed(fs.readFileSync(path.join(folder, name), 'utf8')));
  } catch {
    return false;
  }
}

/** The items of `items` the meter pays for, each charged a block's work and `cost(item)`: { kept, left }. */
function take(items, meter, cost) {
  const kept = [];
  for (const item of items) {
    if (!meter.spend(BLOCK_WORK + cost(item))) break;
    kept.push(item);
  }
  return { kept, left: items.length - kept.length };
}

/** `said` as inline content, each bare address a link. */
function inline(said) {
  const out = [];
  let at = 0;
  for (const m of said.matchAll(ADDRESS)) {
    if (m.index > at) out.push(text(said.slice(at, m.index)));
    out.push({ type: 'link', href: m[0], children: [text(m[0])] });
    at = m.index + m[0].length;
  }
  if (at < said.length) out.push(text(said.slice(at)));
  return out;
}

// A Keep stamp in microseconds as ISO 8601, whole seconds without .000.
function iso(usec) {
  const ms = Math.floor(Number(usec) / 1000);
  if (!Number.isFinite(ms) || ms <= 0 || ms > 8.64e15) return undefined;
  return new Date(ms).toISOString().replace('.000Z', 'Z');
}

/**
 * One note's JSON text as { title, words, meta, blocks, attachments: [{ file, mime }], notices }, or
 * { skip: { code, fix } } for a trashed note or one that cannot be read. `limits` are readMarkdown's, or
 * a meter. `words` are its first words, for its name when it has no title.
 */
export function readKeepNote(json, limits) {
  const meter = meterFor(limits);
  const s = typeof json === 'string' ? json : '';
  const cut = (at, line, left) => ({ code: meter.limits.notice, rule: 'budget', path: at, line, lines: Math.max(1, left) });
  if (!meter.spend(s.length)) return { skip: { code: meter.limits.notice, fix: `the note is over the import's work budget of ${meter.limits.budget}` } };
  let note;
  try {
    note = JSON.parse(s);
  } catch {
    return { skip: { code: 'keep_note_unreadable', fix: `the file is ${notJson(s)}` } };
  }
  const isNote = note && typeof note === 'object' && !Array.isArray(note) && ('textContent' in note || 'listContent' in note);
  if (!isNote) return { skip: { code: 'keep_not_a_note', fix: 'it has no textContent or listContent; only Keep notes are imported' } };
  if (note.isTrashed === true) return { skip: { code: 'keep_note_trashed', fix: 'trashed notes are skipped; restore it in Keep to import it' } };
  const notices = [];
  const blocks = [];
  const labels = take(list(note.labels), meter, (l) => str(l?.name).length);
  if (labels.left) notices.push(cut('/meta/tags', labels.kept.length + 1, labels.left));
  const paragraphs = str(note.textContent).replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const said = take(paragraphs, meter, (p) => 2 + p.length);
  for (const p of said.kept) blocks.push({ type: 'paragraph', content: inline(p) });
  const items = list(note.listContent);
  const ticked = take(items, meter, (it) => 2 * (2 + str(it?.text).length));
  if (ticked.kept.length) blocks.push({ type: 'list', ordered: false, task: true, items: ticked.kept.map((it) => ({ content: inline(str(it?.text).trim()), checked: it?.isChecked === true })) });
  // Past the budget every word left keeps its place, as one plain paragraph.
  if (said.left || ticked.left) {
    const rest = [...paragraphs.slice(said.kept.length), ...items.slice(ticked.kept.length).map((it) => str(it?.text))].join(' ').replace(/\s+/g, ' ').trim();
    if (rest) blocks.push({ type: 'paragraph', content: [text(rest)] });
    notices.push(said.left ? cut(`/blocks/${blocks.length - 1}`, said.kept.length + 1, said.left + items.length) : cut(`/blocks/${blocks.length - 1}`, ticked.kept.length + 1, ticked.left));
  }
  const files = take(list(note.attachments), meter, (a) => str(a?.filePath).length);
  if (files.left) notices.push(cut('/blocks', files.kept.length + 1, files.left));
  const tags = [...new Set(labels.kept.map((l) => str(l?.name).trim()).filter(Boolean))];
  const pairs = [['tags', tags.length ? tags : undefined], ['date', iso(note.createdTimestampUsec)], ['updated', iso(note.userEditedTimestampUsec)]];
  pairs.push(['pinned', note.isPinned === true || undefined], ['archived', note.isArchived === true || undefined]);
  const meta = Object.fromEntries(pairs.filter(([, v]) => v !== undefined));
  const words = (paragraphs[0] ?? str(items[0]?.text)).slice(0, 200).split(/\s+/).filter(Boolean).slice(0, 6).join(' ');
  const attachments = files.kept.map((a) => ({ file: str(a?.filePath), mime: str(a?.mimetype).toLowerCase() }));
  return { title: str(note.title).trim(), words, meta, blocks, attachments, notices };
}

/** Attachment `a` of the note named `base` copied to <out>/<base>-files/: its block, or a notice with no block. */
function attach(folder, out, base, a, maxAttachment, onRead) {
  const name = a.file;
  if (!name || /[/\\]/.test(name) || name.startsWith('.')) return { notice: { code: 'keep_attachment_outside', file: name, fix: 'only a file beside the note, in the same folder, is copied' } };
  let from = path.join(folder, name);
  // Takeout names a .jpeg attachment's file .jpg.
  if (!fs.existsSync(from) && /\.jpeg$/i.test(name)) from = from.replace(/\.jpeg$/i, '.jpg');
  const stat = fs.lstatSync(from, { throwIfNoEntry: false });
  if (!stat?.isFile()) return { notice: { code: 'keep_attachment_missing', file: name, fix: 'the export holds no such file beside the note; export it again' } };
  onRead?.(path.basename(from));
  if (stat.size > maxAttachment) return { notice: { code: 'keep_attachment_too_large', file: name, bytes: stat.size, fix: `attachments over ${maxAttachment} bytes are left out; save it from Keep by hand` } };
  const kept = `${base}-files/${path.basename(from).replace(/[^\p{L}\p{N}._-]+/gu, '-')}`;
  fs.mkdirSync(path.join(out, `${base}-files`), { recursive: true });
  fs.copyFileSync(from, path.join(out, kept));
  const label = path.basename(kept);
  if (IMAGE.test(a.mime) || (!a.mime && /\.(?:png|jpe?g|gif|webp)$/i.test(label))) return { block: { type: 'image', src: `./${kept}`, alt: label } };
  return { block: { type: 'paragraph', content: [{ type: 'link', href: `./${kept}`, children: [text(label)] }] } };
}

/** Import the Keep `folder` into `out`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importKeep(folder, out, { ids = false, limits, maxAttachment = MAX_ATTACHMENT, onRead } = {}) {
  const taken = new Set();
  const next = new Map();
  const docs = [];
  const notices = [];
  let names;
  try {
    names = noteFiles(folder);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  for (const name of names) {
    onRead?.(name);
    const meter = meterFor(limits);
    let got;
    try {
      const file = path.join(folder, name);
      got = fs.statSync(file).size > meter.limits.budget ? { skip: { code: meter.limits.notice, fix: `the note is over the import's work budget of ${meter.limits.budget}` } } : readKeepNote(fs.readFileSync(file, 'utf8'), meter);
    } catch (error) {
      got = { skip: { code: 'keep_note_unreadable', fix: readWords(error) } };
    }
    // Takeout writes each note twice, as .json and as a page; a page beside another .json is a file of its own.
    if (!got.skip || got.skip.code === 'keep_note_trashed') onRead?.(name.replace(/\.json$/i, '.html'));
    if (got.skip) {
      notices.push({ ...got.skip, path: name });
      continue;
    }
    const base = unique(slug(got.title || got.words).slice(0, 80).replace(/-+$/, '') || 'note', taken, next);
    const target = path.join(out, `${base}.json`);
    try {
      fs.mkdirSync(out, { recursive: true });
      for (const a of got.attachments) {
        const { block, notice } = attach(folder, out, base, a, maxAttachment, onRead);
        if (block) got.blocks.push(block);
        else got.notices.push({ ...notice, path: '/blocks' });
      }
      const doc = importMeta({ ...(got.title ? { title: got.title } : {}), ...(Object.keys(got.meta).length ? { meta: got.meta } : {}), blocks: got.blocks });
      if (ids) withIds(doc, got.notices);
      fs.writeFileSync(target, jsonText(doc));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
    docs.push({ output: shown(target), notices: got.notices.map((n) => ({ ...n, note: name })) });
  }
  if (!docs.length && !notices.length) return { error: { kind: 'read', message: 'no note .json file in the folder: is it a Google Keep export?' } };
  return { docs, notices };
}

/** `import Takeout/Keep -o folder`: one doc per note; 0, or 2 when the folder cannot be read or a file written. */
export function runKeep(folder, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Google Keep export needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a Google Keep export`);
  const inside = path.relative(path.resolve(folder), path.resolve(output));
  if (!inside || (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside))) throw new UsageError('-o cannot be inside the input folder');
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a Google Keep export');
  const got = importKeep(folder, output, { ids: opts.ids, onRead: io.onRead });
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(folder), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(folder)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(folder), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(folder)} -> ${d.output}\n`).join(''));
    const all = [...got.notices.map((n) => ({ ...n, note: n.path, path: '' })), ...got.docs.flatMap((d) => d.notices)];
    const lines = all.map((n) => `${shown(folder)}:${n.note}: ${n.code}${n.path ? ` at ${n.path}` : ''}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
