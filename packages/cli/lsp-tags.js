// SPDX-License-Identifier: Apache-2.0
// Tags in `portable-doc lsp`: after # in a "text" or "value" string, and inside meta.tags, completion offers the tags
// the workspace folder's docs use (meta.tags and tag nodes, read as portable-doc tags reads them), most used first, each with how many
// docs use it, a nested tag such as ops/oncall right after its parent. Hover on a tag node's name or a meta.tags entry
// shows how many docs use it, up to MAX_HOVER_DOCS of them as links, and the tags that differ from it only by case,
// a plural s or a hyphen. The folder's tags are read once per change (forget()), from at most MAX_LISTED_DOCS docs,
// each at most MAX_DOC_BYTES; an open doc is read from its text.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { listDocs, MAX_LISTED_DOCS } from './lsp-complete-links.js';
import { scan } from './lsp-complete.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { similarKey, tagsOf } from './commands/tags.js';

const MAX_HOVER_DOCS = 10;
const KEYWORD = 14;
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const docs = (n) => (n === 1 ? '1 doc' : `${n} docs`);
const md = (s) => s.replace(/[\\`*_{}[\]()#+!|<>]/g, '\\$&');
const before = (text, at, re) => re.test(text.slice(Math.max(0, at - 200), at));
/** The tags `doc` uses, each once, as portable-doc tags reads them. */
const docTags = (doc) => (typeof doc === 'object' && doc !== null ? new Set([...tagsOf(doc)].map((t) => t.tag).filter((t) => t !== '')) : []);

/** Whether the string opening at `string` is an entry of the doc's meta.tags. */
const inMetaTags = (text, open, string) =>
  open.length === 3 && text[open[0]] === '{' && text[open[1]] === '{' && text[open[2]] === '[' && before(text, open[1], /"meta"\s*:\s*$/) && before(text, open[2], /"tags"\s*:\s*$/) && before(text, string, /[[,]\s*$/);

/** The tags as completion lists them: most used first, then by name, each nested tag right after its nearest parent. */
function ordered(index) {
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
  const put = (row) => (out.push(row), (kids.get(row.tag) ?? []).forEach(put));
  (kids.get(null) ?? []).forEach(put);
  return out;
}

/** A tag helper: complete(text, position, file) and hover(text, position, file), else null; forget() drops the folder's tags. */
export function tagHelper(roots = () => [], open = () => undefined) {
  let cached = null;
  // Each tag in the folder with the docs using it, sorted: the open text of a doc, else its file when small enough.
  const indexFor = (file) => {
    const folders = roots().length ? roots() : file ? [path.dirname(file)] : [];
    const key = folders.join('\n');
    if (cached?.key === key) return cached.index;
    const files = new Set();
    for (const root of folders) for (const f of listDocs(root)) if (files.size < MAX_LISTED_DOCS) files.add(path.resolve(f));
    if (file && files.size < MAX_LISTED_DOCS) files.add(path.resolve(file));
    const index = new Map();
    for (const f of [...files].sort()) {
      let text = open(pathToFileURL(f).href);
      try {
        if (text === undefined && fs.statSync(f).size <= MAX_DOC_BYTES) text = fs.readFileSync(f, 'utf8');
      } catch {
        // a doc gone or unreadable has no tags
      }
      const doc = text === undefined ? undefined : parseText(text)?.doc;
      for (const tag of doc === undefined ? [] : docTags(doc)) {
        if (!index.has(tag)) index.set(tag, []);
        index.get(tag).push(f);
      }
    }
    cached = { key, index };
    return index;
  };

  return {
    forget() {
      cached = null;
    },
    complete(text, position, file) {
      const starts = lineStarts(text);
      const offset = offsetAt(text, starts, position);
      const { open: opened, string } = scan(text, offset);
      if (string === null || !opened.length) return null;
      const typed = text.slice(string + 1, offset);
      let from;
      if (inMetaTags(text, opened, string)) from = string + 1;
      else if (text[opened.at(-1)] === '{' && before(text, string, /"(?:text|value)"\s*:\s*$/)) {
        const hash = /(?:^|[\s([])#[^\s#"\\]*$/.exec(typed);
        if (!hash) return null;
        from = string + 1 + typed.lastIndexOf('#') + 1;
      } else return null;
      const range = { start: positionAt(starts, from), end: positionAt(starts, offset) };
      return {
        isIncomplete: false,
        items: ordered(indexFor(file)).map(({ tag, count }, i) => ({ label: tag, kind: KEYWORD, detail: docs(count), sortText: String(i).padStart(5, '0'), filterText: tag, textEdit: { range, newText: JSON.stringify(tag).slice(1, -1) } })),
      };
    },
    hover(text, position, file) {
      const starts = lineStarts(text);
      const offset = offsetAt(text, starts, position);
      const { open: opened, string } = scan(text, offset);
      if (string === null || !opened.length) return null;
      const end = valueEnd(text, string);
      let tag;
      try {
        tag = JSON.parse(text.slice(string, end));
        if (!inMetaTags(text, opened, string)) {
          const holder = JSON.parse(text.slice(opened.at(-1), valueEnd(text, opened.at(-1))));
          if (!before(text, string, /"name"\s*:\s*$/) || holder?.type !== 'tag') return null;
        }
      } catch {
        return null;
      }
      if (typeof tag !== 'string' || tag === '') return null;
      const index = indexFor(file);
      const using = index.get(tag) ?? [];
      const here = file ? path.dirname(file) : '';
      const lines = [`**#${md(tag)}**: used in ${docs(using.length)}`, ''];
      for (const f of using.slice(0, MAX_HOVER_DOCS)) lines.push(`- [${md(path.relative(here, f).split(path.sep).join('/'))}](${pathToFileURL(f).href})`);
      if (using.length > MAX_HOVER_DOCS) lines.push(`- and ${docs(using.length - MAX_HOVER_DOCS)} more`);
      const key = similarKey(tag);
      const also = [...index].filter(([t]) => t !== tag && similarKey(t) === key).sort((a, b) => b[1].length - a[1].length || byName(a[0], b[0]));
      if (also.length) lines.push('', `also used: ${also.map(([t]) => md(t)).join(', ')}`);
      return { contents: { kind: 'markdown', value: lines.join('\n') }, range: { start: positionAt(starts, string), end: positionAt(starts, end) } };
    },
  };
}
