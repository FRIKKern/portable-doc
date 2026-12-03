// SPDX-License-Identifier: Apache-2.0
// `relink --redirects <map.json>`: rewrite every link to a renamed #anchor, as anchors --since --redirects maps
// them ({ doc, from, to }), across the docs given: #from inside the doc, doc.json#from and [[Page#from]] elsewhere.

import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { readRedirects } from './anchor-redirects.js';
import { slug } from './anchors.js';
import { isFolder, jsonFiles } from './check.js';
import { anchorsOf } from './doc-anchors.js';
import { loadDoc } from './load-doc.js';
import { UsageError, jsonText, readUtf8, readWords } from './shared.js';
import { wikiPages, wikilinks } from './wikilinks.js';
import { shown } from './words.js';
import { addresses, fragment, isRelative, target } from './commands/links.js';
import { relinkFile } from './commands/relink.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);

/** The entries of the map file, or a usage error naming it. */
function readMap(file) {
  let text;
  try {
    text = readUtf8(file).replace(/^﻿/, '');
  } catch (error) {
    throw new UsageError(`--redirects ${shown(file)}: ${readWords(error)}`);
  }
  const map = readRedirects(text);
  if (map.error) throw new UsageError(`--redirects ${shown(file)}: ${map.error} of { doc, from, to }, as anchors --redirects writes`);
  return map.entries;
}

/** The doc an entry names: the one at its path from here, else the one whose path ends with it. */
function docOf(entry, docs) {
  const want = path.normalize(entry.doc);
  const here = path.resolve(want);
  return docs.find((d) => d.abs === here) ?? docs.find((d) => d.abs.endsWith(path.sep + want));
}

/** One doc's places to change: [{ path, from, to, sets, value }], `value` what each set writes. */
function placesIn(d, moves, pages) {
  const out = [];
  for (const a of addresses(blocksOf(d.doc))) {
    const name = fragment(a.href);
    if (name === '' || !(a.href.startsWith('#') || isRelative(a.href))) continue;
    const at = a.href.startsWith('#') ? d.abs : path.resolve(path.dirname(d.abs), target(a.href));
    const to = moves.get(at)?.get(name);
    if (to === undefined) continue;
    const href = `${a.href.slice(0, a.href.indexOf('#') + 1)}${to}`;
    out.push({ path: a.path, from: a.href, to: href, sets: a.sets, value: href });
  }
  // A [[Page#Heading]] resolves as links --check resolves it: [[#Heading]] is this doc, else a doc by title or file name.
  for (const w of wikilinks(blocksOf(d.doc))) {
    const cut = w.target.indexOf('#');
    if (cut < 0) continue;
    const page = w.target.slice(0, cut).trim();
    const heading = w.target.slice(cut + 1).trim();
    const hit = page === '' ? d : pages.find((p) => p.keys.has(page.toLowerCase()));
    const names = hit && moves.get(path.resolve(hit.file));
    if (!names) continue;
    const from = [...names.keys()].find((n) => n.toLowerCase() === heading.toLowerCase() || n === slug(heading));
    if (from === undefined) continue;
    const value = `${w.target.slice(0, cut + 1)}${names.get(from)}`;
    out.push({ path: w.path, from: w.href, to: `[[${value}]]`, sets: [w.set], value });
  }
  return out;
}

/** Run relink --redirects over `files` (folders stand for their .json docs); the exit code. */
export async function relinkRedirects(map, files, opts, io) {
  if (opts.map || opts.prefix) throw new UsageError(`--redirects goes without ${opts.map ? '--map' : '--prefix'}`);
  if (!files.length || files.includes('-')) throw new UsageError('--redirects rewrites the docs that link, so give files or folders, not stdin');
  const entries = readMap(map);
  const docs = [];
  const errors = [];
  const fail = (file, message, text = message) => {
    if (opts.json) errors.push({ file, message });
    else io.stderr(`${file}: ${text}\n`);
  };
  for (const file of files.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f]))) {
    const input = await loadDoc(file, io);
    if (input.failure) fail(input.name, input.failure.message);
    else docs.push({ file, abs: path.resolve(file), name: input.name, doc: input.doc });
  }
  // Each doc's old anchor -> new anchor; an entry whose doc is not given, or whose old anchor is still there, is skipped.
  const moves = new Map();
  const skipped = [];
  const skip = (e, why) => {
    if (opts.json) skipped.push({ doc: e.doc, from: e.from, to: e.to, why });
    else io.stderr(`${shown(map)}: ${shown(e.doc)}#${shown(e.from)} -> #${shown(e.to)}: skipped, ${why}\n`);
  };
  for (const e of entries) {
    const d = docOf(e, docs);
    if (!d) skip(e, 'the doc is not among those given');
    else if (anchorsOf(d.doc).has(e.from)) skip(e, `#${e.from} is still in the doc, so the redirect is stale`);
    else if (!moves.get(d.abs)?.has(e.from)) moves.set(d.abs, (moves.get(d.abs) ?? new Map()).set(e.from, e.to));
  }
  const pages = wikiPages(docs);
  const rows = [];
  for (const d of docs) {
    const places = placesIn(d, moves, pages);
    if (!places.length) continue;
    const why = opts.dryRun ? undefined : relinkFile(d.file, d.doc, places.map((p) => ({ sets: p.sets, to: p.value })), refuse);
    if (why) {
      fail(d.name, why.message, why.shown);
      continue;
    }
    for (const p of places) rows.push({ file: d.name, path: p.path, from: p.from, to: p.to });
    if (!opts.json) io.stdout(places.map((p) => `${d.name}: ${shown(p.path)}: ${shown(p.from)} -> ${shown(p.to)}\n`).join(''));
  }
  if (opts.json) {
    if (skipped.length) rows.push({ skipped });
    if (errors.length) rows.push({ errors });
    io.stdout(jsonText(rows));
  } else if (!rows.length && !errors.length) io.stdout(`no link goes to an old anchor in ${shown(map)}\n`);
  return errors.length ? 2 : 0;
}

/** Why a rewritten doc is not written: it would not validate. */
function refuse(doc) {
  const result = validate(doc);
  if (result.ok) return undefined;
  const e = result.errors[0];
  return `it would not validate after the change: ${e.code} at ${e.path || '(root)'}: ${e.message}`;
}
