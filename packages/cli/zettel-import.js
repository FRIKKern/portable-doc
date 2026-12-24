// SPDX-License-Identifier: Apache-2.0
// `import notes/ -o folder`: a Zettelkasten folder from The Archive, zk or Zettlr, its notes named by a timestamp ID.
//   202312031200 Title.md, 202312031200.md  a note; its ID (12 digits, or 14 with seconds) as meta.id and the time
//                                       it names as meta.date; its title the name after the ID, else its first
//                                       heading, else the ID; front matter's title and meta come first
//   [[202312031200]], [[202312031200 Title]], §202312031200
//                                       a link to the doc of the note with that ID (./title.json), or with
//                                       --keep-wikilinks a wikilink to its title; an ID no note has is kept as
//                                       written, with a zettel_link_kept notice
//   #tags                               as the Markdown import reads them
// Each doc is named by its note's title (a slug, -2, -3 for a clash in its folder), or by its ID with --keep-ids.
// A folder is a Zettelkasten when at least two of the notes at its top, and at least half, are ID-named (or with
// --from zettel). Every note draws on its own meter (import-work.js), the folder walk, the naming and the link
// rewriting on the folder's, so a hostile note is cut with the meter's notice. Only real files under the folder
// are read (no symlink, no dot folder); nothing is fetched.

import fs from 'node:fs';
import path from 'node:path';
import { meterFor } from '@portable-doc/text';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { docHref, pagesUnder } from './github-wiki-import.js';
import { textInside } from './import-file.js';
import { markdownDoc } from './import-kit.js';
import { withIds } from './import-ids.js';
import { dotRelative } from './import-url.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

const NOTE = /\.(?:md|markdown)$/i;
// A note's ID at the start of its name, then the end, a space, a hyphen, an underscore or a dot.
const NAMED = /^(\d{14}|\d{12})(?=$|[\s._-])[\s_-]*(.*)$/s;
const LINKED = /^(\d{14}|\d{12})(?:\s+.*)?$/s;
const SECTION = /§(\d{14}|\d{12})(?!\d)/g;
const t = (value) => ({ type: 'text', value });

/** The time a 12- or 14-digit ID names, as YYYY-MM-DDTHH:MM:SS (the ID has no zone); undefined when it is no time. */
export function dateOf(id) {
  const [, y, mo, d, h, mi, s = '00'] = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?$/.exec(id) ?? [];
  if (!y || Number(mo) < 1 || Number(mo) > 12 || Number(d) < 1 || Number(d) > 31 || Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) return undefined;
  return `${y}-${mo}-${d}T${h}:${mi}:${s}`;
}

/** A Zettelkasten folder: at least two of the notes at its top, and at least half, named by an ID; false for a folder it cannot read. */
export function isZettel(folder) {
  try {
    const meter = meterFor();
    let notes = 0;
    let named = 0;
    for (const e of fs.readdirSync(folder, { withFileTypes: true })) {
      if (!meter.spend(2 + e.name.length)) return false;
      if (!e.isFile() || !NOTE.test(e.name)) continue;
      notes += 1;
      if (NAMED.test(e.name.replace(NOTE, ''))) named += 1;
    }
    return named >= 2 && named * 2 >= notes;
  } catch {
    return false;
  }
}

/**
 * Rewrite in place each [[ID]], [[ID Title]] and §ID in `doc` that names a note of `byId` ({ doc, title }) as a
 * link to its doc from `from` (the doc's path), or with `keep` a wikilink to its title, each node charged on
 * `meter`. Returns the notices: zettel_link_kept for an ID no note has, the meter's when it runs out.
 */
export function relinkZettel(doc, from, byId, meter, keep = false) {
  const notices = [];
  const find = (id) => {
    const to = byId.get(id);
    if (!to) notices.push({ code: 'zettel_link_kept', path: '', fix: `no note has the ID ${id}; kept as written` });
    return to;
  };
  const linkTo = (to, words) => (keep ? { type: 'wikilink', target: to.title, children: [t(words)] } : { type: 'link', href: docHref(from, to.doc), children: [t(words)] });
  // A text's §IDs as links, the words between as text; a § past the budget stays in the text.
  const sections = (value) => {
    const parts = [];
    let last = 0;
    for (const m of value.matchAll(SECTION)) {
      if (!meter.spend(m[0].length)) break;
      const to = find(m[1]);
      if (!to) continue;
      if (m.index > last) parts.push(t(value.slice(last, m.index)));
      parts.push(linkTo(to, m[0]));
      last = m.index + m[0].length;
    }
    return last ? [...parts, ...(last < value.length ? [t(value.slice(last))] : [])] : null;
  };
  const stack = [[doc, 'blocks']];
  while (stack.length) {
    const [parent, at] = stack.pop();
    const node = parent[at];
    if (!meter.spend(1)) {
      notices.push({ code: meter.limits.notice, path: '', fix: `links past the import's work budget of ${meter.limits.budget} kept as written` });
      break;
    }
    if (Array.isArray(node)) {
      const next = [];
      for (const item of node) {
        if (!meter.spend(1)) break;
        const split = item?.type === 'text' && typeof item.value === 'string' && item.value.includes('§') ? sections(item.value) : null;
        for (const part of split ?? [item]) next.push(part);
      }
      // Cut short by the budget, the list stays as it was.
      if (!meter.over) parent[at] = next;
      const kept = parent[at];
      for (let i = kept.length - 1; i >= 0; i--) if (kept[i] && typeof kept[i] === 'object') stack.push([kept, i]);
    } else if (node?.type === 'wikilink') {
      const m = LINKED.exec((node.target ?? '').trim());
      const to = m && find(m[1]);
      if (to) parent[at] = linkTo(to, node.children?.map((c) => c.value ?? '').join('') || node.target);
    } else if (node && typeof node === 'object' && node.type !== 'link') {
      // A link's words are never split: a § link made here holds its §ID again.
      const keys = Object.keys(node);
      for (let i = keys.length - 1; i >= 0; i--) if (node[keys[i]] && typeof node[keys[i]] === 'object') stack.push([node, keys[i]]);
    }
  }
  return notices;
}

/** One note's Markdown as { doc, notices, meter }, read on its own meter, its relative addresses led by ./. */
export function readZettelNote(text, limits) {
  const meter = meterFor(limits);
  meter.spend(text.length);
  const { doc, notices } = markdownDoc(dotRelative(text), { limits: meter });
  return { doc, notices, meter };
}

/** Import the Zettelkasten `folder` into `out`: { docs: [{ file, output, notices }], notices } or { error, output? }. */
export function importZettel(folder, out, { ids = false, keepIds = false, keepWikilinks = false, limits, onRead } = {}) {
  const notices = [];
  const meter = meterFor(limits);
  let all;
  try {
    all = pagesUnder(folder, meter);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  if (meter.over) notices.push({ code: meter.limits.notice, path: '', fix: `notes past the import's work budget of ${meter.limits.budget} left out` });
  const notes = [];
  let root;
  for (const file of all) {
    onRead?.(file);
    try {
      // Through fileInside (import-file.js): the folder's own regular file, one name, no FIFO, within the budget.
      notes.push({ file, ...readZettelNote(textInside((root ??= fs.realpathSync(folder)), file, meter.limits.budget), limits) });
    } catch (error) {
      notices.push({ code: 'zettel_note_unreadable', path: file, fix: readWords(error) });
    }
  }
  // Each note's ID, title and doc; the first note with an ID is the one its links reach.
  const byId = new Map();
  const taken = new Map();
  for (const note of notes) {
    if (!meter.spend(64 + note.file.length)) break;
    const dir = path.posix.dirname(note.file);
    const [, id, rest = ''] = NAMED.exec(path.posix.basename(note.file).replace(NOTE, '')) ?? [];
    const heading = note.doc.blocks?.find((b) => b.type === 'heading');
    note.title = note.doc.title ?? (rest.trim() || heading?.content?.map((c) => c.value ?? '').join('').trim() || id || path.posix.basename(note.file).replace(NOTE, ''));
    note.id = id;
    if (!taken.has(dir)) taken.set(dir, { names: new Set(), next: new Map() });
    const names = taken.get(dir);
    const name = unique((keepIds && id) || slug(note.title).slice(0, 80).replace(/-+$/, '') || 'note', names.names, names.next);
    note.out = dir === '.' ? `${name}.json` : `${dir}/${name}.json`;
    if (id && !byId.has(id)) byId.set(id, { doc: note.out, title: note.title });
  }
  const docs = [];
  for (const note of notes) {
    if (!note.out) {
      notices.push({ code: meter.limits.notice, path: note.file, fix: `the note past the import's work budget of ${meter.limits.budget} left out` });
      continue;
    }
    const said = [...note.notices, ...relinkZettel(note.doc, note.out, byId, note.meter, keepWikilinks)];
    const { meta, ...rest } = note.doc;
    delete rest.title;
    const own = { ...meta, ...(note.id ? { id: note.id, ...(dateOf(note.id) && !meta?.date ? { date: dateOf(note.id) } : {}) } : {}) };
    const doc = { title: note.title, ...(Object.keys(own).length ? { meta: own } : {}), ...rest };
    const target = path.join(out, note.out);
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

/** `import notes/ -o folder [--from zettel] [--keep-ids] [--keep-wikilinks]`: one doc per note; 0, or 2 when the folder cannot be read or a file written. */
export function runZettel(folder, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Zettelkasten folder needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a Zettelkasten folder`);
  const inside = path.relative(path.resolve(folder), path.resolve(output));
  if (!inside || (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside))) throw new UsageError('-o cannot be inside the input folder');
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a Zettelkasten folder');
  const got = importZettel(folder, output, { ids: opts.ids, keepIds: opts.keepIds, keepWikilinks: opts.keepWikilinks, onRead: io.onRead });
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(folder), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(folder)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(folder), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(path.join(folder, d.file))} -> ${d.output}\n`).join(''));
    const all = [...got.notices.map((n) => ({ ...n, file: n.path, path: '' })), ...got.docs.flatMap((d) => d.notices.map((n) => ({ ...n, file: d.file })))];
    const lines = all.map((n) => `${shown(folder)}:${n.file}${n.line ? `:${n.line}` : ''}: ${n.code}${n.path ? ` at ${n.path}` : ''}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
