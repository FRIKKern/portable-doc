// SPDX-License-Identifier: Apache-2.0
// Reworded headings for `portable-doc lsp`. A heading with no id takes its anchor from its words, so changing
// "Install" to "Installing" breaks every #install link. The anchors of a doc's headings with no id are kept from
// when it was opened or last saved; while the doc is edited, a heading at the same place whose anchor changed, and
// whose old anchor names nothing in the doc now, gets an Information diagnostic counting the links that still point
// to it: #old in the doc and ./doc.json#old in every other doc under the workspace folder (at most MAX_LINK_DOCS
// docs read, each at most MAX_DOC_BYTES), and [[Doc#heading]] wikilinks and toc items to it too. Two quick fixes:
// Update links rewrites each one with heading-relink.js, as anchors --rename does, and Keep the old anchor sets it as the heading's id.

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { anchors } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { jsonFiles } from './check.js';
import { pointerOffsets } from './check-sarif.js';
import { readInside } from './inside-folder.js';
import { readConfig } from './config.js';
import { anchorsOf, outline } from './doc-anchors.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { isRenderable, jsonSafe } from './shared.js';
import { headingLinkEdits, pageKeys } from './heading-relink.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, rangeAt, valueEnd } from './lsp-text.js';

export const MAX_LINK_DOCS = 5000;
const INFORMATION = 3;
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

/** A doc's text parsed, with its headings and their anchors; null for bad JSON or a file that is not a doc. */
function read(text) {
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc)) return null;
  const heads = outline(blocksOf(parsed.doc));
  return { ...parsed, heads, names: anchors(heads) };
}

/** The anchor of each heading with no id in `text`, by its block path. */
const noIdAnchors = (text) => {
  const r = read(text);
  return r && new Map(r.heads.flatMap((h, i) => (h.id === null ? [[h.path, r.names[i]]] : [])));
};

/**
 * Reworded headings for each open doc. `roots()` gives the workspace folders, `openText(uri)` an open doc's text.
 * opened and saved remember a doc's anchors; diagnostics and actions answer for its current text.
 */
export function headingRenames(roots, openText) {
  const kept = new Map();
  // The other docs that linked to an old anchor when last looked, by doc and anchor, so typing reads the folder once.
  const linking = new Map();
  const docText = (uri, file) => {
    const open = openText(uri);
    if (open !== undefined) return open;
    // From disk only inside its workspace folder (its own folder outside one) by real path, at most MAX_DOC_BYTES.
    try {
      return readInside(roots().find((r) => under(r, file)) ?? path.dirname(file), file, { encoding: 'utf8', max: MAX_DOC_BYTES });
    } catch {
      return undefined;
    }
  };
  // Every other doc under the workspace folder (at most MAX_LINK_DOCS) with a link to `file`#`old`: their uris.
  const others = (uri, file, old, keys) => {
    const key = `${uri}\n${old}`;
    if (linking.has(key)) return linking.get(key);
    const root = roots().find((r) => under(r, file));
    let list = [];
    try {
      if (root) list = jsonFiles(root, readConfig(root)).map((f) => path.resolve(f)).filter((f) => f !== file).slice(0, MAX_LINK_DOCS);
    } catch {
      list = [];
    }
    const hits = list.map((f) => pathToFileURL(f).href).filter((u) => linksIn(u, file, old, null, keys).count > 0);
    linking.set(key, hits);
    return hits;
  };
  // The links in doc `u` to `file`#`old` (a doc `keys` names), and with `to` its text edits moving them to #`to`.
  const linksIn = (u, file, old, to, keys) => {
    const f = fileOf(u);
    const text = f && docText(u, f);
    const found = text !== undefined && text !== null && Buffer.byteLength(text, 'utf8') <= MAX_DOC_BYTES ? headingLinkEdits(text, f === file ? null : path.dirname(f), file, old, to, keys) : null;
    return found ?? { count: 0, edits: [] };
  };
  // Each heading of `text` reworded since `uri` was opened or saved whose old anchor still has links.
  const renames = (uri, text) => {
    const file = fileOf(uri);
    const before = kept.get(uri);
    if (!file || !before) {
      if (file && !before) kept.set(uri, noIdAnchors(text));
      return [];
    }
    const r = read(text);
    if (!r) return [];
    const there = anchorsOf(r.doc);
    const at = pointerOffsets(r.body);
    const keys = pageKeys(file, r.doc.title);
    const out = [];
    for (const [i, h] of r.heads.entries()) {
      const old = before.get(h.path);
      const start = at.get(docPointer(r.doc, h.path));
      if (h.id !== null || old === undefined || old === r.names[i] || there.has(old) || start === undefined) continue;
      const counts = [uri, ...others(uri, file, old, keys)].map((u) => [u, linksIn(u, file, old, null, keys).count]).filter(([, n]) => n > 0);
      const count = counts.reduce((sum, [, n]) => sum + n, 0);
      if (!count) continue;
      let block;
      eachBlock(blocksOf(r.doc), (b, p) => {
        if (!block && p === h.path) block = b;
      });
      const typeAt = Object.hasOwn(block ?? {}, 'id') ? undefined : at.get(`${docPointer(r.doc, h.path)}/type`);
      out.push({ old, to: r.names[i], keys, count, linking: counts.map(([u]) => u), start: start + r.shift, end: valueEnd(r.body, start) + r.shift, idAt: typeAt === undefined ? undefined : valueEnd(r.body, typeAt) + r.shift });
    }
    return out;
  };
  const diagnostic = (text, x) => ({
    range: rangeAt(text, lineStarts(text), x.start),
    severity: INFORMATION,
    source: 'portable-doc',
    code: 'heading-anchor',
    message: `${x.count} link${x.count === 1 ? '' : 's'} still point${x.count === 1 ? 's' : ''} to #${x.old}`,
  });
  const drop = (uri) => {
    for (const key of linking.keys()) if (key.startsWith(`${uri}\n`)) linking.delete(key);
  };
  const remember = (uri, text) => {
    kept.set(uri, noIdAnchors(text));
    drop(uri);
  };
  return {
    opened: remember,
    saved: remember,
    closed(uri) {
      kept.delete(uri);
      drop(uri);
    },
    /** Files changed on disk: the links in other docs are looked up again. */
    forget: () => linking.clear(),
    diagnostics: (uri, text) => renames(uri, text).map((x) => diagnostic(text, x)),
    /** The quick fixes for a reworded heading under `params.range`: Update links, and Keep the old anchor. */
    actions(uri, text, params) {
      if (params.context?.only && !params.context.only.includes('quickfix')) return [];
      const starts = lineStarts(text);
      const offset = offsetAt(text, starts, params.range?.start);
      const file = fileOf(uri);
      return renames(uri, text)
        .filter((x) => offset >= x.start && offset <= x.end)
        .flatMap((x) => {
          const changes = {};
          for (const u of x.linking) {
            const { edits } = linksIn(u, file, x.old, x.to, x.keys);
            if (edits.length) changes[u] = edits;
          }
          const diagnostics = [diagnostic(text, x)];
          const actions = [{ title: `Update links to #${x.to}`, kind: 'quickfix', diagnostics, edit: { changes } }];
          if (x.idAt !== undefined) {
            const at = positionAt(starts, x.idAt);
            const edit = { changes: { [uri]: [{ range: { start: at, end: at }, newText: `, "id": ${jsonSafe(JSON.stringify(x.old))}` }] } };
            actions.push({ title: "Keep the old anchor as this heading's id", kind: 'quickfix', diagnostics, edit });
          }
          return actions;
        });
    },
  };
}
