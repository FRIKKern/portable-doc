// SPDX-License-Identifier: Apache-2.0
// Backlink lenses for `portable-doc lsp`: on the first line of each doc under a workspace folder, "N backlinks",
// and above each heading some other doc links to, "N links here". Links resolve as `portable-doc graph` resolves them
// (linkTarget: relative links, #anchors and [[wikilinks]]). Clicking runs portable-doc.showBacklinks, which returns the
// linking places, each { uri, range, text } (the link's words), for the editor to show as references. The link index
// is built once, on the first lens, from at most MAX_WORKSPACE_DOCS docs each at most MAX_DOC_BYTES, then kept per
// file: an open doc's live text replaces its entry as it is typed, and a file changed on disk is read again alone.
// Find all references on a heading, a block's id or a doc's title lists the same links, each at its own address.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { anchors, slug } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { jsonFiles } from './check.js';
import { CONFIG_FILE, excluder, readConfig } from './config.js';
import { linkTarget } from './commands/graph.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { outline } from './doc-anchors.js';
import { fragment } from './link-list.js';
import { isRenderable } from './shared.js';
import { allLinks, wikiPages } from './wikilinks.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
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

// The keys a link's address or a wikilink's target is held under.
const LINK_KEYS = new Set(['href', 'src', 'poster', 'url', 'target']);

/** Where each link sits in the source: placeOf(link) is the range of its own address or target string, else null. */
function linkPlaces(p, offsets, starts) {
  const own = new Set();
  eachBlock(blocksOf(p.doc), (_, at) => own.add(docPointer(p.doc, at)));
  // block pointer → the strings under it (not under a block nested in it) a link can be held in, in source order.
  const leaves = new Map();
  for (const [pointer, start] of offsets) {
    const cut = pointer.lastIndexOf('/');
    if (!LINK_KEYS.has(pointer.slice(cut + 1)) || p.body[start] !== '"') continue;
    let block = pointer.slice(0, cut);
    while (block !== '' && !own.has(block)) block = block.slice(0, block.lastIndexOf('/'));
    if (block === '') continue;
    const end = valueEnd(p.body, start);
    let value;
    try {
      value = JSON.parse(p.body.slice(start, end));
    } catch {
      continue;
    }
    if (!leaves.has(block)) leaves.set(block, []);
    leaves.get(block).push({ value, start: start + p.shift, end: end + p.shift });
  }
  return (l) => {
    const list = leaves.get(docPointer(p.doc, l.path)) ?? [];
    const at = list.findIndex((x) => x.value === (l.kind === 'wikilink' ? l.target : l.href));
    if (at < 0) return null;
    const [hit] = list.splice(at, 1);
    return { start: positionAt(starts, hit.start), end: positionAt(starts, hit.end) };
  };
}

/** A doc's text parsed for the index: its page (wikiPages), its links each with its own range (else its block's), and its headings with their anchors; null for one that is not a doc. */
function parsed(file, text) {
  const p = text === null || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES ? null : parseText(text);
  if (!p || !isRenderable(p.doc)) return null;
  const starts = lineStarts(text);
  const offsets = pointerOffsets(p.body);
  const rangeOf = (at) => {
    const start = positionAt(starts, (offsets.get(docPointer(p.doc, at)) ?? 0) + p.shift);
    return { start, end: start };
  };
  const placeOf = linkPlaces(p, offsets, starts);
  const heads = outline(blocksOf(p.doc));
  const names = anchors(heads);
  return {
    page: wikiPages([{ file, doc: p.doc }])[0],
    links: allLinks(blocksOf(p.doc)).map((l) => ({ link: l, range: placeOf(l) ?? rangeOf(l.path) })),
    headings: heads.map((h, i) => ({ anchor: names[i], range: rangeOf(h.path) })),
  };
}

// The #name a link asks for in the doc it names: a wikilink's after its #, else the address's fragment.
const wanted = (l) => (l.kind === 'wikilink' ? (l.target.includes('#') ? l.target.slice(l.target.indexOf('#') + 1).trim() : '') : fragment(l.href));
// A heading's anchor matches as links --check matches it: exactly, and for a wikilink case ignored or as its slug.
const reaches = (l, want, anchor) => want === anchor || (l.kind === 'wikilink' && (want.toLowerCase() === anchor.toLowerCase() || slug(want) === anchor));

/**
 * What `position` in a doc's text is on, for Find all references: { anchor, range } for a heading (anywhere in it)
 * or a block's id value, its anchor and that place; { anchor: null, range } for the doc's title value; else null.
 */
function targetAt(p, text, position) {
  const starts = lineStarts(text);
  const offset = offsetAt(text, starts, position);
  const offsets = pointerOffsets(p.body);
  const span = (pointer) => {
    const s = offsets.get(pointer);
    return s === undefined ? null : { start: s + p.shift, end: valueEnd(p.body, s) + p.shift };
  };
  const inside = (s) => s !== null && offset >= s.start && offset <= s.end;
  const range = (s) => ({ start: positionAt(starts, s.start), end: positionAt(starts, s.end) });
  if (!Array.isArray(p.doc) && typeof p.doc.title === 'string') {
    const title = span('/title');
    if (inside(title)) return { anchor: null, range: range(title) };
  }
  const blocks = blocksOf(p.doc);
  const heads = outline(blocks);
  const names = new Map(anchors(heads).map((a, i) => [heads[i].path, a]));
  let hit = null;
  // A block nested in another is visited after it, so the innermost block under the position wins.
  eachBlock(blocks, (b, at) => {
    const pointer = docPointer(p.doc, at);
    const id = typeof b.id === 'string' && b.id.trim() !== '' ? span(`${pointer}/id`) : null;
    if (inside(id)) hit = { anchor: names.get(at) ?? b.id, range: range(id) };
    else if (names.has(at)) {
      const whole = span(pointer);
      if (inside(whole)) hit = { anchor: names.get(at), range: range(whole) };
    }
  });
  return hit;
}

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
    /**
     * textDocument/references on a heading, a block's id or the title of the open doc `text` at `uri`: every link to it,
     * in this doc and in the other docs under the workspace folder, each at its own place; the heading, id or title
     * first when `declaration`. Null when `position` is on none of them, for the in-doc references to answer.
     */
    async references(text, uri, position, declaration = false) {
      const p = Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES ? null : parseText(text);
      const hit = p && isRenderable(p.doc) ? targetAt(p, text, position) : null;
      const file = fileOf(uri);
      const own = hit && parsed(file ?? '-', text);
      if (!own) return null;
      const aims = ({ link }) => (hit.anchor === null ? wanted(link) === '' : reaches(link, wanted(link), hit.anchor));
      const byPath = new Map(file ? [[file, file]] : []);
      const self = ({ link }) =>
        link.kind === 'wikilink'
          ? link.target.trim().startsWith('#') || (file !== null && linkTarget(link, file, byPath, [own.page]) === file)
          : link.href.startsWith('#') || (file !== null && linkTarget(link, file, byPath, []) === file);
      const here = own.links.filter((l) => self(l) && aims(l)).map(({ range }) => ({ uri, range }));
      let there = [];
      if (inWorkspace(file)) {
        await ready();
        there = (linksInto().get(file) ?? []).filter(aims).map(({ from, range }) => ({ uri: pathToFileURL(from).href, range }));
      }
      return [...(declaration ? [{ uri, range: hit.range }] : []), ...here, ...there];
    },
  };
}
