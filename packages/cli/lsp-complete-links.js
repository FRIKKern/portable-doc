// SPDX-License-Identifier: Apache-2.0
// Completion in an href value for `portable-doc lsp`: after '#', every heading anchor (anchor-key.js, as the
// dead-link check reads them) and block id of the open doc; after './', '../' or a bare name, the relative
// paths of the .json docs under the workspace folder, from the open doc's folder; after 'file.json#', that doc's
// anchors read from disk. The folder listing reads at most MAX_LISTED_DOCS names and is kept until the next
// change; another doc is read only when its anchors are asked for and it is at most MAX_DOC_BYTES.

import fs from 'node:fs';
import path from 'node:path';
import { anchorKeys } from './anchor-key.js';
import { eachBlock } from './block-walk.js';
import { outline } from './commands/outline.js';
import { isRelative, target } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';

export const MAX_LISTED_DOCS = 5000;
const FILE = 17;
const REFERENCE = 18;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const posix = (p) => p.split(path.sep).join('/');
const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};

/** Each anchor a #fragment can name in `doc`: { name, detail }, heading anchors with their text, then block ids not already named. */
export function namedAnchors(doc) {
  const blocks = blocksOf(doc);
  const heads = outline(blocks);
  const out = anchorKeys(blocks).map((key, i) => ({ name: key.slice(1), detail: heads[i].text || 'heading' }));
  const seen = new Set(out.map((a) => a.name));
  eachBlock(blocks, (b) => {
    if (typeof b.id === 'string' && b.id.trim() !== '' && !seen.has(b.id)) {
      seen.add(b.id);
      out.push({ name: b.id, detail: `${b.type} id` });
    }
  });
  return out;
}

// The open doc's text parsed; while its href string is still unclosed, parsed with it closed at the cursor.
function parsed(text, offset) {
  const body = text.replace(/^\uFEFF/, '');
  const shift = text.length - body.length;
  for (const t of [body, `${body.slice(0, offset - shift)}"${body.slice(offset - shift)}`]) {
    try {
      return JSON.parse(t);
    } catch {
      // try the next reading
    }
  }
  return null;
}

/** The link side of completion: `roots()` the workspace folders. `changed()` drops what was read, on any change. */
export function linkCompleter(roots) {
  let listed = new Map();
  let read = new Map();

  // Every .json doc under the folder holding `file` (the workspace folder, else the doc's own), at most MAX_LISTED_DOCS.
  const docsFor = (file) => {
    const root = roots().find((r) => under(r, file)) ?? path.dirname(file);
    if (!listed.has(root)) {
      let config = null;
      try {
        config = readConfig(root);
      } catch {
        config = null;
      }
      const skip = excluder(config);
      const found = [];
      const walk = (dir) => {
        let entries;
        try {
          entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of entries) {
          if (found.length >= MAX_LISTED_DOCS) return;
          const at = path.join(dir, e.name);
          if (e.isDirectory()) {
            if (!e.name.startsWith('.') && e.name !== 'node_modules') walk(at);
          } else if (/\.json$/i.test(e.name) && e.name !== CONFIG_FILE && !skip(at)) found.push(at);
        }
      };
      walk(root);
      listed.set(root, found.sort());
    }
    return listed.get(root);
  };

  // The anchors of the doc at `at`, read once per change; none when it is missing, too big or not JSON.
  const anchorsAt = (at) => {
    if (!read.has(at)) {
      let names = [];
      try {
        const stat = fs.statSync(at);
        if (stat.isFile() && stat.size <= MAX_DOC_BYTES) names = namedAnchors(JSON.parse(fs.readFileSync(at, 'utf8').replace(/^\uFEFF/, '')));
      } catch {
        names = [];
      }
      read.set(at, names);
    }
    return read.get(at);
  };

  return {
    changed() {
      listed = new Map();
      read = new Map();
    },
    /** The items for `typed`, the href's words before the cursor in `text` at `offset`, of the doc at `file`; null when an href does not take them. */
    items(typed, text, offset, file) {
      if (typed.startsWith('#')) {
        const doc = parsed(text, offset);
        return doc === null ? [] : namedAnchors(doc).map((a) => ({ label: `#${a.name}`, kind: REFERENCE, detail: a.detail }));
      }
      if (!file || !(typed === '' || isRelative(typed))) return null;
      const hash = typed.indexOf('#');
      if (hash !== -1) {
        const part = typed.slice(0, hash);
        if (!/\.json$/i.test(target(part))) return [];
        return anchorsAt(path.resolve(path.dirname(file), target(part))).map((a) => ({ label: `${part}#${a.name}`, kind: REFERENCE, detail: a.detail }));
      }
      const from = path.dirname(file);
      const dotted = typed.startsWith('./');
      const out = [];
      for (const doc of docsFor(file)) {
        if (doc === path.resolve(file)) continue;
        const rel = posix(path.relative(from, doc));
        const label = dotted && !rel.startsWith('../') ? `./${rel}` : rel;
        if (label.startsWith(typed)) out.push({ label, kind: FILE, detail: 'doc' });
      }
      return out;
    },
  };
}
