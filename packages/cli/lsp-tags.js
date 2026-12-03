// SPDX-License-Identifier: Apache-2.0
// Tags in `portable-doc lsp`: after # in a "text" or "value" string, and in a meta.tags entry, completion offers the tags
// the workspace folder's docs use (meta.tags and #tag nodes, read with tagsOf as portable-doc tags reads them), most
// used first with how many docs use each, a nested tag such as ops/oncall right after its parent. Hover on a #tag
// node's name or a meta.tags entry shows how many docs use that tag, up to MAX_HOVER_DOCS of them as links, and the
// tags tags --similar groups with it. The folder's tags are read once per change (forget()), from at most
// MAX_LISTED_DOCS docs, each at most MAX_DOC_BYTES; an open doc is read from its editor text.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { similarKey, tagsOf } from './commands/tags.js';
import { scan } from './lsp-complete.js';
import { listDocs, MAX_LISTED_DOCS } from './lsp-complete-links.js';
import { tagAt } from './lsp-rename-tag.js';
import { lineStarts, offsetAt, parseText, positionAt } from './lsp-text.js';

const MAX_HOVER_DOCS = 10;
const KEYWORD = 14;
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const counted = (n) => (n === 1 ? '1 doc' : `${n} docs`);
const md = (s) => s.replace(/[\\`*_{}[\]()#+!|<>]/g, '\\$&');
const ends = (text, at, re) => re.test(text.slice(Math.max(0, at - 200), at));
const inside = (folder, file) => {
  const rel = path.relative(folder, file);
  return !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** Whether the string opening at `string` is an entry of the doc's meta.tags, `open` the containers around it. */
const inMetaTags = (text, open, string) =>
  open.length === 3 && text[open[0]] === '{' && text[open[1]] === '{' && text[open[2]] === '[' && ends(text, open[1], /"meta"\s*:\s*$/) && ends(text, open[2], /"tags"\s*:\s*$/) && ends(text, string, /[[,]\s*$/);

/** The tags as completion lists them: most used first, then by name, each nested tag right after its nearest parent. */
function orderedTags(index) {
  const rows = [...index].map(([tag, files]) => ({ tag, count: files.length })).sort((a, b) => b.count - a.count || byName(a.tag, b.tag));
  const parentOf = (tag) => {
    for (let at = tag.lastIndexOf('/'); at > 0; at = tag.lastIndexOf('/', at - 1)) if (index.has(tag.slice(0, at))) return tag.slice(0, at);
    return null;
  };
  const kids = new Map();
  for (const row of rows) {
    const parent = parentOf(row.tag);
    if (!kids.has(parent)) kids.set(parent, []);
    kids.get(parent).push(row);
  }
  const out = [];
  const put = (row) => {
    out.push(row);
    for (const kid of kids.get(row.tag) ?? []) put(kid);
  };
  for (const row of kids.get(null) ?? []) put(row);
  return out;
}

/** A tag helper over the workspace folders `roots()`, `open(uri)` an open doc's text: complete and hover give an answer or null; forget() drops the folder's tags. */
export function tagHelper(roots = () => [], open = () => undefined) {
  let cached = null;
  // The folder holding `file`: the workspace folder it is in, its own folder with no workspace, else none.
  const folderOf = (file) => {
    if (!file) return null;
    const all = roots();
    if (!all.length) return path.dirname(file);
    return all.find((r) => inside(r, file)) ?? null;
  };
  // Each tag in the folder with the docs using it ({ folder, index }): a doc's open text, else its file when small enough.
  const indexFor = (file) => {
    const folder = folderOf(file);
    if (cached && cached.folder === folder && cached.file === (folder ? null : file)) return cached;
    const files = folder ? listDocs(folder).slice(0, MAX_LISTED_DOCS).map((f) => path.resolve(f)) : [];
    if (file && !files.includes(path.resolve(file))) files.push(path.resolve(file));
    const index = new Map();
    for (const f of files) {
      let text = open(pathToFileURL(f).href);
      try {
        if (text === undefined && fs.statSync(f).size <= MAX_DOC_BYTES) text = fs.readFileSync(f, 'utf8');
      } catch {
        text = undefined; // a doc gone or unreadable has no tags
      }
      if (text === undefined || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) continue;
      const doc = parseText(text)?.doc;
      if (typeof doc !== 'object' || doc === null) continue;
      const tags = new Set();
      for (const t of tagsOf(doc)) if (t.tag !== '') tags.add(t.tag);
      for (const tag of tags) {
        if (!index.has(tag)) index.set(tag, []);
        index.get(tag).push(f);
      }
    }
    for (const list of index.values()) list.sort(byName);
    cached = { folder, file: folder ? null : file, index };
    return cached;
  };

  return {
    forget() {
      cached = null;
    },
    complete(text, position, file) {
      const starts = lineStarts(text);
      const offset = offsetAt(text, starts, position);
      const { open: around, string } = scan(text, offset);
      if (string === null || !around.length) return null;
      let from;
      if (inMetaTags(text, around, string)) from = string + 1;
      else if (text[around.at(-1)] === '{' && ends(text, string, /"(?:text|value)"\s*:\s*$/)) {
        const typed = text.slice(string + 1, offset);
        if (!/(?:^|[\s([])#[^\s#"\\]*$/.test(typed)) return null;
        from = string + 1 + typed.lastIndexOf('#') + 1;
      } else return null;
      const range = { start: positionAt(starts, from), end: positionAt(starts, offset) };
      const items = orderedTags(indexFor(file).index).map(({ tag, count }, i) => ({
        label: tag,
        kind: KEYWORD,
        detail: counted(count),
        sortText: String(i).padStart(5, '0'),
        filterText: tag,
        textEdit: { range, newText: JSON.stringify(tag).slice(1, -1) },
      }));
      return { isIncomplete: false, items };
    },
    hover(text, position, file) {
      const t = tagAt(text, position);
      if (!t || t.whole === '') return null;
      const { folder, index } = indexFor(file);
      const using = index.get(t.whole) ?? [];
      const base = folder ?? (file ? path.dirname(file) : '');
      const lines = [`**#${md(t.whole)}**: used in ${counted(using.length)}`, ''];
      for (const f of using.slice(0, MAX_HOVER_DOCS)) lines.push(`- [${md(path.relative(base, f).split(path.sep).join('/'))}](${pathToFileURL(f).href})`);
      if (using.length > MAX_HOVER_DOCS) lines.push(`- and ${counted(using.length - MAX_HOVER_DOCS)} more`);
      const key = similarKey(t.whole);
      const also = [...index].filter(([tag]) => tag !== t.whole && similarKey(tag) === key).sort((a, b) => b[1].length - a[1].length || byName(a[0], b[0]));
      if (also.length) lines.push('', `also used: ${also.map(([tag]) => md(tag)).join(', ')}`);
      return { contents: { kind: 'markdown', value: lines.join('\n') } };
    },
  };
}

