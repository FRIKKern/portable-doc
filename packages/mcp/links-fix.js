// SPDX-License-Identifier: Apache-2.0
// The links tool's check and fix: the docs sent looked up against each other, in memory, with the matching
// links --check (closest) and links --check --fix (unique, one clear match) use. Web addresses are never asked.

import path from 'node:path';
import { MAX_VALUE_DEPTH, validate } from '@portable-doc/validate';
import { fragment, isRelative, target } from '../cli/commands/links.js';
import { anchorsOf } from '../cli/doc-anchors.js';
import { addresses, links } from '../cli/link-list.js';
import { unique } from '../cli/links-fix.js';
import { closest } from '../cli/shared.js';
import { slug } from '../cli/anchors.js';
import { wikilinks, wikiPages } from '../cli/wikilinks.js';
import { clip } from '../cli/doc-section.js';
import { bad, isMap } from './tool-kit.js';

export const MAX_LINK_DOCS = 50;

const posix = path.posix;
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
// A doc's blocks as wikilinks.js reads them: none when the doc holds no array of blocks.
const wikiBlocks = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
// The value `make()` gives for `key` in `map`, made the first time it is asked for.
const once = (map, key, make) => (map.has(key) ? map.get(key) : map.set(key, make()).get(key));
const quoted = (s) => JSON.stringify(clip(s));
const inner = (wiki) => wiki.slice(2, -2);
// A relative .json path in its plain form, as graph takes names: guide/setup.json, not ./a.json or ../a.json.
const isName = (name) => /\.json$/i.test(name) && isRelative(name) && !name.includes('\\') && !/[?#]/.test(name) && posix.normalize(name) === name && !name.startsWith('../');
// A relative address to a .json doc, the only files the docs sent can hold.
const isDocLink = (href) => isRelative(href) && /\.json$/i.test(target(href));
const hashed = (part, n) => (n === undefined ? undefined : `${part}#${n}`);
const row = (name, fields) => (name === undefined ? fields : { name, ...fields });

/** Throws InvalidParams unless `docs` is 1 to 50 { name, doc } entries with distinct relative .json names; each doc checked by `checkDoc(doc, key)`. */
export function checkDocs(docs, checkDoc) {
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_LINK_DOCS) throw bad(`docs must be an array of 1 to ${MAX_LINK_DOCS} { name, doc } entries`);
  const names = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry)) throw bad(`docs[${i}] must be an object { name, doc }`);
    for (const key of Object.keys(entry)) if (key !== 'name' && key !== 'doc') throw bad(`docs[${i}] takes no key ${quoted(key)}; it takes name, doc`);
    if (typeof entry.name !== 'string' || !isName(entry.name)) throw bad(`docs[${i}].name ${typeof entry.name === 'string' ? quoted(entry.name) : 'must be a string and'} is not a relative .json path such as guide/setup.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${quoted(entry.name)} is already the name of an earlier doc; give each doc its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, `docs[${i}].doc`);
  });
}

// Each wikilink whose target `moves` holds gets the new target, as links --check --fix retargets them.
function retarget(v, moves, depth = 0) {
  if (depth >= MAX_VALUE_DEPTH) return;
  if (Array.isArray(v)) return void v.forEach((x) => retarget(x, moves, depth + 1));
  if (!isMap(v)) return;
  if (v.type === 'wikilink' && typeof v.target === 'string' && moves.has(v.target)) v.target = moves.get(v.target);
  for (const x of Object.values(v)) retarget(x, moves, depth + 1);
}

/**
 * Check, and with `fix` rewrite, the links of `entries` ([{ name, doc }], name undefined for a lone doc, which then
 * has no relative .json links to look up): each #name against its doc's anchors and block ids, each relative .json
 * address against the names sent and that doc's anchors, each [[target]] against the docs' titles and names.
 * Without fix: { missing: [{ name, href, path, near }], checked, skipped }. With fix: { docs: [{ name, doc }] (the
 * changed ones), fixed: [{ name, path, from, to }], left: [{ name, href, path, near }] }; a doc that would no
 * longer validate is left as sent, its rows in left. The docs sent are never changed.
 */
export function linkCheck(entries, fix = false) {
  const byName = new Map(entries.filter((e) => e.name !== undefined).map((e) => [e.name, e.doc]));
  const pages = wikiPages(entries.map((e) => ({ file: e.name ?? '-', doc: e.doc })));
  const cache = new Map();
  const anchorsAt = (name) => (cache.has(name) ? cache.get(name) : cache.set(name, anchorsOf(byName.get(name))).get(name));
  // The path a relative address of doc `name` names, worked out once per doc and address target: a long
  // folder in a doc's name is not walked again for each of its links.
  const paths = new Map();
  const at = (name, href) => {
    const own = once(paths, name, () => new Map());
    const to = target(href);
    return once(own, to, () => posix.normalize(posix.join(posix.dirname(name), to)));
  };
  // The doc a relative .json address names is sent and, when it has a #name, holds it.
  const there = (name, href) => byName.has(at(name, href)) && (fragment(href) === '' || anchorsAt(at(name, href)).has(fragment(href)));
  // The names sent, by folder, as base names in the order sent: built with one walk of the names.
  const folders = new Map();
  for (const n of byName.keys()) once(folders, posix.dirname(n), () => []).push(posix.basename(n));
  const basenamesIn = (dir) => folders.get(dir) ?? [];
  // Each page's anchors in lower case, as a set built once, and every page's names for a [[page]] with no match.
  const lowerAnchors = new Map();
  const lowerOf = (page) => once(lowerAnchors, page, () => new Set(page.anchors.map((a) => a.toLowerCase())));
  const pageNames = pages.flatMap((p) => p.names);

  // Where wikilink [[target]] of doc `file` goes, as missingWikilinks in wikilinks.js resolves it against
  // `pages` (no folder to look in): { page, heading, cut, hit, dead }, `dead` when it resolves to nothing.
  const resolve = (file, target) => {
    const cut = target.indexOf('#');
    const page = (cut < 0 ? target : target.slice(0, cut)).trim();
    const heading = cut < 0 ? '' : target.slice(cut + 1).trim();
    const key = page.toLowerCase();
    const hit = page === '' ? pages.find((p) => p.file === file) : pages.find((p) => p.keys.has(key));
    const dead = hit === undefined || (heading !== '' && !(lowerOf(hit).has(heading.toLowerCase()) || lowerOf(hit).has(slug(heading))));
    return { page, heading, cut, hit, dead };
  };
  // One doc's wikilinks that resolve to nothing, as missingWikilinks finds them: { missing, checked }. A near
  // match hangs on the page or the page and heading alone, so `pick` is asked once for each.
  function missingWiki(file, doc, pick) {
    const list = wikilinks(wikiBlocks(doc));
    const [byPage, byHeading] = [new Map(), new Map()];
    const missing = [];
    for (const l of list) {
      const { page, heading, cut, hit, dead } = resolve(file, l.target);
      if (!dead) continue;
      let near;
      if (hit === undefined) {
        const found = page === '' ? undefined : once(byPage, page, () => pick(page, pageNames));
        near = found === undefined ? undefined : `[[${found}${cut < 0 ? '' : `#${heading}`}]]`;
      } else {
        const found = once(once(byHeading, hit, () => new Map()), heading, () => pick(heading, hit.anchors));
        near = found === undefined ? undefined : `[[${page}#${found}]]`;
      }
      missing.push({ href: l.href, path: l.path, near });
    }
    return { missing, checked: list.length };
  }

  // One doc's #name and relative .json links that resolve to nothing, as missingLinks in links.js finds them.
  function missingOwn(name, doc, pick) {
    const all = links(blocksOf(doc));
    const own = all.filter((l) => l.href.startsWith('#'));
    const rel = name === undefined ? [] : all.filter((l) => isDocLink(l.href));
    const names = own.length ? anchorsOf(doc) : new Set();
    const ok = (l) => (l.href.startsWith('#') ? fragment(l.href) === '' || names.has(fragment(l.href)) : there(name, l.href));
    const nearOf = (href) => {
      if (href.startsWith('#')) return hashed('', pick(fragment(href), names));
      const file = at(name, href);
      const part = href.replace(/[?#][\s\S]*$/, '');
      if (byName.has(file)) return hashed(part, pick(fragment(href), anchorsAt(file)));
      const found = pick(posix.basename(file), basenamesIn(posix.dirname(file)));
      return found === undefined ? undefined : part.slice(0, part.lastIndexOf('/') + 1) + found + href.slice(part.length);
    };
    // A link's near match hangs on its href alone, so a href many links share is matched once.
    const nears = new Map();
    const near = (l) => once(nears, l.href, () => nearOf(l.href));
    // A set, not the two arrays, so asking whether a link is checked is no scan of every link.
    const checks = new Set([...own, ...rel]);
    const missing = all.filter((l) => checks.has(l) && !ok(l)).map((l) => ({ href: l.href, path: l.path, near: near(l) }));
    return { missing, checked: own.length + rel.length, skipped: all.length - own.length - rel.length };
  }

  const [missing, docs, fixed, left] = [[], [], [], []];
  let [checked, skipped] = [0, 0];
  for (const { name, doc } of entries) {
    const file = name ?? '-';
    const own = missingOwn(name, doc, closest);
    const wiki = missingWiki(file, doc, closest);
    if (!fix) {
      [checked, skipped] = [checked + own.checked + wiki.checked, skipped + own.skipped];
      for (const l of [...own.missing, ...wiki.missing]) missing.push(row(name, { href: l.href, path: l.path, near: l.near ?? null }));
      continue;
    }
    const sure = [missingOwn(name, doc, unique).missing, missingWiki(file, doc, unique).missing];
    // A wikilink fix must be there too: its kept #heading may not be in the doc it now names.
    const wikiThere = (to) => !resolve(file, inner(to)).dead;
    const hrefThere = (to) => to.startsWith('#') || (name !== undefined && isDocLink(to) && there(name, to));
    const [hrefs, targets, mine] = [new Map(), new Map(), []];
    for (const [list, clear, isThere, moves, key] of [[own.missing, sure[0], hrefThere, hrefs, (h) => h], [wiki.missing, sure[1], wikiThere, targets, inner]]) {
      list.forEach((l, i) => {
        const to = clear[i].near;
        const r = row(name, { href: l.href, path: l.path, near: l.near ?? null });
        if (to !== undefined && isThere(to)) {
          moves.set(key(l.href), key(to));
          mine.push({ r, fix: row(name, { path: l.path, from: l.href, to }) });
        } else left.push(r);
      });
    }
    if (!mine.length) continue;
    const copy = structuredClone(doc);
    const valid = validate(copy).ok;
    for (const a of addresses(blocksOf(copy))) if (hrefs.has(a.href)) for (const set of a.sets) set(hrefs.get(a.href));
    retarget(blocksOf(copy), targets);
    if (valid && !validate(copy).ok) {
      for (const m of mine) left.push(m.r);
      continue;
    }
    docs.push(row(name, { doc: copy }));
    for (const m of mine) fixed.push(m.fix);
  }
  return fix ? { docs, fixed, left } : { missing, checked, skipped };
}
