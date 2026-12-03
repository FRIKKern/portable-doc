// SPDX-License-Identifier: Apache-2.0
// `import notes/ -o folder`: a Zettelkasten folder from The Archive, zk or Zettlr.
//   202312031200 Title.md, 202312031200.md   a note named by its timestamp ID (12 or 14 digits): meta.id is the ID,
//                                            meta.date its time (2023-12-03T12:00); the title is front matter's,
//                                            else the name after the ID, else a first heading, else the ID
//   [[202312031200]], [[202312031200 Title]] a link to the doc of the note with that ID, its words kept; with
//   §202312031200                            --keep-wikilinks a wikilink to that note's title. An ID no note has
//                                            stays as written, one zettel_link_kept notice each
//   #tags, front matter, other notes         as the Markdown import reads them
// Docs are <slug of the title>.json (-2, -3 for a clash), <ID>.json with --keep-ids, in the note's own folder.
// The folder walk, each note and its links draw on the import's work meter (import-work.js); only real files
// under the folder are read (no symlink, no dot folder) and nothing is fetched.

import fs from 'node:fs';
import path from 'node:path';
import { meterFor } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { docHref, pagesUnder, printFolderImport } from './github-wiki-import.js';
import { markdownDoc } from './import-formats.js';
import { withIds } from './import-ids.js';
import { dotRelative } from './import-url.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

const PAGE = /\.(?:md|markdown)$/i;
const NOTE = /^(\d{14}|\d{12})(?!\d)(?:[\s_-]+(.*?))?\.(?:md|markdown)$/i;
const ID_LINK = /^(\d{14}|\d{12})(?:\s|$)/;
const SECTION = /§(\d{14}|\d{12})(?!\d)/g;

/** A Zettelkasten folder: two or more Markdown notes directly in it, most named by a timestamp ID; false for a folder it cannot read. */
export function isZettel(folder) {
  try {
    const meter = meterFor();
    let notes = 0;
    let named = 0;
    for (const e of fs.readdirSync(folder, { withFileTypes: true })) {
      if (!meter.spend(2 + e.name.length)) return false;
      if (!e.isFile() || !PAGE.test(e.name)) continue;
      notes++;
      if (NOTE.test(e.name)) named++;
    }
    return notes >= 2 && named * 2 > notes;
  } catch {
    return false;
  }
}

/** The time a 12 or 14 digit ID names, as ISO 8601 with no zone (the ID has none); undefined when it is no real time. */
export function idDate(id) {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?$/.exec(id);
  if (!m) return undefined;
  const [y, mo, d, h, mi, s = '00'] = m.slice(1);
  const t = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s));
  const same = t.getUTCFullYear() === +y && t.getUTCMonth() === +mo - 1 && t.getUTCDate() === +d && t.getUTCHours() === +h && t.getUTCMinutes() === +mi && t.getUTCSeconds() === +s;
  return same ? `${y}-${mo}-${d}T${h}:${mi}${m[6] ? `:${s}` : ''}` : undefined;
}

/**
 * Rewrite in place each [[ID]], [[ID Title]] and §ID in `doc` naming a note of `byId` ({ doc, title }) as a link to its
 * doc from `from`, or with `keepWikilinks` a wikilink to its title; each node, array and match charged on `meter`.
 * Returns the notices: zettel_link_kept for an ID no note has, the meter's when it runs out.
 */
export function relinkZettel(doc, from, byId, meter, keepWikilinks = false) {
  const notices = [];
  const to = (id, children) => {
    const note = byId.get(id);
    if (!note) notices.push({ code: 'zettel_link_kept', path: '', fix: `no note has the ID ${id}; kept as written` });
    return note && (keepWikilinks ? { type: 'wikilink', target: note.title, children } : { type: 'link', href: docHref(from, note.doc), children });
  };
  // A text node's §IDs as links among its words, pushed to `out`; past the budget the rest stays text.
  const sections = (text, out) => {
    let last = 0;
    for (const m of text.value.matchAll(SECTION)) {
      if (!meter.spend(m[0].length)) break;
      const link = to(m[1], [{ ...text, value: m[0] }]);
      if (!link) continue;
      if (m.index > last) out.push({ ...text, value: text.value.slice(last, m.index) });
      out.push(link);
      last = m.index + m[0].length;
    }
    if (last < text.value.length) out.push(last ? { ...text, value: text.value.slice(last) } : text);
  };
  const stack = [[doc, 'blocks']];
  while (stack.length) {
    const [parent, at] = stack.pop();
    const node = parent[at];
    if (!meter.spend(1 + (Array.isArray(node) ? node.length : 0))) {
      notices.push({ code: meter.limits.notice, path: '', fix: `links past the import's work budget of ${meter.limits.budget} kept as written` });
      break;
    }
    if (Array.isArray(node)) {
      const out = [];
      for (const child of node) {
        if (child?.type === 'text' && typeof child.value === 'string' && child.value.includes('§')) sections(child, out);
        else out.push(child);
      }
      parent[at] = out;
      for (let i = out.length - 1; i >= 0; i--) if (out[i] && typeof out[i] === 'object' && out[i].type !== 'text') stack.push([out, i]);
    } else if (node?.type === 'wikilink') {
      const id = ID_LINK.exec(node.target ?? '')?.[1];
      const link = id && to(id, node.children ?? [{ type: 'text', value: node.target }]);
      if (link) parent[at] = link;
    } else if (node && typeof node === 'object' && node.type !== 'link') {
      const keys = Object.keys(node);
      for (let i = keys.length - 1; i >= 0; i--) if (node[keys[i]] && typeof node[keys[i]] === 'object') stack.push([node, keys[i]]);
    }
  }
  return notices;
}

/** Import the Zettelkasten `folder` into `out`: { docs: [{ file, output, notices }], notices } or { error, output? }. */
export function importZettel(folder, out, { ids = false, keepIds = false, keepWikilinks = false, keepLinks = false, limits } = {}) {
  const notices = [];
  const walk = meterFor(limits);
  let files;
  try {
    files = pagesUnder(folder, walk);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  if (walk.over) notices.push({ code: walk.limits.notice, path: '', fix: `notes past the import's work budget of ${walk.limits.budget} left out` });
  // First every note read and named, so a link can name any note's doc and title; then each relinked and written.
  const notes = [];
  const byId = new Map();
  const taken = new Set();
  const next = new Map();
  for (const file of files) {
    const meter = meterFor(limits);
    let got;
    try {
      if (fs.statSync(path.join(folder, file)).size > meter.limits.budget) throw new Error(`the note is over the import's work budget of ${meter.limits.budget}`);
      const text = fs.readFileSync(path.join(folder, file), 'utf8');
      meter.spend(text.length);
      got = markdownDoc(dotRelative(text), { limits: meter });
    } catch (error) {
      notices.push({ code: 'zettel_note_unreadable', path: file, fix: readWords(error) });
      continue;
    }
    const [, id, named] = NOTE.exec(path.posix.basename(file)) ?? [];
    const first = got.doc.blocks?.[0];
    const heading = first?.type === 'heading' && meter.spend(first.content?.length ?? 0) ? (first.content ?? []).map((c) => c.value ?? '').join('').trim() : '';
    const title = got.doc.title || named?.trim() || heading || id || path.posix.basename(file).replace(PAGE, '');
    const dir = path.posix.dirname(file) === '.' ? '' : `${path.posix.dirname(file)}/`;
    const note = { file, id, title, got, meter, doc: `${unique(`${dir}${(keepIds && id) || slug(title).slice(0, 80).replace(/-+$/, '') || 'note'}`, taken, next)}.json` };
    notes.push(note);
    if (id && !byId.has(id)) byId.set(id, note);
  }
  const docs = [];
  for (const note of notes) {
    const said = keepLinks ? note.got.notices : [...note.got.notices, ...relinkZettel(note.got.doc, note.doc, byId, note.meter, keepWikilinks)];
    const { meta: own, ...rest } = note.got.doc;
    const date = note.id && idDate(note.id);
    const meta = { ...(note.id ? { id: note.id } : {}), ...(date ? { date } : {}), ...own };
    const doc = { title: note.title, ...(Object.keys(meta).length ? { meta } : {}), ...rest };
    const target = path.join(out, note.doc);
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (ids) withIds(doc, said);
      fs.writeFileSync(target, jsonText(doc));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
    docs.push({ file: note.file, output: shown(target), notices: said });
  }
  return { docs, notices };
}

/** `import notes/ -o folder [--from zettel] [--keep-ids] [--keep-wikilinks]`: one doc per note; 0, or 2 when a note folder cannot be read or a doc written. */
export function runZettel(folder, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Zettelkasten folder needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a Zettelkasten folder`);
  const inside = path.relative(path.resolve(folder), path.resolve(output));
  if (!inside || (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside))) throw new UsageError('-o cannot be inside the input folder');
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a Zettelkasten folder');
  const got = importZettel(folder, output, { ids: opts.ids, keepIds: opts.keepIds, keepWikilinks: opts.keepWikilinks, keepLinks: opts.keepLinks });
  return printFolderImport(folder, got, opts, io);
}
