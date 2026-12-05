// SPDX-License-Identifier: Apache-2.0
// `import notes.bear2bk -o folder`: a Bear backup, a zip of TextBundles, one per note. Each bundle is read by the
// TextBundle import (readTextBundle) and written as one doc, <slug of its title>.json (-2, -3 for a clash): Bear's
// creation and modification dates as meta.date and meta.updated, pinned and archived as meta.pinned and meta.archived,
// its #tags as meta.tags, the assets it references copied to <doc>-assets/. Trashed notes are left out, counted in one
// notice. A [[link]] naming another note of the backup by its title becomes a link to ./<its doc>.json.
// The zip is read with zip.js's caps; the walk through its files draws from one work meter and each note's read and
// walk from its own (meterFor), so a backup of 10,000 bundles is cut where the meter runs out, not walked whole.
// Nothing outside the backup is read and nothing is fetched.

import fs from 'node:fs';
import path from 'node:path';
import { entryWriter } from './inside-folder.js';
import { meterFor } from '@portable-doc/text';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { slug } from './anchors.js';
import { isFolder } from './check.js';
import { unique } from './feed-import.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { readInfo, readTextBundle } from './textbundle-import.js';
import { shown } from './words.js';
import { unzip } from './zip.js';

export const isBear = (file) => typeof file === 'string' && /\.bear2bk$/i.test(file);

// What one zip entry costs the walk's meter: about a short line of text.
const ENTRY_WORK = 64;
// A bundle's entries: Name.textbundle/<file>, under any folder the backup wraps them in.
const BUNDLE = /^((?:[^/]*\/)*?([^/]+)\.textbundle)\/(.+)$/i;

const flag = (v) => v === true || v === 1 || v === '1';
const iso = (v) => {
  const t = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(v) : NaN;
  return Number.isNaN(t) ? undefined : new Date(t).toISOString().replace(/\.000Z$/, 'Z');
};

/** The zip's entries as bundles, [{ key, base, files }] in zip order, while `meter` lasts; `cut` the entries past it. */
function bundlesOf(entries, meter) {
  const bundles = new Map();
  let cut = 0;
  for (const entry of entries) {
    if (!meter.spend(ENTRY_WORK)) {
      cut = entries.length - entries.indexOf(entry);
      break;
    }
    const m = BUNDLE.exec(entry.name);
    if (!m || entry.name.endsWith('/')) continue;
    if (!bundles.has(m[1])) bundles.set(m[1], { key: m[1], base: m[2], files: new Map() });
    bundles.get(m[1]).files.set(m[3], entry.data);
  }
  return { bundles: [...bundles.values()], cut };
}

/**
 * Walk `doc`'s blocks while `meter` lasts: its tag nodes' names, returned, and each [[wikilink]] whose target
 * (before any #heading) `byTitle` holds replaced by a link to ./<that doc>.json, the heading as its #anchor.
 */
function tagsAndLinks(doc, byTitle, meter) {
  const tags = new Set();
  const walk = (v, depth) => {
    if (depth >= MAX_VALUE_DEPTH || !meter.spend(1)) return;
    if (Array.isArray(v)) {
      v.forEach((x, i) => {
        const [title, heading = ''] = x?.type === 'wikilink' && !x.embed && typeof x.target === 'string' ? x.target.split('#') : [];
        const name = title === undefined ? undefined : byTitle.get(title.trim());
        if (name) v[i] = { type: 'link', href: `./${encodeURIComponent(name)}.json${slug(heading) ? `#${slug(heading)}` : ''}`, children: Array.isArray(x.children) ? x.children : [] };
        walk(v[i], depth + 1);
      });
      return;
    }
    if (v === null || typeof v !== 'object') return;
    if (v.type === 'tag' && typeof v.name === 'string' && v.name.trim()) tags.add(v.name.trim());
    for (const x of Object.values(v)) walk(x, depth + 1);
  };
  walk(doc.blocks, 0);
  return [...tags];
}

/**
 * Import the Bear backup `file` into `folder`: { docs: [{ output, notices }], notices } or { error: { kind, message }, output? }.
 * `limits`: the work limits of the walk and of each note.
 */
export function importBear(file, folder, { ids = false, limits } = {}) {
  const meter = meterFor(limits);
  let found;
  try {
    found = bundlesOf(unzip(fs.readFileSync(file)), meter);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  if (!found.bundles.length) return { error: { kind: 'read', message: 'no .textbundle in the zip: is it a Bear backup (.bear2bk)?' } };
  const taken = new Set();
  const next = new Map();
  const notes = [];
  const notices = [];
  let trashed = 0;
  // The bundles are those the walk's meter listed; each note's read and walk draw from its own meter.
  for (const bundle of found.bundles) {
    const bear = readInfo(bundle.files.get('info.json') ?? Buffer.alloc(0))['net.shinyfrog.bear'] ?? {};
    if (flag(bear.trashed)) {
      trashed++;
      continue;
    }
    const name = unique(slug(bundle.base).slice(0, 80).replace(/-+$/, '') || 'note', taken, next);
    const own = meterFor(limits);
    const got = readTextBundle(bundle.key, { files: bundle.files, stem: name, ids, limits: own });
    if (got.error) {
      notices.push({ code: 'bear_note_unreadable', path: bundle.key, fix: got.error });
      continue;
    }
    const pairs = [['date', iso(bear.creationDate)], ['updated', iso(bear.modificationDate)], ['pinned', flag(bear.pinned) || undefined], ['archived', flag(bear.archived) || undefined]];
    const { title, meta, ...rest } = got.doc;
    const doc = { ...(title === undefined ? {} : { title }), meta: { ...meta, ...Object.fromEntries(pairs.filter(([, v]) => v !== undefined)) }, ...rest };
    notes.push({ name, titles: [title, bundle.base], meter: own, ...got, doc });
  }
  if (trashed) notices.push({ code: 'bear_trashed_left_out', path: '', count: trashed, fix: 'restore a note from the trash in Bear and back up again to import it' });
  if (found.cut) notices.push({ code: meter.limits.notice, path: '', count: found.cut, fix: `the backup's files are over the import's work budget of ${meter.limits.budget}; the notes past it are left out` });
  const byTitle = new Map();
  for (const note of notes) for (const t of note.titles) if (typeof t === 'string' && t.trim() && !byTitle.has(t.trim())) byTitle.set(t.trim(), note.name);
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch (error) {
    return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(folder) };
  }
  const docs = [];
  // Every name comes from the backup: written only inside the folder, never twice (inside-folder.js).
  const write = entryWriter(folder);
  for (const note of notes) {
    const tags = tagsAndLinks(note.doc, byTitle, note.meter);
    const had = Array.isArray(note.doc.meta.tags) ? note.doc.meta.tags : [];
    if (tags.length) note.doc.meta.tags = [...new Set([...had, ...tags])];
    if (!Object.keys(note.doc.meta).length) delete note.doc.meta;
    const target = path.join(folder, `${note.name}.json`);
    let at = target;
    try {
      write(`${note.name}.json`, jsonText(note.doc));
      for (const asset of note.assets) {
        at = path.join(folder, String(asset.name));
        write(asset.name, asset.data);
      }
    } catch (e) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(e)}` }, output: shown(at) };
    }
    docs.push({ output: shown(target), notices: note.notices.map((n) => ({ ...n, note: `${note.name}.json` })) });
  }
  return { docs, notices };
}

/** `import notes.bear2bk -o folder`: one doc per live note; 0, or 2 when the backup cannot be read or a file written. */
export function runBear(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Bear backup needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a Bear backup`);
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a Bear backup');
  const got = importBear(file, output, { ids: opts.ids });
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(file)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(file)} -> ${d.output}\n`).join(''));
    const all = [...got.notices, ...got.docs.flatMap((d) => d.notices)];
    const lines = all.map((n) => `${shown(file)}${n.note ? `:${n.note}` : ''}: ${n.code}${n.path ? ` at ${n.path}` : ''}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
