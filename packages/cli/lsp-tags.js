// SPDX-License-Identifier: Apache-2.0
// Tags for `portable-doc lsp`. Completion after # in a text value and inside meta.tags offers the tags used across the
// workspace folder (meta.tags and tag nodes, read by tag-walk.js), each with how many docs use it, most used first and a
// nested tag (ops/oncall) right after its parent. Hover on a tag node's name or a meta.tags entry shows how many docs use
// it, up to MAX_HOVER_DOCS of them as links, and the other tags similarKey groups with it. The folder is read once per
// change on disk, at most MAX_LISTED_DOCS docs (lsp-complete-links.js), each at most MAX_DOC_BYTES; open docs count as typed.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { MAX_LISTED_DOCS, listDocs } from './lsp-complete-links.js';
import { keysOf, scan } from './lsp-complete.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { docTags, similarKey } from './tag-walk.js';

export const MAX_HOVER_DOCS = 10;
const VALUE = 12;

const tagsOf = (text) => (text.length > MAX_DOC_BYTES ? [] : docTags(parseText(text)?.doc));
const tagsOnDisk = (file) => {
  try {
    return fs.statSync(file).size > MAX_DOC_BYTES ? [] : tagsOf(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
};
const fileOf = (uri) => {
  try {
    return uri.startsWith('file:') ? path.resolve(fileURLToPath(uri)) : null;
  } catch {
    return null;
  }
};
const escape = (s) => s.replace(/[\\`*_[\]<>#|]/g, '\\$&');
const docs = (n) => `${n} doc${n === 1 ? '' : 's'}`;

/** The tags of `users` (tag to the files using it), most used first, each followed by those nested under it; ties by name. */
export function ordered(users) {
  const count = (t) => users.get(t).length;
  const byUse = (a, b) => count(b) - count(a) || (a < b ? -1 : a > b ? 1 : 0);
  const under = new Map();
  const tops = [];
  for (const t of users.keys()) {
    let parent = null;
    for (let p = t; p.includes('/') && parent === null; ) if (users.has((p = p.slice(0, p.lastIndexOf('/'))))) parent = p;
    if (parent === null) tops.push(t);
    else if (under.has(parent)) under.get(parent).push(t);
    else under.set(parent, [t]);
  }
  const out = [];
  const stack = tops.sort(byUse).reverse();
  while (stack.length) {
    const t = stack.pop();
    out.push(t);
    for (const child of (under.get(t) ?? []).sort(byUse).reverse()) stack.push(child);
  }
  return out;
}

// Where `offset` is, for tags: { at: 'meta' } in meta.tags (`string` its opening quote or null), { at: 'value' } in a
// text value, { at: 'node' } in a tag node's name; else null.
function place(text, offset) {
  const { open, string } = scan(text, offset);
  const last = open.at(-1);
  const before = (at) => text.slice(Math.max(0, at - 200), at);
  if (open.length === 3 && text[open[0]] === '{' && text[open[1]] === '{' && text[last] === '[' && /"tags"\s*:\s*$/.test(before(last)) && /"meta"\s*:\s*$/.test(before(open[1]))) return { at: 'meta', string };
  if (string === null || text[last] !== '{') return null;
  if (/"value"\s*:\s*$/.test(before(string)) && keysOf(text, last, -1).type === 'text') return { at: 'value', string };
  if (/"name"\s*:\s*$/.test(before(string)) && keysOf(text, last, -1).type === 'tag') return { at: 'node', string };
  return null;
}

/** Tags across the workspace: complete(text, position, file) and hover(text, position, file), else null; forget() drops what was read from disk. */
export function tagIndex(roots = () => [], open = () => []) {
  let disk = null;
  let typed = new Map();
  // Each tag and the files using it: the folder's docs as on disk, open ones as typed.
  const users = (file) => {
    if (!disk) {
      disk = new Map();
      const folders = roots().length ? roots() : file ? [path.dirname(file)] : [];
      for (const root of folders) for (const f of listDocs(root)) if (disk.size < MAX_LISTED_DOCS && !disk.has(path.resolve(f))) disk.set(path.resolve(f), tagsOnDisk(f));
    }
    const byFile = new Map(disk);
    const kept = new Map();
    for (const [uri, text] of open()) {
      const f = fileOf(uri);
      if (!f || !/\.json$/i.test(f)) continue;
      const hit = typed.get(uri)?.text === text ? typed.get(uri) : { text, tags: tagsOf(text) };
      kept.set(uri, hit);
      byFile.set(f, hit.tags);
    }
    typed = kept;
    const out = new Map();
    for (const [f, tags] of byFile) {
      for (const t of tags) {
        if (out.has(t)) out.get(t).push(f);
        else out.set(t, [f]);
      }
    }
    return out;
  };

  return {
    forget() {
      disk = null;
    },
    complete(text, position, file) {
      const starts = lineStarts(text);
      const offset = offsetAt(text, starts, position);
      const where = place(text, offset);
      if (!where || where.at === 'node') return null;
      let from = offset;
      let quoted = false;
      if (where.at === 'value') {
        const hash = /(?:^|[\s([])#([\p{L}\p{N}_/-]*)$/u.exec(text.slice(where.string + 1, offset));
        if (!hash) return null;
        from = offset - hash[1].length;
      } else if (where.string !== null) from = where.string + 1;
      else if (/[[,]\s*$/.test(text.slice(Math.max(0, offset - 200), offset))) quoted = true;
      else return null;
      const prefix = text.slice(from, offset).toLowerCase();
      const counted = users(file);
      const range = { start: positionAt(starts, from), end: positionAt(starts, offset) };
      const items = ordered(counted)
        .filter((t) => t.toLowerCase().startsWith(prefix))
        .map((t, i) => ({ label: t, kind: VALUE, detail: docs(counted.get(t).length), sortText: String(i).padStart(5, '0'), filterText: t, textEdit: { range, newText: quoted ? JSON.stringify(t) : t } }));
      return { isIncomplete: false, items };
    },
    hover(text, position, file) {
      const starts = lineStarts(text);
      const offset = offsetAt(text, starts, position);
      const where = place(text, offset);
      if (!where || where.at === 'value' || where.string === null) return null;
      const end = valueEnd(text, where.string);
      let tag;
      try {
        tag = JSON.parse(text.slice(where.string, end)).trim();
      } catch {
        return null;
      }
      if (!tag) return null;
      const counted = users(file);
      const using = [...(counted.get(tag) ?? [])].sort();
      const here = file ? path.dirname(path.resolve(file)) : null;
      const label = (f) => (here ? path.relative(here, f).split(path.sep).join('/') : path.basename(f));
      const list = using.slice(0, MAX_HOVER_DOCS).map((f) => `- [${escape(label(f))}](<${pathToFileURL(f).href}>)`);
      if (using.length > MAX_HOVER_DOCS) list.push(`- and ${using.length - MAX_HOVER_DOCS} more`);
      const key = similarKey(tag);
      const similar = ordered(counted).filter((t) => t !== tag && similarKey(t) === key);
      const parts = [`**#${escape(tag)}** is used in ${docs(using.length)}${using.length ? ':' : '.'}`];
      if (list.length) parts.push(list.join('\n'));
      if (similar.length) parts.push(`also used: ${similar.map(escape).join(', ')}`);
      return { contents: { kind: 'markdown', value: parts.join('\n\n') }, range: { start: positionAt(starts, where.string), end: positionAt(starts, end) } };
    },
  };
}
