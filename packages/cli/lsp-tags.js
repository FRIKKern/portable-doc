// SPDX-License-Identifier: Apache-2.0
// Tags across the folder for `portable-doc lsp`: completion after # in a text value and inside meta.tags offers the tags
// the workspace folder uses (meta.tags and #tag nodes, read with tagsOf as portable-doc tags reads them), each with the
// number of docs using it, most used first and a nested tag (ops/oncall) right after its parent; hover on a #tag node's
// name or a meta.tags entry names how many docs use it, links up to MAX_HOVER_DOCS of them, and the tags
// portable-doc tags --similar groups with it. The folder is read once per change (forget()), at most MAX_TAG_DOCS
// docs, each at most MAX_DOC_BYTES; an open doc's text is read in place of its file.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { jsonFiles } from './check.js';
import { readConfig } from './config.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { similarKey, tagsOf } from './tags-core.js';
import { scan } from './lsp-complete.js';
import { MAX_TAG_DOCS, tagAt } from './lsp-rename-tag.js';
import { lineStarts, offsetAt, parseText, positionAt } from './lsp-text.js';
import { markdownText, markdownUrl } from './markdown-text.js';

export const MAX_HOVER_DOCS = 10;
const KEYWORD = 14;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const fileOf = (uri) => {
  try {
    return typeof uri === 'string' && uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return null;
  }
};
const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};
const plural = (n) => `${n} doc${n === 1 ? '' : 's'}`;

/** The tags in `docs` ([{ uri, name, doc }]): Map tag -> [{ uri, name }], each doc once. */
function indexOf(docs) {
  const tags = new Map();
  for (const d of docs) {
    for (const { tag } of tagsOf(d.doc)) {
      const list = tags.get(tag) ?? [];
      tags.set(tag, list);
      if (list.at(-1) !== d) list.push(d);
    }
  }
  return tags;
}

/** The tags most used first, by name on a tie, each nested tag right after its nearest used parent. */
export function ordered(tags) {
  const rows = [...tags].map(([tag, docs]) => ({ tag, count: docs.length })).sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
  const parentOf = (tag) => {
    for (let p = tag; p.includes('/'); ) {
      p = p.slice(0, p.lastIndexOf('/'));
      if (tags.has(p)) return p;
    }
    return null;
  };
  const children = new Map();
  const tops = [];
  for (const row of rows) {
    const parent = parentOf(row.tag);
    if (parent === null) tops.push(row);
    else children.set(parent, [...(children.get(parent) ?? []), row]);
  }
  const out = [];
  // Depth first without recursion: a row's children go on the stack in reverse, so the most used comes out first.
  const stack = [...tops].reverse();
  while (stack.length) {
    const row = stack.pop();
    out.push(row);
    for (const child of [...(children.get(row.tag) ?? [])].reverse()) stack.push(child);
  }
  return out;
}

/** A tag index over the workspace folders: complete(text, position, uri) and hover(text, position, uri); forget() drops what was read. */
export function tagIndex(roots = () => [], openText = () => undefined) {
  const read = new Map();
  const docsUnder = (root) => {
    let files = [];
    try {
      files = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f)).slice(0, MAX_TAG_DOCS);
    } catch {
      files = [];
    }
    const docs = [];
    for (const f of files) {
      const uri = pathToFileURL(f).href;
      let text = openText(uri);
      try {
        if (text === undefined && fs.statSync(f).size <= MAX_DOC_BYTES) text = fs.readFileSync(f, 'utf8');
      } catch {
        text = undefined;
      }
      if (text === undefined || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) continue;
      const doc = parseText(text)?.doc;
      if (isMap(doc) || Array.isArray(doc)) docs.push({ uri, name: isMap(doc) && typeof doc.title === 'string' && doc.title.trim() !== '' ? doc.title : path.relative(root, f).split(path.sep).join('/'), doc });
    }
    return indexOf(docs);
  };
  // The tags of the folder holding the doc at `uri`; a doc outside every folder counts alone.
  const tagsFor = (text, uri) => {
    const file = fileOf(uri);
    const root = file === null ? undefined : roots().find((r) => under(r, file));
    if (root === undefined) {
      const doc = parseText(text)?.doc;
      return indexOf(isMap(doc) || Array.isArray(doc) ? [{ uri, name: file ? path.basename(file) : uri, doc }] : []);
    }
    if (!read.has(root)) read.set(root, docsUnder(root));
    return read.get(root);
  };

  return {
    forget() {
      read.clear();
    },
    /** The folder's tags after # in a "value" string, or in a meta.tags list; else null. */
    complete(text, position, uri) {
      const starts = lineStarts(text);
      const offset = offsetAt(text, starts, position);
      const { open, string } = scan(text, offset);
      if (!open.length) return null;
      const before = (at) => text.slice(Math.max(0, at - 200), at);
      let from;
      let quoted = false;
      const inMetaTags = text[open.at(-1)] === '[' && /"tags"\s*:\s*$/.test(before(open.at(-1))) && open.length >= 2 && /"meta"\s*:\s*$/.test(before(open.at(-2)));
      if (inMetaTags) {
        if (string === null && !/[[,]\s*$/.test(text.slice(open.at(-1), offset))) return null;
        from = string === null ? offset : string + 1;
        quoted = string === null;
      } else {
        if (string === null || text[open.at(-1)] !== '{' || !/"value"\s*:\s*$/.test(before(string))) return null;
        const hash = /(?:^|[^\w#])#([^\s#"\\]*)$/.exec(text.slice(string + 1, offset));
        if (!hash) return null;
        from = offset - hash[1].length;
      }
      const typed = text.slice(from, offset).toLowerCase();
      const tags = tagsFor(text, uri);
      const range = { start: positionAt(starts, from), end: positionAt(starts, offset) };
      const items = ordered(tags)
        .filter((row) => row.tag.toLowerCase().startsWith(typed))
        .map((row, i) => ({ label: row.tag, kind: KEYWORD, detail: plural(row.count), sortText: String(i).padStart(4, '0'), filterText: row.tag, textEdit: { range, newText: quoted ? JSON.stringify(row.tag) : row.tag } }));
      return { isIncomplete: false, items };
    },
    /** On a #tag node's name or a meta.tags entry: the docs using the tag and its similar tags; else null. */
    hover(text, position, uri) {
      const t = tagAt(text, position);
      if (!t) return null;
      const tags = tagsFor(text, uri);
      const docs = tags.get(t.tag) ?? [];
      const link = (d) => `- [${markdownText(d.name)}](${markdownUrl(d.uri)})`;
      const lines = [`**#${markdownText(t.tag)}**: used in ${plural(docs.length)}`, '', ...docs.slice(0, MAX_HOVER_DOCS).map(link)];
      if (docs.length > MAX_HOVER_DOCS) lines.push(`- and ${plural(docs.length - MAX_HOVER_DOCS)} more`);
      const key = similarKey(t.tag);
      const also = [...tags.keys()].filter((tag) => tag !== t.tag && similarKey(tag) === key).sort();
      if (also.length) lines.push('', `also used: ${also.map(markdownText).join(', ')}`);
      return { contents: { kind: 'markdown', value: lines.join('\n') }, range: { start: positionAt(t.starts, t.start), end: positionAt(t.starts, t.end) } };
    },
  };
}
