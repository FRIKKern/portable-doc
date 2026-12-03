// SPDX-License-Identifier: Apache-2.0
// Link style refactors of `portable-doc lsp`, of kind refactor.rewrite, so a notes folder can settle on one style.
// Convert to wikilink: a link (a link node, or a run of text nodes with the same link mark) to a relative
// ./other.json#anchor in this doc's folder becomes { type: 'wikilink', target, alias?, children }, target the
// doc's title (its file name when another doc there has that name) and the #anchor's heading text, alias the
// link's words when they differ from the target. Convert to relative link: a [[page#heading]] that resolves
// as links --check resolves it (wikilinks.js) becomes its words marked with a link to ./page.json#anchor.
// Marks other than the link are kept, the text around it is left as it is, and the new nodes are laid out as
// format writes them. An action is offered only when the doc it gives validates and its address resolves; the
// folder's names are read as hover reads them (lsp-link-hover.js: at most MAX_WIKI_DOCS docs, each at most MAX_DOC_BYTES).

import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { eachBlock } from './block-walk.js';
import { pointerOffsets } from './check-sarif.js';
import { outline } from './commands/outline.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { lossyAt } from './json.js';
import { isRenderable, jsonSafe } from './shared.js';
import { folderPages, textOf } from './lsp-link-hover.js';
import { model } from './lsp-navigate.js';
import { docPointer, lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { wikiMatches } from './wikilinks.js';
import { wikiTarget } from './wikilink-links.js';

const KIND = 'refactor.rewrite';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const valueAt = (root, pointer) => pointer.split('/').slice(1).reduce((v, s) => v?.[s.replace(/~1/g, '/').replace(/~0/g, '~')], root);
const wordsOf = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(wordsOf).join('') : isMap(v) ? (typeof v.value === 'string' ? v.value : typeof v.text === 'string' ? v.text : wordsOf(v.children)) : '');
const linkMark = (n) => (isMap(n) && n.type === 'text' && Array.isArray(n.marks) ? n.marks.find((m) => isMap(m) && m.type === 'link' && typeof m.href === 'string') : undefined);
const RELATIVE = /^(?![a-z][a-z0-9+.-]*:|\/)([^?#]+\.json)(?:\?[^#]*)?(?:#(.*))?$/i;

const decode = (s, how) => {
  try {
    return how(s);
  } catch {
    return null;
  }
};

/** The wikilink a relative .json address in `dir` becomes: { target }, or null when it names no single doc or heading there. */
function wikiFor(href, dir, open) {
  const m = RELATIVE.exec(href);
  const file = m && decode(m[1], decodeURI);
  const anchor = m?.[2] === undefined ? '' : decode(m[2], decodeURIComponent);
  if (file === null || file === undefined || anchor === null) return null;
  const there = path.resolve(dir, file);
  if (path.dirname(there) !== dir) return null;
  const pages = folderPages(dir, open);
  const page = pages.find((p) => p.file === there);
  // The title, else the file name, that names this doc alone, as either resolver reads names.
  const name = page?.names.find((n) => !n.includes('#') && pages.filter((p) => p.keys.has(n.toLowerCase())).length === 1);
  if (name === undefined) return null;
  if (anchor === '') return { target: name };
  const doc = model(textOf(there, open) ?? '');
  const head = doc && outline(doc.blocks).find((h) => h.path === doc.named(anchor));
  const heading = [head?.text, anchor].find((h) => typeof h === 'string' && h.trim() !== '' && wikiTarget(`${name}#${h}`, [page], null)?.anchor === anchor);
  return heading === undefined ? null : { target: `${name}#${heading.trim()}` };
}

/** The relative address a [[target]] in `dir` resolves to, or null when it names no single doc, or a heading it lacks. */
function hrefFor(target, dir, open) {
  const cut = target.indexOf('#');
  const found = wikiMatches(cut < 0 ? target : target.slice(0, cut), folderPages(dir, open));
  const hit = found.length === 1 && (cut < 0 ? target : target.slice(0, cut)).trim() !== '' ? wikiTarget(target.trim(), found, null) : null;
  return hit ? `./${encodeURI(path.basename(hit.page.file))}${hit.anchor === '' ? '' : `#${encodeURIComponent(hit.anchor)}`}` : null;
}

/** The inline link or wikilink under `offset`: { array, from, count, nodes } (the nodes that take its place), or null. */
function convertible(doc, body, shift, offset, dir, open) {
  const blocks = new Set();
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (_, p) => blocks.add(docPointer(doc, p)));
  let best = null;
  for (const [pointer, start] of pointerOffsets(body)) {
    if (offset < start + shift || blocks.has(pointer)) continue;
    const cut = pointer.lastIndexOf('/');
    const array = pointer.slice(0, cut);
    if (array.endsWith('/marks')) continue;
    const list = valueAt(doc, array);
    const n = list?.[pointer.slice(cut + 1)];
    if (!Array.isArray(list) || !isMap(n) || !['wikilink', 'link', 'text'].includes(n.type)) continue;
    const end = valueEnd(body, start);
    if (offset > end + shift || (best && end - start >= best.size)) continue;
    const index = Number(pointer.slice(cut + 1));
    let found = null;
    if (n.type === 'wikilink' && typeof n.target === 'string' && !n.embed) {
      const href = hrefFor(n.target, dir, open);
      const alias = typeof n.alias === 'string' && n.alias.trim() !== '' ? n.alias : null;
      const kids = Array.isArray(n.children) ? n.children : [];
      const words = alias ?? (kids.length && kids.every((k) => isMap(k) && k.type === 'text' && typeof k.value === 'string') ? null : wordsOf(kids).trim() || n.target);
      const mark = { type: 'link', href };
      const nodes = words === null ? kids.map((k) => ({ ...k, marks: [...(Array.isArray(k.marks) ? k.marks : []), mark] })) : [{ type: 'text', value: words, marks: [mark] }];
      if (href) found = { title: 'Convert to relative link', from: index, count: 1, nodes };
    } else if ((n.type === 'link' && typeof n.href === 'string' && Array.isArray(n.children)) || linkMark(n)) {
      const href = n.type === 'link' ? n.href : linkMark(n).href;
      const wiki = wikiFor(href, dir, open);
      let [from, to] = [index, index];
      const same = (x) => linkMark(x)?.href === href;
      if (n.type !== 'link') while (from > 0 && same(list[from - 1])) from--;
      if (n.type !== 'link') while (to < list.length - 1 && same(list[to + 1])) to++;
      const run = list.slice(from, to + 1);
      const children = n.type === 'link' ? n.children : run.map(({ marks, ...rest }) => {
        const kept = marks.filter((m) => !(isMap(m) && m.type === 'link' && m.href === href));
        return kept.length ? { ...rest, marks: kept } : rest;
      });
      const words = wordsOf(children).trim();
      if (wiki) found = { title: 'Convert to wikilink', from, count: run.length, nodes: [{ type: 'wikilink', target: wiki.target, ...(words !== '' && words !== wiki.target ? { alias: words } : {}), children }] };
    }
    if (found) best = { ...found, array, size: end - start };
  }
  return best;
}

/** The link style actions for `params` (an LSP codeAction request's) over `text`, the doc at `file`; `open(uri)` gives an open doc's text. */
export function linkWikilinkActions(text, params, file, open = () => undefined) {
  const only = params.context?.only;
  if (!file || (only && !only.some((k) => KIND === k || KIND.startsWith(`${k}.`)))) return [];
  if (Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const found = convertible(doc, body, shift, offsetAt(text, starts, params.range?.start), path.dirname(file), open);
  if (!found) return [];
  const copy = JSON.parse(body);
  const list = valueAt(copy, found.array);
  list.splice(found.from, found.count);
  found.nodes.forEach((x, i) => list.splice(found.from + i, 0, x));
  if (!validate(copy).ok) return [];
  const at = pointerOffsets(body);
  const first = at.get(`${found.array}/${found.from}`) + shift;
  const last = at.get(`${found.array}/${found.from + found.count - 1}`);
  const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, first).line]))[0];
  const laidOut = (value) => jsonSafe(JSON.stringify(value, null, 2)).replace(/\n/g, `\n${indent}`);
  const range = { start: positionAt(starts, first), end: positionAt(starts, valueEnd(body, last) + shift) };
  return [{ title: found.title, kind: KIND, edit: { changes: { [params.textDocument.uri]: [{ range, newText: found.nodes.map(laidOut).join(`,\n${indent}`) }] } } }];
}
