// SPDX-License-Identifier: Apache-2.0
// check --affected <ref>: of the docs a check would walk, those added, changed or renamed since the merge base of
// <ref> and HEAD, and every doc that links to one of them or to a doc deleted or renamed away since, so a pull
// request's check reads a handful of docs, not the folder, and still catches the links the change broke.

import fs from 'node:fs';
import path from 'node:path';
import { git, mergeBase } from './changed-docs.js';
import { isRelative, target } from './link-list.js';
import { allLinks } from './wikilinks.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const baseKey = (file) => path.basename(file).replace(/\.json$/i, '').toLowerCase();

/** A doc's parsed JSON, or null when it cannot be read or parsed (the checks report why). */
function docAt(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

/**
 * git diff --name-status from `commit` to the working tree, renames followed: [{ status, file, from }],
 * status A, C, M, R or D, each path absolute, `from` a rename's or copy's old path; null when git fails.
 */
export function changes(commit, pathspecs, top) {
  const listed = git(['diff', '--name-status', '-M', '-z', commit, '--', ...pathspecs]);
  if (listed.status !== 0) return null;
  const parts = listed.stdout.toString('utf8').split('\0');
  const rows = [];
  for (let i = 0; i < parts.length - 1; ) {
    const status = parts[i++].charAt(0);
    const from = status === 'R' || status === 'C' ? path.join(top, parts[i++]) : undefined;
    rows.push({ status, file: path.join(top, parts[i++]), from });
  }
  return rows.filter((r) => r.file.endsWith('.json'));
}

/**
 * The docs of `walked` (the files a plain check of the folders given would read) that --affected `ref` checks:
 * { docs: [{ file, why }], base } in walk order, `why` "added", "changed", "renamed from x" or "links to x";
 * { error } in plain words outside a git checkout or for an unknown ref.
 */
export function affectedDocs(ref, pathspecs, walked) {
  if (git(['rev-parse', '--is-inside-work-tree']).stdout?.toString().trim() !== 'true') return { error: '--affected needs a git checkout, and this folder is not in one' };
  const base = mergeBase(ref);
  if (base === undefined) return { error: `--affected ${shown(ref)}: no such commit in this checkout` };
  const top = git(['rev-parse', '--show-toplevel']).stdout.toString('utf8').replace(/\n$/, '');
  const rows = changes(base, pathspecs, top);
  if (!rows) return { error: `--affected ${shown(ref)}: git diff failed` };
  const name = (abs) => shown(path.relative(process.cwd(), abs));
  const why = new Map(); // a walked doc's absolute path to why it is in the set
  const gone = new Map(); // each changed, added or deleted doc's absolute path to its name, as a link target
  for (const r of rows) {
    if (r.from) gone.set(r.from, name(r.from));
    gone.set(r.file, name(r.file));
    if (r.status === 'D') continue;
    why.set(r.file, r.status === 'A' || r.status === 'C' ? 'added' : r.status === 'R' ? `renamed from ${name(r.from)}` : 'changed');
  }
  const own = new Set(walked.map((f) => path.resolve(f)));
  for (const f of [...why.keys()]) if (!own.has(f)) why.delete(f);
  // A [[wikilink]] names a doc by its file name or title; a deleted doc's title is gone, so by file name alone.
  const keys = new Map([...gone].map(([abs, shownName]) => [baseKey(abs), shownName]));
  for (const abs of why.keys()) {
    const doc = docAt(abs);
    if (isMap(doc) && typeof doc.title === 'string' && doc.title.trim()) keys.set(doc.title.trim().toLowerCase(), gone.get(abs));
  }
  for (const file of walked) {
    const abs = path.resolve(file);
    if (why.has(abs)) continue;
    const doc = docAt(abs);
    if (doc === null) continue;
    const hit = new Set();
    for (const l of allLinks(blocksOf(doc))) {
      if (l.kind === 'wikilink') {
        const cut = l.target.indexOf('#');
        const key = (cut < 0 ? l.target : l.target.slice(0, cut)).trim().toLowerCase();
        if (keys.has(key)) hit.add(keys.get(key));
      } else if (isRelative(l.href) && target(l.href) !== '') {
        const to = gone.get(path.resolve(path.dirname(abs), target(l.href)));
        if (to !== undefined) hit.add(to);
      }
    }
    if (hit.size) why.set(abs, `links to ${[...hit].join(', ')}`);
  }
  return { docs: walked.filter((f) => why.has(path.resolve(f))).map((f) => ({ file: f, why: why.get(path.resolve(f)) })), base };
}

/** --verbose's lines: the set's size, then each doc with why it is in it. */
export const affectedLines = (ref, docs) => `affected ${shown(ref)}: ${docs.length} doc${docs.length === 1 ? '' : 's'}\n` + docs.map((d) => `  ${shown(d.file)}: ${d.why}\n`).join('');
