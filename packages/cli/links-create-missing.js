// SPDX-License-Identifier: Apache-2.0
// `links --create-missing`: a stub doc for each [[wikilink]] or relative .json link whose doc is not written yet,
// so a team can link first and write later, as a wiki's red link allows. Only inside the folder given; never over a file.

import fs from 'node:fs';
import path from 'node:path';
import { slug } from './anchors.js';
import { isRelative, links, target } from './link-list.js';
import { UsageError, jsonText, load, writeWords } from './shared.js';
import { shown } from './words.js';
import { wikiMatches, wikiPages, wikilinks } from './wikilinks.js';
import { filledDoc, shaped } from './commands/new.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** Whether `doc` is a stub links --create-missing wrote and nobody has written yet: meta.stub true. */
export const isStub = (doc) => isMap(doc) && isMap(doc.meta) && doc.meta.stub === true;

/** A page title as a file name, as the importers name pages: a slug of at most 80 characters, else `page`. */
export const stubName = (title) => `${slug(title).slice(0, 80).replace(/-+$/, '') || 'page'}.json`;

// A .json file name as a title: setup.json reads Setup, rate-limits.json Rate limits.
const titleOf = (file) => {
  const words = path.basename(file).replace(/\.json$/i, '').replace(/[-_]+/g, ' ').trim() || 'Untitled';
  return words[0].toUpperCase() + words.slice(1);
};

/** Whether `at` lies under the folder `root`, both read through their real paths (a symlinked folder that leaves it does not). */
function inside(root, at) {
  let up = at;
  while (!fs.existsSync(up) && path.dirname(up) !== up) up = path.dirname(up);
  try {
    const rel = path.relative(fs.realpathSync(root), path.join(fs.realpathSync(up), path.relative(up, at)));
    return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
  } catch {
    return false;
  }
}

// A link back to `from` written from the folder of `at`.
const backLink = (at, from) => {
  const rel = path.relative(path.dirname(at), from).split(path.sep).map(encodeURIComponent).join('/');
  return rel.startsWith('..') ? rel : `./${rel}`;
};

/** The stub doc for `plan` ({ at, title, from }): the title, meta.stub, a paragraph naming the docs linking to it, then `template`'s blocks, filled. */
function stubDoc(plan, template) {
  const from = [...plan.from];
  const listed = from.flatMap((f, i) => [...(i ? [{ type: 'text', value: ', ' }] : []), { type: 'text', value: path.basename(f), marks: [{ type: 'link', href: backLink(plan.at, f) }] }]);
  const note = { type: 'paragraph', content: [{ type: 'text', value: 'This page is a stub: other docs link to it and nothing is written here yet. Linked from ' }, ...listed, { type: 'text', value: '.' }] };
  if (template === undefined) return { title: plan.title, meta: { stub: true }, blocks: [note] };
  const shape = shaped(template, plan.title);
  if (shape.error) throw new UsageError(shape.error);
  const fill = filledDoc(shape, { keep: false, label: `template ${shown(template)}` });
  if (fill.error) throw new UsageError(fill.error);
  const doc = fill.doc;
  return { ...doc, title: plan.title, meta: { ...(isMap(doc.meta) ? doc.meta : {}), stub: true }, blocks: [note, ...blocksOf(doc)] };
}

/**
 * links --create-missing over `inputs` ([{ file, root }], root the folder a stub must stay in): plan a stub per missing target,
 * once per file (a [[title]] once per run), then write each with no overwrite, or with `dryRun` only name it.
 * `nearby(file)` gives the wikiPages of the docs in a doc's own folder, as links --check reads them. Exit 0, 2 when a file failed.
 */
export async function createMissing(inputs, io, { dryRun = false, template, nearby = () => [] } = {}) {
  let failed = false;
  const loaded = [];
  for (const { file, root } of inputs) {
    const input = await load(file, io, { markdown: true });
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else loaded.push({ file, root, doc: input.doc });
  }
  const pages = wikiPages(loaded.map((l) => ({ file: l.file, doc: l.doc })));
  const plans = new Map(); // a stub's absolute path → { at, shownAt, title, from }
  const byTitle = new Map(); // a [[title]]'s lower-cased name → its stub's path, so the folder makes it once
  const plan = (at, title, l) => {
    if (fs.existsSync(at) || !inside(l.root, at)) return;
    if (!plans.has(at)) plans.set(at, { at, shownAt: path.join(l.root, path.relative(path.resolve(l.root), at)), title, from: new Set() });
    plans.get(at).from.add(path.resolve(l.file));
    return at;
  };
  for (const l of loaded) {
    const dir = path.dirname(path.resolve(l.file));
    for (const w of wikilinks(blocksOf(l.doc))) {
      const page = w.target.split('#')[0].trim();
      const key = page.toLowerCase();
      if (page === '' || pages.some((p) => p.keys.has(key)) || wikiMatches(page, nearby(l.file)).length) continue;
      const at = byTitle.get(key) ?? plan(path.join(dir, stubName(page)), page, l);
      if (at !== undefined) byTitle.set(key, at), plans.get(at).from.add(path.resolve(l.file));
    }
    for (const r of links(blocksOf(l.doc))) {
      if (!isRelative(r.href) || !/\.json$/i.test(target(r.href))) continue;
      const at = path.resolve(dir, target(r.href));
      plan(at, titleOf(at), l);
    }
  }
  const made = [...plans.values()].map((p) => ({ ...p, doc: stubDoc(p, template) }));
  let written = 0;
  for (const p of made) {
    if (dryRun) {
      io.stdout(`would create ${shown(p.shownAt)}\n`);
      continue;
    }
    try {
      fs.mkdirSync(path.dirname(p.at), { recursive: true });
      fs.writeFileSync(p.at, jsonText(p.doc), { flag: 'wx' });
      written++;
      io.stdout(`created ${shown(p.shownAt)}\n`);
    } catch (error) {
      failed = true;
      io.stderr(`${shown(p.shownAt)}: cannot write: ${writeWords(error)}\n`);
    }
  }
  const n = dryRun ? made.length : written;
  io.stdout(`${dryRun ? 'would create' : 'created'} ${n} stub doc${n === 1 ? '' : 's'}\n`);
  return failed ? 2 : 0;
}
