// SPDX-License-Identifier: Apache-2.0
// move-section's move in memory, alone: nothing Node-only, so the playground bundles it for its folder's
// Move to…; the command (commands/move-section.js) and the editor's Move section run the same code with node:path.

import { toPlainText } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { eachBlock, isHeading, levelOf } from './block-walk.js';
import { closest } from './closest.js';
import { outline } from './doc-anchors.js';
import { addresses, fragment, isRelative, target } from './link-list.js';
import { pathHref } from './wikilink-links.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const hasId = (b) => typeof b.id === 'string' && b.id.trim() !== '';
const topOf = (p) => Number(/^\/blocks\/(\d+)/.exec(p)[1]);
const isTop = (b) => isMap(b) && typeof b.type === 'string' && isHeading(b);
const segs = (p) => p.split('/').filter(Boolean);

/** The path functions the move needs, for '/'-rooted paths (the playground's folder); the command passes node:path. */
export const POSIX = {
  sep: '/',
  dirname: (p) => p.slice(0, p.lastIndexOf('/')) || '/',
  resolve(dir, rel) {
    const parts = [];
    for (const s of segs(rel.startsWith('/') ? rel : `${dir}/${rel}`)) {
      if (s === '..') parts.pop();
      else if (s !== '.') parts.push(s);
    }
    return `/${parts.join('/')}`;
  },
  relative(from, to) {
    const [a, b] = [segs(POSIX.resolve('/', from)), segs(POSIX.resolve('/', to))];
    const k = a.findIndex((s, j) => s !== b[j]);
    const n = k < 0 ? a.length : k;
    return [...a.slice(n).map(() => '..'), ...b.slice(n)].join('/');
  },
};

/** Each heading under `blocks` paired with its anchor, in order, as links --check and render --heading-ids read them. */
export function headingAnchors(blocks) {
  const heads = [];
  eachBlock(blocks, (b) => void (isHeading(b) && heads.push(b)));
  return anchors(outline(blocks)).map((name, i) => [name, heads[i]]);
}

// An anchor as a #link: spaces, % and parentheses percent-encoded, as outline --markdown writes them.
export const hash = (id) => `#${id.replace(/[\s%]/g, encodeURIComponent).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'))}`;

/** Each #name `blocks` can reach mapped to its block: heading anchors, then block ids; the first one wins. */
export function places(blocks) {
  const out = new Map();
  for (const [anchor, b] of headingAnchors(blocks)) if (!out.has(anchor)) out.set(anchor, b);
  eachBlock(blocks, (b) => void (hasId(b) && !out.has(b.id) && out.set(b.id, b)));
  return out;
}

/** Give each block id already used by an earlier block a free -2, -3 suffix: [{ input, path, from, to }]. `used` is shared across inputs. */
export function renameClashes(blocks, used, input, base = '/blocks') {
  const renames = [];
  eachBlock(blocks, (b, path) => {
    if (typeof b.id !== 'string' || b.id === '') return;
    if (used.has(b.id)) {
      let n = 2;
      while (used.has(`${b.id}-${n}`)) n++;
      const to = `${b.id}-${n}`;
      renames.push({ input, path: base + path.slice('/blocks'.length), from: b.id, to });
      b.id = to;
    }
    used.add(b.id);
  });
  return renames;
}

/** A prefix ends with / or is a whole scheme and host, so /docs never matches /docs-old. */
const SITE = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+$/i;
export const isPrefix = (p) => p.endsWith('/') || SITE.test(p);

/** `href` with <old> swapped for <new>, its #fragment kept; null when it is not <old>.
 * With `prefix`, any `href` under <old> moves under <new>, the rest of it kept. */
export function moved(href, from, to, prefix = false) {
  if (prefix) {
    if (!href.startsWith(from)) return null;
    const rest = href.slice(from.length);
    if (!from.endsWith('/') && rest !== '' && !/^[/?#]/.test(rest)) return null;
    if (to.endsWith('/') && rest.startsWith('/')) return to + rest.slice(1);
    if (!to.endsWith('/') && rest !== '' && !/^[/?#]/.test(rest)) return `${to}/${rest}`;
    return to + rest;
  }
  if (href === from) return to;
  if (!from.includes('#') && href.startsWith(`${from}#`)) return to + href.slice(from.length);
  return null;
}

/** The address of `dest` from the folder `from`: a bare name stays bare, else a path in this folder starts ./ */
export function hrefTo(from, dest, part, p = POSIX) {
  const bare = pathHref(p.relative(from, dest).split(p.sep));
  return bare.startsWith('../') || !/^\.\.?\//.test(part) ? bare : `./${bare}`;
}

/** Each top-level heading: { at, id, anchor }, its anchor counted over the top-level headings as render --section counts it. */
export function heads(blocks) {
  const list = blocks.flatMap((b, at) => (isTop(b) ? [{ at, id: typeof b.id === 'string' && b.id !== '' ? b.id : null, text: toPlainText([b]).trim() }] : []));
  return anchors(list).map((anchor, i) => ({ ...list[i], anchor }));
}

/** The section `key` names: { from, to } (blocks from..to-1), else { near }, the closest id or #anchor. */
export function locate(blocks, key) {
  const all = heads(blocks);
  const path = /^\/blocks\/(0|[1-9][0-9]*)$/.exec(key);
  const hit = all.find((h) => h.id === key) ?? all.find((h) => h.anchor === key.replace(/^#/, '')) ?? (path ? all.find((h) => h.at === Number(path[1])) : undefined);
  if (!hit) return { near: closest(key, all.flatMap((h) => [...(h.id === null ? [] : [h.id]), `#${h.anchor}`])) };
  const level = levelOf(blocks[hit.at]);
  const to = blocks.findIndex((b, i) => i > hit.at && isTop(b) && levelOf(b) <= level);
  return { from: hit.at, to: to === -1 ? blocks.length : to };
}

/** Each block's #name after the move: its heading anchor, else its id. */
function namesOf(blocks) {
  const named = new Map(headingAnchors(blocks).map(([name, b]) => [b, name]));
  return (b) => named.get(b) ?? (hasId(b) ? b.id : null);
}

/**
 * The move in memory. `docs` are [{ file, doc }], files absolute: docs[0] the doc the section `found` ({ from, to })
 * leaves, docs[1] the doc it goes to, at block `at` (default its end); a docs[1] with no doc is made, titled with the
 * heading's text. Ids the target has are renamed and every #link in `docs` follows the blocks that moved, in place;
 * each doc that changed gets `changed: true`. `label` names the target in renames; `p` is the path functions
 * (node:path in the command). Returns { cut, renamed, changed }.
 */
export function moveBlocks(docs, found, at, label, p = POSIX) {
  const [src, tgt] = docs;
  const [fromAbs, toAbs] = [src.file, tgt.file];
  const cut = blocksOf(src.doc).slice(found.from, found.to);
  const title = toPlainText([cut[0]]).trim();
  if (tgt.doc === undefined) tgt.doc = { ...(title ? { title } : {}), blocks: [] };
  at ??= blocksOf(tgt.doc).length;

  // Every #name each of the two docs answers now, to the block it names; blocks keep who they are through the move.
  const before = new Map([[fromAbs, places(blocksOf(src.doc))], [toAbs, places(blocksOf(tgt.doc))]]);
  const goes = new Set();
  eachBlock(cut, (b) => void goes.add(b));
  const used = new Set();
  eachBlock(blocksOf(tgt.doc), (b) => void (hasId(b) && used.add(b.id)));
  const renamed = renameClashes(cut, used, label).map((r) => ({ path: r.path.replace(/^\/blocks\/(\d+)/, (_, k) => `/blocks/${at + Number(k)}`), from: r.from, to: r.to }));
  blocksOf(src.doc).splice(found.from, cut.length);
  const joined = [...blocksOf(tgt.doc).slice(0, at), ...cut, ...blocksOf(tgt.doc).slice(at)];
  tgt.doc = Array.isArray(tgt.doc) ? joined : { ...tgt.doc, blocks: joined };
  const after = new Map([[fromAbs, namesOf(blocksOf(src.doc))], [toAbs, namesOf(joined)]]);

  const changed = [];
  for (const d of docs) {
    const blocks = blocksOf(d.doc);
    d.changed = d === src || d === tgt;
    for (const a of addresses(blocks)) {
      // A moved block's links were written in the doc it left: read them from there, write them for here.
      const origin = d === tgt && goes.has(blocks[topOf(a.path)]) ? fromAbs : d.file;
      if (!a.href.startsWith('#') && !isRelative(a.href)) continue;
      const file = a.href.startsWith('#') ? origin : p.resolve(p.dirname(origin), target(a.href));
      const name = fragment(a.href);
      const block = name === '' ? undefined : before.get(file)?.get(name);
      let href = null;
      if (block !== undefined) {
        const home = goes.has(block) ? toAbs : file;
        const now = after.get(home)(block);
        if (now === null || (home === file && now === name && origin === d.file)) continue;
        href = home === d.file ? hash(now) : `${hrefTo(p.dirname(d.file), home, a.href.startsWith('#') ? './' : a.href, p)}${hash(now)}`;
      } else if (origin !== d.file && isRelative(a.href)) {
        const part = a.href.replace(/[?#][\s\S]*$/, '');
        href = moved(a.href, part, hrefTo(p.dirname(d.file), file, part, p));
      }
      if (href === null || href === a.href) continue;
      for (const set of a.sets) set(href);
      changed.push({ file: p.relative('.', d.file), path: a.path, from: a.href, to: href });
      d.changed = true;
    }
  }
  return { cut, renamed, changed };
}
