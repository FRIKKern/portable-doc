// SPDX-License-Identifier: Apache-2.0
// Link completion for `portable-doc lsp`: in an "href" value (link marks, link nodes, actions, cards, toc items),
// after # every heading anchor and block id of the open doc, its heading text as detail; after ./ or ../ or a bare
// name, the relative paths of the .json docs under the workspace folder (the doc's own folder without one); after
// file.json#, that doc's anchors read from disk. Anchors are the ones the dead-link warnings check (anchor-key.js,
// doc-anchors.js). Work limit: the folder listing reads at most MAX_LISTED docs' names and is kept until the next
// change; another doc is read only when its anchors are asked for, and only when it is at most MAX_DOC_BYTES.

import fs from 'node:fs';
import path from 'node:path';
import { anchorKeys } from './anchor-key.js';
import { eachBlock } from './block-walk.js';
import { outline } from './commands/outline.js';
import { target } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { scan } from './lsp-complete.js';
import { lineStarts, offsetAt, parseText, positionAt } from './lsp-text.js';
import { jsonSafe } from './shared.js';

export const MAX_LISTED = 5000;
const FILE = 17;
const REFERENCE = 18;

const blocksOf = (doc) => (Array.isArray(doc) ? doc : Array.isArray(doc?.blocks) ? doc.blocks : []);
const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** Each heading anchor of `doc` with its text, then each other block id with its type: [[name, detail]]. */
function anchorsWithText(doc) {
  const blocks = blocksOf(doc);
  const texts = outline(blocks).map((h) => h.text);
  const out = anchorKeys(blocks).map((key, i) => [key.slice(1), texts[i] === '' ? 'heading' : texts[i]]);
  const taken = new Set(out.map(([name]) => name));
  eachBlock(blocks, (b) => {
    if (typeof b?.id === 'string' && b.id.trim() !== '' && !taken.has(b.id)) taken.add(b.id), out.push([b.id, typeof b.type === 'string' ? `block id, ${b.type}` : 'block id']);
  });
  return out;
}

// The .json docs under `root`, as check walks them (no dot folders, no node_modules, no portable-doc.json, no
// excluded file), stopping at `limit` names.
function listDocs(root, limit) {
  let config = null;
  try {
    config = readConfig(root);
  } catch {
    config = null;
  }
  const excluded = excluder(config);
  const found = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
    } catch {
      return;
    }
    for (const e of entries) {
      if (found.length >= limit) return;
      const at = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && e.name !== 'node_modules') walk(at);
      } else if (/\.json$/i.test(e.name) && e.name !== CONFIG_FILE && !excluded(at)) found.push(at);
    }
  };
  walk(root);
  return found;
}

// A relative path as an address: / between folders, and the characters an address reads specially escaped.
const asHref = (rel) => rel.split(path.sep).join('/').replace(/[%#?]/g, encodeURIComponent);

/** A completer: `complete(text, position, file, roots)` answers a completion request, `changed()` drops the folder listing. */
export function linkCompleter() {
  let listing = null;
  const docsFor = (file, roots) => {
    const root = roots.find((r) => under(r, file)) ?? path.dirname(file);
    if (listing?.root !== root) listing = { root, files: listDocs(root, MAX_LISTED) };
    return listing.files;
  };
  const complete = (text, position, file, roots = []) => {
    const starts = lineStarts(text);
    const offset = offsetAt(text, starts, position);
    const { open, string } = scan(text, offset);
    if (string === null || !open.length || text[open.at(-1)] !== '{') return null;
    if (!/"href"\s*:\s*$/.test(text.slice(Math.max(0, string - 200), string))) return null;
    const typed = text.slice(string + 1, offset);
    if (/["\\]/.test(typed)) return null;
    const range = { start: positionAt(starts, string + 1), end: positionAt(starts, offset) };
    const items = [];
    const add = (label, kind, detail) => {
      if (label.startsWith(typed)) items.push({ label, kind, detail, sortText: String(items.length).padStart(5, '0'), textEdit: { range, newText: jsonSafe(JSON.stringify(label)).slice(1, -1) } });
    };
    if (typed === '' || typed.startsWith('#')) {
      // While typed, the string may not be closed yet: read the doc as if it were.
      const parsed = parseText(text) ?? parseText(`${text.slice(0, offset)}"${text.slice(offset)}`);
      if (parsed) for (const [name, detail] of anchorsWithText(parsed.doc)) add(`#${name}`, REFERENCE, detail);
    }
    if (!file || /^[a-z][a-z0-9+.-]*:|^\//i.test(typed) || typed.startsWith('#')) return { isIncomplete: false, items };
    const hash = typed.indexOf('#');
    if (hash !== -1) {
      const part = typed.slice(0, hash);
      const at = path.resolve(path.dirname(file), target(part));
      let doc;
      try {
        if (/\.json$/i.test(at) && fs.statSync(at).isFile() && fs.statSync(at).size <= MAX_DOC_BYTES) doc = parseText(fs.readFileSync(at, 'utf8'))?.doc;
      } catch {
        doc = undefined; // a file that cannot be read offers nothing
      }
      if (doc !== undefined) for (const [name, detail] of anchorsWithText(doc)) add(`${part}#${name}`, REFERENCE, detail);
      return { isIncomplete: false, items };
    }
    const dotted = typed.startsWith('.');
    for (const doc of docsFor(file, roots)) {
      if (doc === path.resolve(file)) continue;
      const rel = asHref(path.relative(path.dirname(file), doc));
      add(dotted && !rel.startsWith('..') ? `./${rel}` : rel, FILE, 'doc');
    }
    return { isIncomplete: false, items };
  };
  return { complete, changed: () => (listing = null) };
}
