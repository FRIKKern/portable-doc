// SPDX-License-Identifier: Apache-2.0
// `portable-doc graph --clusters`: the islands of a folder, the groups of docs that link only among
// themselves (links taken both ways), largest first, the one holding the root doc marked main, and for
// each other island the doc in the main one whose title shares the most words with one of its docs.

import { label } from './graph-map.js';
import { jsonText } from './shared.js';
import { shown } from './words.js';

// Words too common in titles to make two pages related.
const COMMON = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'about', 'how', 'what', 'why', 'your', 'our']);

/** A title's words: lower case, letters and digits, three or more characters, the common ones left out. */
export const titleWords = (title) => new Set((title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 2 && !COMMON.has(w)));

/** The connected groups of `files` over the edges `list`, links undirected: [[file]] in doc order, largest group first. */
export function components(files, list) {
  const parent = new Map(files.map((f) => [f, f]));
  const top = (f) => {
    while (parent.get(f) !== f) {
      parent.set(f, parent.get(parent.get(f)));
      f = parent.get(f);
    }
    return f;
  };
  for (const e of list) if (parent.has(e.from) && parent.has(e.to)) parent.set(top(e.from), top(e.to));
  const groups = new Map();
  for (const f of files) {
    const key = top(f);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

/** The clusters of `docs` ([{ file, doc }]): [{ main, files, bridge: { from, to, words } | null }], main the one holding `root` (else the largest). */
export function clusters(docs, list, root) {
  const groups = components(docs.map((d) => d.file), list);
  const at = Math.max(0, groups.findIndex((g) => g.includes(root)));
  const words = new Map(docs.map((d) => [d.file, titleWords(label(d))]));
  const main = groups[at];
  return groups.map((files, i) => {
    if (i === at) return { main: true, files, bridge: null };
    let best = { from: root ?? main[0], to: files[0], words: [] };
    for (const to of files) {
      for (const from of main) {
        const shared = [...words.get(to)].filter((w) => words.get(from).has(w));
        if (shared.length > best.words.length) best = { from, to, words: shared };
      }
    }
    return { main: false, files, bridge: best };
  });
}

/** graph --clusters: prints the clusters (or { root, clusters } with --json); exit 1 with --check when there is more than one. */
export function clusterList(docs, list, root, opts, io, failed) {
  const found = clusters(docs, list, root);
  if (opts.json) io.stdout(jsonText({ root: root ?? null, clusters: found }));
  else {
    const lines = found.flatMap((c, i) => [
      `cluster ${i + 1}${c.main ? ' (main)' : ''}  ${c.files.length} doc${c.files.length === 1 ? '' : 's'}`,
      ...c.files.map((f) => `  ${shown(f)}`),
      ...(c.bridge === null ? [] : [`  bridge: link ${shown(c.bridge.from)} to ${shown(c.bridge.to)}${c.bridge.words.length ? ` (shared: ${c.bridge.words.join(', ')})` : ''}`]),
    ]);
    io.stdout(`${[...lines, `${found.length} cluster${found.length === 1 ? '' : 's'}`].join('\n')}\n`);
  }
  return failed ? 2 : opts.check && found.length > 1 ? 1 : 0;
}
