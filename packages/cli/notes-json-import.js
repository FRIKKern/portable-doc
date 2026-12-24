// SPDX-License-Identifier: Apache-2.0
// `import notes.json -o folder`: a Simplenote export (notes.json: activeNotes and trashedNotes) or a
// Standard Notes backup (items, those of content_type Note), one doc per note.
//   the first line, short and not Markdown   the title (a Standard Notes title wins); the rest of the text
//                                            read as Markdown, as Simplenote notes often are
//   the first line or title, slugged         the file, <slug>.json (-2, -3 for a clash, as split names parts)
//   tags (a Standard Notes Tag's references) meta.tags
//   pinned (or Standard Notes' appData)      meta.pinned, set only when true
//   creationDate / created_at                meta.date, ISO 8601
//   lastModified / updated_at                meta.updated, ISO 8601
// Trashed notes are left out, counted in one notice. A Standard Notes item that is encrypted or protected
// is refused, counted in one notice each: no decryption is attempted. Every step (each note, each tag and
// its references, each read of a note's Markdown) draws on the import's one meter (import-work.js), so a
// huge export is cut where the work passes the budget. The input file is the one thing read: no address
// is fetched, no other file opened.
// It is no row of import's table (import-formats.js): .json is a doc to convert, so import alone tells
// these exports by their content.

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

/** The most notes one export imports; past it the rest are left out with one notice. */
export const MAX_NOTES = 10_000;
/** The largest export read, in bytes. */
export const MAX_NOTES_JSON = 256 * 1024 * 1024;
export const NOTES_TRASHED_LEFT_OUT = 'notes_trashed_left_out';
export const NOTES_ENCRYPTED_REFUSED = 'notes_encrypted_refused';
export const NOTES_PROTECTED_REFUSED = 'notes_protected_refused';
// What one note or tag costs the meter before its text: about a short paragraph.
const NOTE_WORK = 256;
// The longest first line taken as a title.
const TITLE_CHARS = 100;
// A first line that reads as Markdown (a heading, list item, quote, fence, table, link or marks) is no title.
const MARKDOWN_LINE = /^(?:#|[-*+]\s|\d+[.)]\s|>|```|~~~|\||!?\[|<|---|\*\*\*)|\*\*|__|`|\]\(/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
// A date as ISO 8601: an ISO string, or a number of seconds (Simplenote's older exports) or milliseconds.
const iso = (v) => {
  const t = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(v) : typeof v === 'number' ? (Math.abs(v) < 1e11 ? v * 1000 : v) : NaN;
  return Number.isFinite(t) && Math.abs(t) <= 8.64e15 ? new Date(t).toISOString().replace(/\.000Z$/, 'Z') : undefined;
};

/** A .json file whose text opens as an object with activeNotes, or items with a content_type: a notes export, not a doc. */
export function isNotesJson(file) {
  if (typeof file !== 'string' || !/\.json$/i.test(file)) return false;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(4096);
      const text = head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('utf8');
      return /^\uFEFF?\s*\{/.test(text) && (/"(?:activeNotes|trashedNotes)"\s*:\s*\[/.test(text) || (/"items"\s*:\s*\[/.test(text) && /"content_type"\s*:/.test(text)));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

/**
 * An export's text as { docs: [{ name, doc, notices }], notices } (each doc named `name`.json), or
 * { error: { kind, message } } when it is neither export, or every note in it is refused. `limits`
 * are readMarkdown's; the notes, the tags and each note's read draw on one meter. Fetches nothing.
 */
export function readNotes(text, limits) {
  let data;
  try {
    data = JSON.parse(typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '');
  } catch {
    return { error: { kind: 'read', message: notJson(typeof text === 'string' ? text.replace(/^\uFEFF/, '') : '') } };
  }
  const simple = isObject(data) && (Array.isArray(data.activeNotes) || Array.isArray(data.trashedNotes));
  if (!simple && !(isObject(data) && Array.isArray(data.items))) {
    return { error: { kind: 'read', message: 'not a Simplenote or Standard Notes export: it has no activeNotes and no items' } };
  }
  const meter = meterFor(limits);
  const notices = [];
  const count = { trashed: simple && Array.isArray(data.trashedNotes) ? data.trashedNotes.length : 0, encrypted: 0, protected: 0 };
  const list = simple ? (Array.isArray(data.activeNotes) ? data.activeNotes : []) : data.items;
  // Standard Notes: each Tag's title under the uuids it references, every tag and reference charged on the meter.
  const tags = new Map();
  for (const item of simple ? [] : list) {
    if (!meter.spend(NOTE_WORK)) break;
    const refs = isObject(item) && item.content_type === 'Tag' && isObject(item.content) && !item.deleted && str(item.content.title).trim() && Array.isArray(item.content.references) ? item.content.references : [];
    if (!refs.length || !meter.spend(refs.length * 16)) continue;
    for (const ref of refs) {
      if (!isObject(ref) || typeof ref.uuid !== 'string') continue;
      if (!tags.has(ref.uuid)) tags.set(ref.uuid, []);
      tags.get(ref.uuid).push(item.content.title.trim());
    }
  }
  // One entry as { title, text, tags, pinned, date, updated }, or undefined when it is no note to import.
  const pick = (n) => {
    if (!isObject(n)) return undefined;
    if (simple) return { title: '', text: str(n.content), tags: Array.isArray(n.tags) ? n.tags : [], pinned: n.pinned === true, date: iso(n.creationDate), updated: iso(n.lastModified) };
    if (n.content_type !== 'Note' || n.deleted) return undefined;
    if (typeof n.content === 'string' || (typeof n.enc_item_key === 'string' && n.enc_item_key)) return void count.encrypted++;
    if (!isObject(n.content)) return undefined;
    const app = isObject(n.content.appData) && isObject(n.content.appData['org.standardnotes.sn']) ? n.content.appData['org.standardnotes.sn'] : {};
    if (n.content.protected === true) return void count.protected++;
    if (n.content.trashed === true || app.trashed === true) return void count.trashed++;
    return { title: str(n.content.title).trim(), text: str(n.content.text), tags: tags.get(n.uuid) ?? [], pinned: n.content.pinned === true || app.pinned === true, date: iso(n.created_at), updated: iso(n.updated_at ?? app.client_updated_at) };
  };
  const taken = new Set();
  const next = new Map();
  const docs = [];
  const all = Math.min(list.length, MAX_NOTES);
  if (list.length > MAX_NOTES) notices.push({ code: 'notes_left_out', path: 'notes', count: list.length - MAX_NOTES, fix: `an export imports at most ${MAX_NOTES} notes; split it` });
  let left = 0;
  for (let at = 0; at < all; at++) {
    const note = pick(list[at]);
    if (!meter.spend(NOTE_WORK + (note ? note.text.length + note.tags.length * 16 : 0))) {
      left = all - at;
      break;
    }
    if (!note) continue;
    const head = /^\s*([^\r\n]*)\r?\n?/.exec(note.text);
    const first = head[1].trim();
    const titled = !note.title && first.length > 0 && first.length <= TITLE_CHARS && !MARKDOWN_LINE.test(first);
    const title = note.title || (titled ? first : '');
    const name = unique(slug((note.title || first).slice(0, 200)).slice(0, 80).replace(/-+$/, '') || 'note', taken, next);
    const read = readMarkdown(titled ? note.text.slice(head[0].length) : note.text, meter);
    const meta = Object.fromEntries(
      [
        ['tags', note.tags.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim())],
        ['pinned', note.pinned || undefined],
        ['date', note.date],
        ['updated', note.updated],
      ].filter(([k, v]) => v !== undefined && (k !== 'tags' || v.length)),
    );
    const doc = importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks: read.blocks });
    docs.push({ name, doc, notices: read.notices });
  }
  if (left) notices.push({ code: meter.limits.notice, rule: 'budget', path: 'notes', notes: left, fix: `the export is over the import budget: ${left} note(s) not read; split it` });
  if (count.trashed) notices.push({ code: NOTES_TRASHED_LEFT_OUT, path: 'notes', count: count.trashed, fix: 'restore a note from the trash and export again to import it' });
  if (count.encrypted) notices.push({ code: NOTES_ENCRYPTED_REFUSED, path: 'items', count: count.encrypted, fix: 'the note is encrypted and is not decrypted here; export a decrypted backup from Standard Notes' });
  if (count.protected) notices.push({ code: NOTES_PROTECTED_REFUSED, path: 'items', count: count.protected, fix: 'the note is protected; remove its protection in Standard Notes and export again' });
  if (!docs.length && (count.encrypted || count.protected)) {
    return { error: { kind: 'read', message: 'every note is encrypted or protected, and nothing is decrypted here: export a decrypted backup from Standard Notes, its notes unprotected' } };
  }
  return { docs, notices };
}

/** Import the notes export `file` into `folder`: { docs: [{ output, notices }], notices } or { error, output? }. */
export function importNotes(file, folder, { ids = false, limits } = {}) {
  let text;
  try {
    if (fs.statSync(file).size > MAX_NOTES_JSON) return { error: { kind: 'read', message: `the export is over ${MAX_NOTES_JSON} bytes; split it` } };
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  const got = readNotes(text, limits);
  if (got.error) return got;
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch (error) {
    return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(folder) };
  }
  const docs = [];
  for (const note of got.docs) {
    if (ids) withIds(note.doc, note.notices);
    const target = path.join(folder, `${note.name}.json`);
    try {
      fs.writeFileSync(target, jsonText(note.doc));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
    docs.push({ output: shown(target), notices: note.notices.map((n) => ({ ...n, note: `${note.name}.json` })) });
  }
  return { docs, notices: got.notices };
}

/** `import notes.json -o folder`: one doc per note; 0, or 2 when the export cannot be read or a file written. */
export function importNotesJsonExport(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Simplenote or Standard Notes export needs -o naming a folder');
  if (opts.check || opts.report) throw new UsageError(`${opts.check ? '--check' : '--report'} does not read a notes export`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a notes export');
  const got = importNotes(file, output, { ids: opts.ids });
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(file)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(file)} -> ${d.output}\n`).join(''));
    const all = [...got.notices, ...got.docs.flatMap((d) => d.notices)];
    const lines = all.map((n) => `${shown(file)}${n.note ? `:${n.note}` : ''}${n.line ? `:${n.line}` : ''}: ${n.code} at ${n.path}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
