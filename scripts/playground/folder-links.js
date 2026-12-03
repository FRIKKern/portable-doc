// The playground's Links pane with an Open folder: each #name, relative .json and [[wikilink]] link of every
// doc in the folder checked against the folder's docs as `links --check` checks them (the same code, bundled),
// a dead one with its reason and closest match, a live one with the doc and heading a click opens.
// Plain functions on a plain folder, so the tests run them without a browser.
import { anchors, slug } from '../../packages/cli/anchors.js';
import { closest } from '../../packages/cli/closest.js';
import { anchorsOf } from '../../packages/cli/doc-anchors.js';
import { fragment, isRelative, target } from '../../packages/cli/link-list.js';
import { anchorLinks } from '../../packages/cli/lint-linked.js';
import { allLinks, missingWikilinks, wikiPages } from '../../packages/cli/wikilinks.js';
import { safeUrl } from '../../packages/text/util.js';
import { resolve } from './folder.js';
import { MAX_LINKS } from './links.js';
import { headingsOf } from './outline.js';
import { blocksOf } from './parse.js';

export const NO_DOC = 'no such doc';
export const NO_HEADING = 'no such heading';
const isJson = (path) => /\.json$/i.test(path);
const isConfig = (path) => /(?:^|\/)portable-doc\.json$/.test(path);
const hashed = (part, near) => (near === undefined ? undefined : `${part}#${near}`);

// A doc of the folder, read once per text: its JSON (null when it does not parse or is the config), its
// anchors and ids, its headings with their anchors, and its page for [[wikilinks]].
function readDoc(d, kept) {
  const old = kept?.get(d.path);
  if (old?.text === d.text) return old;
  let doc = null;
  try {
    if (!isConfig(d.path)) doc = JSON.parse(d.text);
  } catch {}
  const heads = doc === null ? [] : headingsOf(doc);
  return { text: d.text, doc, names: doc === null ? null : anchorsOf(doc), heads, ids: anchors(heads), page: doc === null ? null : wikiPages([{ file: d.path, doc }])[0] };
}

// Where a click goes: doc `index`, at the heading whose anchor is `id` ({ id, text, path }), else at its top.
function toOf(read, index, id) {
  const at = id ? read[index].ids.indexOf(id) : -1;
  return { index, heading: at < 0 ? null : { id, text: read[index].heads[at].text, path: read[index].heads[at].path } };
}

// A #name or relative link of doc `from`: { dead, reason?, near?, to? }, or null when the folder cannot tell
// (a URL, a file other than a doc, a path out of the folder). Found and near as links --check finds them.
function stateOf(folder, read, from, href) {
  const name = fragment(href);
  if (href.startsWith('#')) {
    if (name === '' || read[from].names.has(name)) return { dead: false, to: toOf(read, from, name) };
    return { dead: true, reason: NO_HEADING, near: hashed('', closest(name, read[from].names)) };
  }
  if (!isRelative(href)) return null;
  const path = resolve(folder.docs[from].path, target(href));
  const index = folder.docs.findIndex((d) => d.path === path);
  const part = href.replace(/[?#][\s\S]*$/, '');
  if (index >= 0) {
    const names = name === '' || !isJson(path) ? null : read[index].names;
    if (names === null || names.has(name)) return { dead: false, to: toOf(read, index, name) };
    return { dead: true, reason: NO_HEADING, near: hashed(part, closest(name, names)) };
  }
  // The folder holds only docs, so only a missing .json file is known missing.
  if (!path || !isJson(path)) return null;
  const dir = path.slice(0, path.lastIndexOf('/') + 1);
  const here = folder.docs.map((d) => d.path).filter((p) => p.startsWith(dir) && !p.slice(dir.length).includes('/'));
  const near = closest(path.slice(dir.length), here.map((p) => p.slice(dir.length)));
  return { dead: true, reason: NO_DOC, near: near === undefined ? undefined : part.slice(0, part.lastIndexOf('/') + 1) + near + href.slice(part.length) };
}

// A [[wikilink]] of doc `from`, `missing` the one missingWikilinks found for it (or undefined): its page and heading resolved as there.
function wikiStateOf(read, pages, from, l, missing) {
  const cut = l.target.indexOf('#');
  const page = (cut < 0 ? l.target : l.target.slice(0, cut)).trim().toLowerCase();
  const heading = cut < 0 ? '' : l.target.slice(cut + 1).trim().toLowerCase();
  const hit = page === '' ? from : (pages.find((p) => read[p].page.keys.has(page)) ?? -1);
  if (missing) return { dead: true, reason: hit < 0 ? NO_DOC : NO_HEADING, near: missing.near };
  const id = heading === '' ? '' : (read[hit].ids.find((a) => a.toLowerCase() === heading || a.toLowerCase() === slug(heading)) ?? '');
  return { dead: false, to: toOf(read, hit, id) };
}

/**
 * The links of every doc in `folder`, `kept` the result before (or null) so only changed docs are read again:
 * { dead, docs, read }, dead the count of missing links in the folder as links --check counts them, docs[i] the
 * Links pane list of doc i as linksOf gives it, { list, more }, each link with dead, reason ('no such doc' or
 * 'no such heading'), near (the closest real address) and to ({ index, heading } a click opens), or null for a
 * doc that does not parse.
 */
export function folderLinks(folder, kept = null) {
  const read = folder.docs.map((d) => readDoc(d, kept?.read));
  const pages = read.flatMap((r, i) => (r.page ? [i] : []));
  const pageList = pages.map((i) => read[i].page);
  let dead = 0;
  const docs = read.map((r, i) => {
    if (r.doc === null) return null;
    const blocks = blocksOf(r.doc);
    const missing = new Map(missingWikilinks(folder.docs[i].path, r.doc, pageList).missing.map((m) => [`${m.href}\n${m.path}`, m]));
    const root = Array.isArray(r.doc) ? '' : '/blocks';
    const all = allLinks(blocks).map((l) => {
      const state = l.kind === 'wikilink' ? wikiStateOf(read, pages, i, l, missing.get(`${l.href}\n${l.path}`)) : stateOf(folder, read, i, l.href);
      if (state?.dead) dead++;
      return { href: l.href, text: l.text, path: root + l.path.slice('/blocks'.length), unsafe: l.kind !== 'wikilink' && safeUrl(l.href) === null, dead: false, ...state };
    });
    return { list: all.slice(0, MAX_LINKS), more: Math.max(0, all.length - MAX_LINKS) };
  });
  return { dead, docs, read: new Map(folder.docs.map((d, i) => [d.path, read[i]])) };
}

/**
 * For the Lint and Check tabs with an Open folder: the links of every doc in `folder` that reach each #name of the
 * open one, as linked-heading-id counts them (lint's linkedAnchors), each doc as folderLinks read it (`read`, its
 * result's read) and each relative link resolved as above; undefined when the open doc does not parse.
 */
export function linkedHere(folder, read) {
  const docs = folder.docs.flatMap((d) => (read.get(d.path)?.doc ? [{ name: d.path, blocks: blocksOf(read.get(d.path).doc) }] : []));
  return anchorLinks(docs, (from, href) => resolve(from, target(href))).get(folder.docs[folder.open].path);
}
