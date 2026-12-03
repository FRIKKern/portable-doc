// SPDX-License-Identifier: Apache-2.0
// Heading words that move an anchor, for `portable-doc lsp`. A heading with no id takes its anchor from its words,
// so changing "Install" to "Installing" breaks every #install link. When an edit to an open doc does that, the
// heading gets an Information diagnostic naming how many links still point to the old anchor, and two quick fixes:
// Update links, a WorkspaceEdit that rewrites each #old link in the doc and each ./doc.json#old link in other docs
// under the workspace folder (relink's rewrite, commands/relink.js), and Keep the old anchor as this heading's id.
// The old anchor is remembered only until the doc is saved or closed. At most MAX_RENAME_DOCS docs under the
// workspace are read for links, each at most MAX_DOC_BYTES.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { anchors } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { isFolder, jsonFiles } from './check.js';
import { pointerOffsets } from './check-sarif.js';
import { readConfig } from './config.js';
import { anchorsOf, outline } from './doc-anchors.js';
import { addresses } from './link-list.js';
import { fragment, isRelative, target } from './commands/links.js';
import { moved } from './commands/relink.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { MAX_RENAME_DOCS, textEdits } from './lsp-rename-file.js';
import { isRenderable, jsonSafe } from './shared.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';

const INFORMATION = 3;
const CODE = 'heading-anchor';
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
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

/** A doc's headings with their anchors, or null for text that is not a doc. */
function headingsOf(text) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return null;
  const heads = outline(blocksOf(parsed.doc));
  const names = anchors(heads);
  return { parsed, heads: heads.map((h, i) => ({ ...h, anchor: names[i] })) };
}

/** Each address in `doc` (of `file`) that names anchor `old` of `self`, with the href it takes for anchor `now`. */
function linksTo(doc, file, self, old, now) {
  const out = [];
  for (const a of addresses(blocksOf(doc))) {
    const at = a.href.indexOf('#');
    if (at === -1 || fragment(a.href) !== old) continue;
    const base = a.href.slice(0, at);
    const here = base === '' ? file === self : isRelative(a.href) && file !== null && path.resolve(path.dirname(file), target(a.href)) === self;
    const to = here ? moved(a.href, a.href, `${base}#${now}`) : null;
    if (to !== null) out.push({ ...a, to });
  }
  return out;
}

/** The other docs under the workspace folder of `self`, as { uri, file, text, doc }: at most MAX_RENAME_DOCS read. */
function otherDocs(self, rootsOf(), openText) {
  const root = roots.find((r) => under(r, self));
  if (!root || !isFolder(root)) return [];
  let list;
  try {
    list = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f)).slice(0, MAX_RENAME_DOCS);
  } catch {
    return [];
  }
  const out = [];
  for (const file of list) {
    if (file === self) continue;
    const uri = pathToFileURL(file).href;
    let text = openText(uri);
    try {
      if (text === undefined && fs.statSync(file).size <= MAX_DOC_BYTES) text = fs.readFileSync(file, 'utf8');
    } catch {
      text = undefined;
    }
    if (text === undefined || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) continue;
    const parsed = parseText(text);
    if (parsed && isRenderable(parsed.doc)) out.push({ uri, file, text, doc: parsed.doc });
  }
  return out;
}

/**
 * The heading renames of open docs: `seen(uri, text)` on open, `changed(uri, text)` on each change; `saved(uri)` and
 * `closed(uri)` let the old anchors go; `rootsOf()` gives the workspace folders, `openText(uri)` an open doc's text; `diagnostics(uri, text)` and `actions(uri, text, params)` answer for the doc's moved anchors.
 */
export function headingRenames(rootsOf, openText = () => undefined) {
  const last = new Map(); // uri -> the headings as last seen
  const moves = new Map(); // uri -> [{ old, now, path, others: links in other docs when first seen }]
  const seen = (uri, text) => {
    const now = headingsOf(text);
    if (now) last.set(uri, now.heads);
  };
  const changed = (uri, text) => {
    const now = headingsOf(text);
    // Bad JSON mid-edit keeps the headings last seen, so the word change is still caught when it parses.
    if (!now) return;
    const before = last.get(uri) ?? now.heads;
    last.set(uri, now.heads);
    let list = moves.get(uri) ?? [];
    const sameCount = before.length === now.heads.length;
    if (sameCount) {
      for (const [i, h] of now.heads.entries()) {
        const was = before[i];
        if (was.id !== null || h.id !== null || was.anchor === h.anchor) continue;
        const move = list.find((m) => m.now === was.anchor);
        if (move) Object.assign(move, { now: h.anchor, path: h.path });
        else list.push({ old: was.anchor, now: h.anchor, path: h.path, others: null });
      }
    }
    // A move holds while its heading still has no id and the old anchor names nothing else in the doc.
    const names = anchorsOf(now.parsed.doc);
    list = list.filter((m) => {
      const h = now.heads.find((x) => x.anchor === m.now && x.id === null);
      if (!h || m.old === m.now || names.has(m.old)) return false;
      m.path = h.path;
      return true;
    });
    if (list.length) moves.set(uri, list);
    else moves.delete(uri);
  };
  const forget = (uri) => {
    moves.delete(uri);
    last.delete(uri);
  };
  // Saved: the old anchors are let go, and the headings as saved are the ones the next change is held against.
  const saved = (uri) => {
    moves.delete(uri);
    const text = openText(uri);
    if (text !== undefined) seen(uri, text);
  };
  // The links to each move's old anchor: this doc's, read now, and other docs', read once when the move begins.
  const found = (uri, text) => {
    const list = moves.get(uri);
    const parsed = list && parseText(text);
    if (!parsed) return [];
    const self = fileOf(uri);
    return list.map((m) => {
      if (m.others === null) m.others = self ? otherDocs(self, rootsOf(), openText).reduce((n, d) => n + linksTo(d.doc, d.file, self, m.old, m.now).length, 0) : 0;
      return { move: m, parsed, count: linksTo(parsed.doc, self, self, m.old, m.now).length + m.others };
    });
  };
  const rangeOf = (text, parsed, m) => {
    const start = pointerOffsets(parsed.body).get(docPointer(parsed.doc, m.path));
    if (start === undefined) return null;
    const starts = lineStarts(text);
    return { start: positionAt(starts, start + parsed.shift), end: positionAt(starts, valueEnd(parsed.body, start) + parsed.shift) };
  };
  const diagnostics = (uri, text) =>
    found(uri, text).flatMap(({ move, parsed, count }) => {
      const range = count ? rangeOf(text, parsed, move) : null;
      return range ? [{ range, severity: INFORMATION, source: 'portable-doc', code: CODE, message: `${count} ${count === 1 ? 'link still points' : 'links still point'} to #${move.old}` }] : [];
    });
  const actions = (uri, text, params) => {
    if (params.context?.only && !params.context.only.includes('quickfix')) return [];
    const starts = lineStarts(text);
    const at = offsetAt(text, starts, params.range?.start);
    const self = fileOf(uri);
    const out = [];
    for (const { move, parsed, count } of found(uri, text)) {
      const range = count ? rangeOf(text, parsed, move) : null;
      if (!range || offsetAt(text, starts, range.start) > at || offsetAt(text, starts, range.end) < at) continue;
      const diagnostic = (params.context?.diagnostics ?? []).filter((d) => d.code === CODE);
      // Update links: relink's rewrite on a copy of each doc, then one edit per string it moved.
      const changes = {};
      const docs = [{ uri, file: self, text, doc: parsed.doc }, ...(self ? otherDocs(self, rootsOf(), openText) : [])];
      for (const d of docs) {
        const copy = structuredClone(d.doc);
        const places = linksTo(copy, d.file, self, move.old, move.now);
        for (const a of places) for (const set of a.sets) set(a.to);
        const edits = places.length ? textEdits(d.text, copy) : [];
        if (edits.length) changes[d.uri] = edits;
      }
      out.push({ title: `Update links to #${move.now}`, kind: 'quickfix', diagnostics: diagnostic, edit: { changes } });
      // Keep the old anchor: the heading takes it as its id, so every link still lands.
      let block;
      eachBlock(blocksOf(parsed.doc), (b, p) => {
        if (!block && p === move.path) block = b;
      });
      const typeAt = pointerOffsets(parsed.body).get(`${docPointer(parsed.doc, move.path)}/type`);
      if (block && !Object.hasOwn(block, 'id') && typeAt !== undefined) {
        const end = positionAt(starts, valueEnd(parsed.body, typeAt) + parsed.shift);
        out.push({ title: "Keep the old anchor as this heading's id", kind: 'quickfix', diagnostics: diagnostic, edit: { changes: { [uri]: [{ range: { start: end, end }, newText: `, "id": ${jsonSafe(JSON.stringify(move.old))}` }] } } });
      }
    }
    return out;
  };
  return { seen, changed, saved, closed: forget, diagnostics, actions };
}
