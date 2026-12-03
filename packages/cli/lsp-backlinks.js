// SPDX-License-Identifier: Apache-2.0
// Backlink lenses for `portable-doc lsp`: on the first line of each doc under a workspace folder, "N backlinks",
// and above each heading some other doc links to, "N links here". Links resolve as `portable-doc graph` resolves them
// (linkTarget: relative links, #anchors and [[wikilinks]]). Clicking runs portable-doc.showBacklinks, which returns the
// linking places, each { uri, range, text } (the link's words), for the editor to show as references. The link index
// is built once, on the first lens, from at most MAX_WORKSPACE_DOCS docs each at most MAX_DOC_BYTES, then kept per
// file: an open doc's live text replaces its entry as it is typed, and a file changed on disk is read again alone.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { anchors, slug } from './anchors.js';
import { pointerOffsets } from './check-sarif.js';
import { jsonFiles } from './check.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { linkTarget } from './commands/graph.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { outline } from './doc-anchors.js';
import { fragment } from './link-list.js';
import { isRenderable } from './shared.js';
import { allLinks, wikiPages } from './wikilinks.js';
import { docPointer, lineStarts, parseText, positionAt } from './lsp-text.js';
import { BATCH, MAX_WORKSPACE_DOCS } from './lsp-workspace.js';

export const SHOW_BACKLINKS = 'portable-doc.showBacklinks';

const tick = () => new Promise((resolve) => setImmediate(resolve));
const under = (folder, file) => {
  const rel = path.relative(folder, file);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
};
const fileOf = (uri) => {
  try {
    return typeof uri === 'string' && uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return null;
  }
};
const configAt = (root) => {
  try {
    return readConfig(root);
  } catch {
    return null;
  }
};
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

/** "no backlinks", "1 backlink" or "N backlinks"; above a heading, "1 link here" or "N links here". */
export const backlinksTitle = (n) => (n === 0 ? 'no backlinks' : `${n} ${n === 1 ? 'backlink' : 'backlinks'}`);
export const linksHereTitle = (n) => `${n} ${n === 1 ? 'link' : 'links'} here`;

/** A doc's text parsed for the index: its page (wikiPages), its links each with its block's range, and its headings with their anchors; null for one that is not a doc. */
function parsed(file, text) {
  const p = text === null || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES ? null : parseText(text);
  if (!p || !isRenderable(p.doc)) return null;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(p.body);
  const rangeOf = (at) => {
    const start = positionAt(starts, (offsets.get(docPointer(p.doc, at)) ?? 0) + p.shift);
    return { start, end: start };
  };
  const heads = outline(blocksOf(p.doc));
  const names = anchors(heads);
  return {
    page: wikiPages([{ file, doc: p.doc }])[0],
    links: allLinks(blocksOf(p.doc)).map((l) => ({ link: l, range: rangeOf(l.path) })),
    headings: heads.map((h, i) => ({ anchor: names[i], range: rangeOf(h.path) })),
  };
}

// The #name a link asks for in the doc it names: a wikilink's after its #, else the address's fragment.
const wanted = (l) => (l.kind === 'wikilink' ? (l.target.includes('#') ? l.target.slice(l.target.indexOf('#') + 1).trim() : '') : fragment(l.href));
// A heading's anchor matches as links --check matches it: exactly, and for a wikilink case ignored or as its slug.
const reaches = (l, want, anchor) => want === anchor || (l.kind === 'wikilink' && (want.toLowerCase() === anchor.toLowerCase() || slug(want) === anchor));

/** The workspace link index. `textOf(uri)` is an open doc's live text, or undefined; open text wins over the file on disk. */
export function backlinkIndex(textOf) {
  let roots = [];
  // file → parsed(), or null for a file that is not a doc, in the order the folder lists them.
  const index = new Map();
  let building = null;
  // The links into each file, worked out from the index once after each change: file → [{ from, link, range }].
  let incoming = null;

  const rootOf = (file) => roots.find((r) => under(r, file));
  const inWorkspace = (file) => {
    if (!file || !/\.json$/i.test(file) || path.basename(file) === CONFIG_FILE) return false;
    const root = rootOf(file);
    if (!root) return false;
    try {
      return !excluder(configAt(root))(file);
    } catch {
      return true;
    }
  };
  const readText = (file) => {
    try {
      return fs.statSync(file).size <= MAX_DOC_BYTES ? fs.readFileSync(file, 'utf8') : null;
    } catch {
      return null;
    }
  };
  const put = (file, text) => {
    if (!index.has(file) && index.size >= MAX_WORKSPACE_DOCS) return;
    index.set(file, parsed(file, text));
    incoming = null;
  };
  const build = async () => {
    const files = [];
    for (const root of roots) {
      try {
        for (const f of jsonFiles(root, configAt(root))) if (files.length < MAX_WORKSPACE_DOCS) files.push(path.resolve(f));
      } catch {
        // a root that cannot be walked has no docs
      }
    }
    for (let i = 0; i < files.length; i += BATCH) {
      if (i) await tick();
      // An entry made while building (an edit, a change on disk) is newer than this read.
      for (const file of files.slice(i, i + BATCH)) if (!index.has(file)) put(file, textOf(pathToFileURL(file).href) ?? readText(file));
    }
  };
  const ready = () => (building ??= build());
  const linksInto = () => {
    if (incoming) return incoming;
    incoming = new Map();
    const docs = [...index].filter(([, e]) => e);
    const byPath = new Map(docs.map(([file]) => [file, file]));
    const pages = docs.map(([, e]) => e.page);
    for (const [from, e] of docs) {
      for (const { link, range } of e.links) {
        const to = linkTarget(link, from, byPath, pages);
        if (to === undefined || to === from) continue;
        if (!incoming.has(to)) incoming.set(to, []);
        incoming.get(to).push({ from, link, range });
      }
    }
    return incoming;
  };
  const place = ({ from, link, range }) => ({ uri: pathToFileURL(from).href, range, text: link.text });

  return {
    /** The client's workspace folders. */
    start(folders) {
      roots = folders;
    },
    /** An open doc's text, as opened or typed: its entry is replaced, no other file is read. */
    edited(uri, text) {
      const file = fileOf(uri);
      if (building && inWorkspace(file)) put(file, text);
    },
    /** A doc closed in the editor: its entry comes from disk again. */
    closed(uri) {
      const file = fileOf(uri);
      if (building && inWorkspace(file)) put(file, readText(file));
    },
    /** workspace/didChangeWatchedFiles: each changed file read again alone, a deleted one dropped; open docs keep their live text. */
    changed(params) {
      if (!building) return;
      for (const c of params?.changes ?? []) {
        const file = fileOf(c?.uri);
        if (!file) continue;
        if (c.type === 3 || !inWorkspace(file)) {
          index.delete(file);
          incoming = null;
        } else if (textOf(pathToFileURL(file).href) === undefined) put(file, readText(file));
      }
    },
    /** The lenses of the open doc `text` at `uri`: its backlinks on line 0, and the links here above each heading something links to. */
    async lenses(text, uri) {
      const file = fileOf(uri);
      if (!inWorkspace(file)) return [];
      await ready();
      const own = parsed(file, text);
      if (!own) return [];
      const into = linksInto().get(file) ?? [];
      const top = { line: 0, character: 0 };
      const out = [{ range: { start: top, end: top }, command: { title: backlinksTitle(into.length), command: into.length ? SHOW_BACKLINKS : '', ...(into.length ? { arguments: [uri, null] } : {}) } }];
      for (const h of own.headings) {
        const n = into.filter(({ link }) => reaches(link, wanted(link), h.anchor)).length;
        if (n) out.push({ range: h.range, command: { title: linksHereTitle(n), command: SHOW_BACKLINKS, arguments: [uri, h.anchor] } });
      }
      return out;
    },
    /** portable-doc.showBacklinks [uri, anchor]: the places linking to that doc, or to its heading with that anchor, as { uri, range, text }. */
    async locations(args) {
      const [uri, anchor] = Array.isArray(args) ? args : [];
      const file = fileOf(uri);
      if (!inWorkspace(file)) return [];
      await ready();
      const into = linksInto().get(file) ?? [];
      return (typeof anchor === 'string' ? into.filter(({ link }) => reaches(link, wanted(link), anchor)) : into).map(place);
    },
  };
}
