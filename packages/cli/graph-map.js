// SPDX-License-Identifier: Apache-2.0
// `portable-doc graph --mermaid` and `--doc`: the links between docs as a Mermaid flowchart, and a map
// doc holding that diagram, a table of each doc's counts and the orphans.

import path from 'node:path';
import { withIds } from './import-ids.js';

/** Over this many docs, --mermaid puts each folder's docs in a subgraph of their own. */
export const GROUP_OVER = 200;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A doc's name on the map: its title, else its file name. */
export const label = ({ file, doc }) => (isMap(doc) && typeof doc.title === 'string' && doc.title.trim() !== '' ? doc.title.trim() : path.basename(file));

// A Mermaid label in "…": entities for the characters that end it or start one, no line breaks.
const quoted = (s) =>
  `"${s
    .replace(/\s+/g, ' ')
    .replace(/#/g, '#35;')
    .replace(/"/g, '#quot;')
    .replace(/</g, '#lt;')
    .replace(/>/g, '#gt;')
    .replace(/`/g, '#96;')}"`;

// Mermaid ids from file names: letters, digits and _ only, a prefix so no id is a keyword (end, graph), unique.
function ids(files, prefix, nameOf) {
  const taken = new Set();
  return files.map((f) => {
    const base = `${prefix}${nameOf(f).replace(/[^A-Za-z0-9]+/g, '_')}`;
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
    taken.add(id);
    return id;
  });
}

/** The docs no other doc links to, in doc order. */
export const orphansOf = (files, list) => {
  const linked = new Set(list.map((e) => e.to));
  return files.filter((f) => !linked.has(f));
};

/** Each linked pair once, in edge order, with how many links make it: [{ from, to, count }]. */
function pairs(list) {
  const seen = new Map();
  for (const e of list) {
    const key = JSON.stringify([e.from, e.to]);
    if (seen.has(key)) seen.get(key).count++;
    else seen.set(key, { from: e.from, to: e.to, count: 1 });
  }
  return [...seen.values()];
}

/** The Mermaid flowchart of `docs` ([{ file, doc }]) and their edges, one line per node, edge and style. */
export function mermaid(docs, list) {
  const files = docs.map((d) => d.file);
  const idOf = new Map(ids(files, 'd_', (f) => path.basename(f, '.json')).map((id, i) => [files[i], id]));
  const node = (d, indent) => `${indent}${idOf.get(d.file)}[${quoted(label(d))}]`;
  const lines = ['flowchart LR'];
  if (docs.length > GROUP_OVER) {
    const folders = [...new Set(files.map((f) => path.dirname(f)))];
    const folderIds = ids(folders, 'f_', (f) => f);
    folders.forEach((folder, i) => {
      lines.push(`  subgraph ${folderIds[i]}[${quoted(folder.split(path.sep).join('/'))}]`);
      for (const d of docs) if (path.dirname(d.file) === folder) lines.push(node(d, '    '));
      lines.push('  end');
    });
  } else for (const d of docs) lines.push(node(d, '  '));
  for (const p of pairs(list)) lines.push(`  ${idOf.get(p.from)} -->${p.count > 1 ? `|${p.count}|` : ''} ${idOf.get(p.to)}`);
  const orphans = orphansOf(files, list);
  if (orphans.length) {
    lines.push('  classDef orphan stroke-dasharray: 5 5');
    lines.push(`  class ${orphans.map((f) => idOf.get(f)).join(',')} orphan`);
  }
  return `${lines.join('\n')}\n`;
}

const text = (value) => [{ type: 'text', value }];
const linked = (value, href) => [{ type: 'text', value, marks: [{ type: 'link', href }] }];

/** The map doc of `docs` for a file written in `folder`: heading, diagram, link table and orphan list, ids on every block. */
export function mapDoc(docs, list, folder) {
  const files = docs.map((d) => d.file);
  const href = (file) => {
    const rel = path.relative(folder, path.resolve(file)).split(path.sep).join('/');
    return rel.startsWith('../') ? rel : `./${rel}`;
  };
  const nameOf = new Map(docs.map((d) => [d.file, label(d)]));
  const rows = files.map((f) => [linked(nameOf.get(f), href(f)), text(String(list.filter((e) => e.from === f).length)), text(String(list.filter((e) => e.to === f).length))]);
  const orphans = orphansOf(files, list);
  const blocks = [
    { type: 'heading', level: 1, text: 'Doc map' },
    { type: 'diagram', source: mermaid(docs, list), caption: `${files.length} ${files.length === 1 ? 'doc' : 'docs'}, ${list.length} ${list.length === 1 ? 'link' : 'links'}` },
    { type: 'table', head: [text('Doc'), text('Out'), text('In')], rows },
    { type: 'heading', level: 2, text: 'Orphans' },
    orphans.length ? { type: 'list', ordered: false, items: orphans.map((f) => linked(nameOf.get(f), href(f))) } : { type: 'paragraph', content: text('No orphans: every doc has a link to it.') },
  ];
  return withIds({ title: 'Doc map', blocks }).doc;
}
