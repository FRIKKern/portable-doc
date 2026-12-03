// SPDX-License-Identifier: Apache-2.0
// Link style refactors of `portable-doc lsp`, kind refactor.rewrite.link. On a link whose address is a relative
// .json path (./setup.json#install), Convert to wikilink puts a wikilink node in its place: [[Setup#Install]],
// the doc's title (its file name when another doc there has that title) and the heading's text, the link's words
// as alias when they differ. On a wikilink that resolves as hover resolves it (wikiMatches among the docs in its
// folder), Convert to relative link puts a link to ./setup.json#install there, with the same words. Each is
// offered only when the new wikilink resolves back to the same doc and anchor, and the doc it gives validates;
// the node is laid out as format writes it, the text and marks around it kept. The folder's names are read as
// hover reads them: at most MAX_WIKI_DOCS docs, each at most MAX_DOC_BYTES.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_VALUE_DEPTH, validate } from '@portable-doc/validate';
import { anchors, slug } from './anchors.js';
import { pointerOffsets } from './check-sarif.js';
import { MAX_DOC_BYTES } from './commands/rename.js';
import { outline } from './doc-anchors.js';
import { lossyAt } from './json.js';
import { folderPages, textOf } from './lsp-link-hover.js';
import { lineStarts, offsetAt, parseText, positionAt, valueEnd } from './lsp-text.js';
import { isRenderable, jsonSafe } from './shared.js';
import { wikiMatches } from './wikilinks.js';

const KIND = 'refactor.rewrite.link';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const unescape = (s) => s.replace(/~1/g, '/').replace(/~0/g, '~');
const words = (v, depth = 0) => (depth >= MAX_VALUE_DEPTH ? '' : typeof v === 'string' ? v : Array.isArray(v) ? v.map((x) => words(x, depth + 1)).join('') : isMap(v) ? (typeof v.value === 'string' ? v.value : words(v.children, depth + 1)) : '');
// A name a wikilink can hold, as import reads [[page#heading|words]] back.
const WIKI_NAME = /^[^[\]|#\r\n]+$/;
const only = (n, keys) => Object.keys(n).every((k) => keys.includes(k));
const linkMark = (m) => isMap(m) && m.type === 'link' && typeof m.href === 'string';
const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
};
// An anchor as a link target: spaces and parentheses, which would end it, percent-encoded, as Copy link writes it.
const anchorHref = (id) => id.replace(/\s/g, encodeURIComponent).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));

/** The link or wikilink node at `offset`: the innermost { node, pointer, start, end, href? } of a link node, a link-marked text leaf or a wikilink. */
function nodeAt(doc, body, shift, offset) {
  let found = null;
  for (const [pointer, start] of pointerOffsets(body)) {
    if (start + shift > offset || !pointer.startsWith(Array.isArray(doc) ? '/' : '/blocks/')) continue;
    const node = pointer.split('/').slice(1).reduce((v, s) => (isMap(v) || Array.isArray(v) ? v[unescape(s)] : undefined), doc);
    if (!isMap(node)) continue;
    const isLink = node.type === 'link' && typeof node.href === 'string' && Array.isArray(node.children) && only(node, ['type', 'href', 'children']);
    const isMarked = node.type === 'text' && typeof node.value === 'string' && Array.isArray(node.marks) && node.marks.filter(linkMark).length === 1 && only(node, ['type', 'value', 'marks']);
    const isWiki = node.type === 'wikilink' && typeof node.target === 'string' && only(node, ['type', 'target', 'alias', 'children']);
    if (!isLink && !isMarked && !isWiki) continue;
    const end = valueEnd(body, start) + shift;
    if (offset <= end) found = { node, pointer, start: start + shift, end };
  }
  return found;
}

/** The wikilink that names the doc a relative .json `href` reaches from `file`, else null. */
function toWiki(href, file, roots, open) {
  const m = /^(?![a-z][a-z0-9+.-]*:|[/\\])([^?#]+\.json)(?:#(.+))?$/i.exec(href);
  const rel = m && decode(m[1]);
  const anchor = m?.[2] === undefined ? '' : decode(m[2]);
  if (rel === null || rel === undefined || anchor === null) return null;
  const dir = path.dirname(file);
  const there = path.resolve(dir, rel);
  const within = (r) => {
    const out = path.relative(r, there);
    return out !== '' && !out.startsWith('..') && !path.isAbsolute(out);
  };
  if (!(roots.length ? roots : [dir]).some(within)) return null;
  // A wikilink is resolved among the docs in its own folder, so only a doc there can be named.
  const pages = folderPages(dir, open);
  const page = pages.find((p) => path.resolve(p.file) === there);
  if (!page) return null;
  const name = page.names.find((n) => WIKI_NAME.test(n) && wikiMatches(n, pages).length === 1 && wikiMatches(n, pages)[0] === page);
  if (name === undefined) return null;
  if (anchor === '') return name;
  // The heading's text when it reads back as this anchor, else the anchor (a block id) as it is.
  const doc = parseText(textOf(page.file, open) ?? '')?.doc;
  const heads = outline(blocksOf(doc));
  const head = heads[anchors(heads).indexOf(anchor)];
  const heading = [head?.text.trim(), anchor].find((h) => h && WIKI_NAME.test(h) && headingAnchor(h, page) === anchor);
  return heading === undefined ? null : `${name}#${heading}`;
}

/** The anchor a wikilink's #heading names in `page` (wikiPages), as links --check matches it: case ignored, else its slug. */
const headingAnchor = (heading, page) => page.anchors.find((a) => a.toLowerCase() === heading.toLowerCase()) ?? page.anchors.find((a) => a.toLowerCase() === slug(heading));

/** The ./path.json#anchor a [[page#heading]] `target` names from `file`, when one doc in its folder has that name; else null. */
function toHref(target, file, open) {
  const cut = target.indexOf('#');
  const name = (cut < 0 ? target : target.slice(0, cut)).trim();
  const heading = cut < 0 ? '' : target.slice(cut + 1).trim();
  if (name === '') return null;
  const dir = path.dirname(file);
  const found = wikiMatches(name, folderPages(dir, open));
  if (found.length !== 1) return null;
  const anchor = heading === '' ? '' : headingAnchor(heading, found[0]);
  if (anchor === undefined) return null;
  const rel = path.relative(dir, found[0].file).split(path.sep).map(encodeURIComponent).join('/');
  return `./${rel}${anchor === '' ? '' : `#${anchorHref(anchor)}`}`;
}

/** The node that takes the place of `node`, and the action's title; null when none. */
function rewrite(node, file, roots, open) {
  if (node.type === 'wikilink') {
    const href = toHref(node.target, file, open);
    if (href === null) return null;
    const alias = typeof node.alias === 'string' && node.alias.trim() !== '' ? node.alias : null;
    const children = alias !== null ? [{ type: 'text', value: alias }] : Array.isArray(node.children) && words(node.children).trim() !== '' ? node.children : [{ type: 'text', value: node.target }];
    return { title: 'Convert to relative link', node: { type: 'link', href, children } };
  }
  const marked = node.type === 'text';
  const href = marked ? node.marks.find(linkMark).href : node.href;
  const target = toWiki(href, file, roots, open);
  if (target === null) return null;
  const rest = marked ? node.marks.filter((m) => !linkMark(m)) : [];
  const children = marked ? [{ type: 'text', value: node.value, ...(rest.length ? { marks: rest } : {}) }] : node.children;
  const said = words(children).trim();
  return { title: 'Convert to wikilink', node: { type: 'wikilink', target, ...(said !== '' && said !== target ? { alias: said } : {}), children: said === '' ? [{ type: 'text', value: target }] : children } };
}

/** The link style actions for `params` (an LSP codeAction request's) over `text`; `roots` the workspace folders, `open(uri)` an open doc's text. */
export function linkStyleActions(text, params, roots = [], open = () => undefined) {
  const want = params.context?.only;
  if (want && !want.some((k) => KIND === k || KIND.startsWith(`${k}.`))) return [];
  const uri = params.textDocument?.uri;
  let file;
  try {
    file = typeof uri === 'string' && uri.startsWith('file:') ? fileURLToPath(uri) : null;
  } catch {
    return [];
  }
  if (!file || Buffer.byteLength(text, 'utf8') > MAX_DOC_BYTES) return [];
  const parsed = parseText(text);
  if (!parsed || !isRenderable(parsed.doc) || lossyAt(parsed.body)) return [];
  const { body, shift, doc } = parsed;
  const starts = lineStarts(text);
  const found = nodeAt(doc, body, shift, offsetAt(text, starts, params.range?.start));
  const done = found && rewrite(found.node, file, roots, open);
  if (!done) return [];
  // The doc with the new node in place must still validate.
  const copy = JSON.parse(body);
  const steps = found.pointer.split('/').slice(1).map(unescape);
  steps.slice(0, -1).reduce((v, s) => v[s], copy)[steps.at(-1)] = done.node;
  if (!validate(copy).ok) return [];
  const indent = /^[ \t]*/.exec(text.slice(starts[positionAt(starts, found.start).line]))[0];
  const newText = jsonSafe(JSON.stringify(done.node, null, 2)).replace(/\n/g, `\n${indent}`);
  const range = { start: positionAt(starts, found.start), end: positionAt(starts, found.end) };
  return [{ title: done.title, kind: KIND, edit: { changes: { [uri]: [{ range, newText }] } } }];
}
