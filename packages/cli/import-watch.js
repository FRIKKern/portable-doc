// SPDX-License-Identifier: Apache-2.0
// `import <folder> -o <folder> --watch`: after the first import, re-import each note as it is saved,
// so the docs keep in step with their notes. Renamed notes move their docs and the links to them;
// added ones get the links already written to them; deleted ones leave their docs orphaned, or remove
// them with --prune.

import fs from 'node:fs';
import path from 'node:path';
import { isFolder } from './check.js';
import { addresses, decoded } from './link-list.js';
import { jsonText, writeWords } from './shared.js';
import { shown } from './words.js';
import { DEBOUNCE_MS } from './commands/watch.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const exists = (file) => fs.existsSync(file) && !isFolder(file);
const textOf = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
};

/** Whether a changed path under the watched folder, relative to it, is a note: dot folders, node_modules and editor temp names left out. */
function isNotePath(rel, endings) {
  const parts = rel.split(/[\\/]/);
  const base = parts.at(-1);
  return endings.test(base) && !/^[#~]/.test(base) && !parts.some((p) => p.startsWith('.') || p === 'node_modules');
}

/** A relative address as [the path it names, its ?query and #fragment]; undefined for a URL, a rooted path or one with no path. */
function splitPath(href) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('/') || href.startsWith('\\')) return undefined;
  const [, part, rest] = href.match(/^([^?#]*)(.*)$/s);
  return part ? [part, rest] : undefined;
}

/** Point each relative address in the doc at `file` that names `from` at `to` instead; the count rewritten. */
function moveLinks(file, from, to) {
  const text = textOf(file);
  if (text === undefined) return 0;
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    return 0;
  }
  const dir = path.dirname(path.resolve(file));
  let moved = 0;
  for (const { href, sets } of addresses(doc.blocks ?? [])) {
    const [part, rest] = splitPath(href) ?? [];
    if (!part || path.resolve(dir, part) !== path.resolve(from)) continue;
    let rel = path.relative(dir, path.resolve(to)).split(path.sep).join('/');
    if (part.startsWith('./') && !rel.startsWith('../')) rel = `./${rel}`;
    for (const set of sets) set(rel + rest);
    moved += 1;
  }
  if (moved) fs.writeFileSync(file, jsonText(doc));
  return moved;
}

/**
 * Watch `folder` until `stopped` resolves, keeping each note's doc under the -o folder in step: `notes` (the
 * import's list, changed in place), `target(note)` its doc, `importNote(text, note)` as the folder import
 * converts it, { doc, notices, images, pictures, failure }, `save(note, out)` writing its doc and images
 * (a failure as { message }). `watch` is fs.watch and `clock` holds setTimeout and clearTimeout: both
 * replaceable in tests. Resolves to the exit code.
 */
export async function watchNotes({ folder, notes, endings, target, importNote, save, prune, io, watch = fs.watch, clock = globalThis, stopped }) {
  const texts = new Map(notes.map((n) => [n, textOf(n)]));
  const added = new Set(); // notes new since the first import, their docs not written yet
  const landed = new Set(); // those whose docs now are, the links to them not yet looked at
  const convert = (text, note) => importNote(text.replace(/^\uFEFF/, ''), note);

  /** Import `note` again to its doc, written only when its bytes differ; its line printed unless `quiet`. False when it failed. */
  function reimport(note, quiet = false) {
    const text = textOf(note);
    if (text === undefined) return void io.stderr(`${shown(note)}: cannot read it\n`), false;
    texts.set(note, text);
    const out = convert(text, note);
    const doc = target(note);
    if (out.failure) return void io.stderr(`${shown(note)}: ${out.failure.message}\n`), false;
    const same = textOf(doc) === jsonText(out.doc);
    const error = same ? undefined : save(note, out);
    if (error) return void io.stderr(`${shown(doc)}: ${error.message}\n`), false;
    if (added.delete(note)) landed.add(note);
    if (!quiet) io.stdout(`${shown(note)} -> ${shown(doc)}: ${plural(out.notices.length, 'notice')}, ${same ? 'unchanged' : 'written'}\n`);
    return true;
  }

  /**
   * Point the links that were written to a landed note before it was there at its doc, in each doc that has one.
   * Only the addresses change, so an edit made to a doc by hand stays. What an address becomes is what importing the
   * doc's own note now makes of it: nothing with --keep-links, and the doc's own name in a Notion export.
   */
  function relinkLanded() {
    const late = new Set([...landed].filter((n) => texts.has(n)).map((n) => path.resolve(n)));
    landed.clear();
    if (!late.size) return;
    for (const note of notes) {
      const file = target(note);
      let doc;
      try {
        doc = JSON.parse(textOf(file) ?? 'null');
      } catch {
        continue; // not JSON just now: left as it is, as a rename leaves it
      }
      const from = path.dirname(path.resolve(note));
      const toLate = (href) => {
        const [part] = splitPath(href) ?? [];
        return part !== undefined && late.has(path.resolve(from, decoded(part)));
      };
      const held = addresses(doc?.blocks ?? []).filter(({ href }) => toLate(href));
      const text = texts.get(note);
      if (!held.length || text === undefined) continue;
      const becomes = new Map();
      for (const { code, href, to } of convert(text, note).notices ?? []) {
        if (code !== 'link_to_doc' || !toLate(href)) continue;
        const [part, rest] = splitPath(href);
        becomes.set(part, to.slice(0, to.length - rest.length)); // not split again: a Notion doc's name may hold a #
      }
      let moved = 0;
      for (const { href, sets } of held) {
        const [part, rest] = splitPath(href);
        if (!becomes.has(part)) continue;
        for (const set of sets) set(becomes.get(part) + rest);
        moved += 1;
      }
      if (!moved) continue;
      const error = save(note, { doc });
      if (error) io.stderr(`${shown(file)}: ${error.message}\n`);
      else io.stdout(`${shown(file)}: ${plural(moved, 'link')} rewritten\n`);
    }
  }

  function apply(files) {
    const gone = files.filter((f) => texts.has(f) && !exists(f));
    const fresh = files.filter((f) => !texts.has(f) && exists(f));
    const renames = [];
    for (const old of gone) {
      const was = texts.get(old);
      const to = fresh.find((f) => textOf(f) === was);
      if (to !== undefined) renames.push([old, to]), fresh.splice(fresh.indexOf(to), 1);
    }
    for (const old of gone) notes.splice(notes.indexOf(old), 1), texts.delete(old), added.delete(old);
    for (const note of [...fresh, ...renames.map(([, to]) => to)]) {
      const clash = notes.find((n) => target(n) === target(note));
      if (clash) {
        io.stderr(`${shown(note)} and ${shown(clash)} would both write ${shown(target(note))}; left out\n`);
        continue;
      }
      notes.push(note);
      added.add(note);
      texts.set(note, undefined); // known now; reimport reads it
    }
    notes.sort();
    for (const [old, to] of renames) {
      if (!texts.has(to)) continue;
      const from = target(old);
      if (!reimport(to, true)) continue; // its doc stays where it was
      let moved = 0;
      try {
        if (exists(from) && path.resolve(from) !== path.resolve(target(to))) fs.rmSync(from);
        for (const n of notes) if (n !== to) moved += moveLinks(target(n), from, target(to));
      } catch (error) {
        io.stderr(`${shown(from)}: cannot move it: ${writeWords(error)}\n`);
        continue;
      }
      io.stdout(`${shown(old)} renamed ${shown(to)}: ${shown(from)} moved to ${shown(target(to))}, ${plural(moved, 'link')} rewritten\n`);
    }
    for (const old of gone.filter((g) => !renames.some(([o]) => o === g))) {
      const doc = target(old);
      if (!exists(doc)) io.stdout(`${shown(old)}: deleted\n`);
      else if (!prune) io.stdout(`${shown(old)}: deleted; ${shown(doc)} is now orphaned (--prune removes it)\n`);
      else {
        try {
          fs.rmSync(doc);
          io.stdout(`${shown(old)}: deleted, ${shown(doc)} removed\n`);
        } catch (error) {
          io.stderr(`${shown(doc)}: cannot remove it: ${writeWords(error)}\n`);
        }
      }
    }
    for (const note of files) if (texts.has(note) && exists(note) && !renames.some(([, to]) => to === note)) reimport(note);
    relinkLanded();
  }

  let queue = Promise.resolve(); // one batch at a time, in save order
  const changed = new Set();
  let timer;
  const saved = (_event, name) => {
    if (name == null || !isNotePath(String(name), endings)) return;
    changed.add(path.join(folder, String(name)));
    clock.clearTimeout(timer);
    // A burst of saves within DEBOUNCE_MS counts once, so an editor that saves by rename reads as one change.
    timer = clock.setTimeout(() => {
      timer = undefined;
      const files = [...changed].sort();
      changed.clear();
      return (queue = queue.then(() => apply(files)).catch((error) => io.stderr(`portable-doc import: ${shown(error?.message ?? error)}\n`)));
    }, DEBOUNCE_MS);
  };

  let watcher;
  try {
    watcher = watch(folder, { recursive: true }, saved);
  } catch (error) {
    io.stderr(`portable-doc import: cannot watch ${shown(folder)} for changes: ${shown(error?.message ?? error)}\n`);
    return 2;
  }
  io.stderr(`Watching ${shown(folder)} (Ctrl-C stops)\n`);
  const failed = new Promise((resolve) =>
    watcher.on?.('error', (error) => {
      io.stderr(`portable-doc import: ${shown(folder)} can no longer be watched: ${shown(error?.message ?? error)}\n`);
      resolve(2);
    }),
  );
  const code = await Promise.race([stopped.then(() => 0), failed]);
  watcher.close();
  clock.clearTimeout(timer);
  await queue;
  return code;
}
