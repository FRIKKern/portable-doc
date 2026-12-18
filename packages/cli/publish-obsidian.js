// SPDX-License-Identifier: Apache-2.0
// publish --to obsidian: a folder of docs as an Obsidian vault: <path>/<Title>.md notes in the obsidian
// flavour, [[Title#Heading]] links between them, images and files under attachments/, .obsidian/app.json.

import fs from 'node:fs';
import path from 'node:path';
import { toMarkdown } from '@portable-doc/text';
import { anchors } from './anchors.js';
import { images } from './commands/images.js';
import { outline } from './doc-anchors.js';
import { addresses, decoded, isRelative, target } from './link-list.js';
import { titleOf } from './outline-folder.js';
import { wikilinks } from './wikilinks.js';
import { shown } from './words.js';

/** .obsidian/app.json: new links as [[wikilinks]] by the shortest name, attachments into attachments/. */
export const APP_JSON = `${JSON.stringify({ useMarkdownLinks: false, newLinkFormat: 'shortest', attachmentFolderPath: 'attachments' }, null, 2)}\n`;

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const posix = (rel) => rel.split(path.sep).join('/');
const inside = (rel) => rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
const enc = (s) => encodeURIComponent(s).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const fileAt = (at) => {
  try {
    const real = fs.realpathSync(at);
    return fs.statSync(real).isFile() ? real : null;
  } catch {
    return null;
  }
};

/** A title as a note's file name: no character Obsidian refuses in one or a [[link]] reads as its own, runs of spaces one. */
export const noteName = (title) =>
  title
    .replace(/[\\/:*?"<>|#^[\]\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+\s*/, '');

/**
 * Each doc's note by id, docs [{ id, title }] in order: { dir, name, file: <dir>/<Name>.md, link }. A name is
 * its title's (else its file's), ' 2', ' 3' when its folder has it already, case ignored; `link` is what a
 * [[link]] names it by: the name alone, or <dir>/<Name> when a note in another folder has the same name.
 */
export function vaultNames(docs) {
  const taken = new Set();
  // The next number to try for each taken <dir>/<base>: a number below it was taken when it was passed, and taken
  // names stay taken, so starting there gives the same names as counting from 2, and N docs with one title cost
  // N steps, not N x N.
  const next = new Map();
  const notes = new Map();
  for (const d of docs) {
    const dir = d.id.split('/').slice(0, -1).map((s) => noteName(s) || '_').join('/');
    const base = noteName(d.title) || noteName(d.id.split('/').pop()) || 'Untitled';
    const key = `${dir}/${base}`.toLowerCase();
    let name = base;
    if (taken.has(key)) {
      let n = next.get(key) ?? 2;
      while (taken.has(`${dir}/${base} ${n}`.toLowerCase())) n++;
      next.set(key, n + 1);
      name = `${base} ${n}`;
    }
    taken.add(`${dir}/${name}`.toLowerCase());
    notes.set(d.id, { dir, name });
  }
  const count = new Map();
  for (const { name } of notes.values()) count.set(name.toLowerCase(), (count.get(name.toLowerCase()) ?? 0) + 1);
  for (const n of notes.values()) {
    const at = n.dir === '' ? n.name : `${n.dir}/${n.name}`;
    n.file = `${at}.md`;
    n.link = count.get(n.name.toLowerCase()) > 1 ? at : n.name;
  }
  return notes;
}

/** The heading a [[Note#Heading]] names for `anchor` in `blocks`: its words, no [ ] | # ^ in them; else `anchor` as given. */
export function headingAt(blocks, anchor) {
  return headingsOf(blocks)(anchor);
}

// headingAt for `blocks`, read once: their outline and anchors walked here, each anchor then a Map lookup.
function headingsOf(blocks) {
  const heads = outline(blocks);
  const first = new Map();
  anchors(heads).forEach((a, i) => first.has(a) || first.set(a, i));
  const words = new Map();
  return (anchor) => {
    const i = first.get(anchor);
    if (i === undefined) return anchor;
    if (!words.has(i)) words.set(i, heads[i].text.replace(/[[\]|#^]/g, ' ').replace(/\s+/g, ' ').trim());
    return words.get(i);
  };
}

// What one note reads again for each of its links, read once in that note (noteFiles) and dropped after it, so a
// doc changed between two notes is read as it is now: each linked doc's headings (headingsOf, by its blocks)
// and the first page each [[name]] names; so links to one doc or name cost one walk of them.
const noteMemo = () => ({ heads: new Map(), byBase: null, byKey: null });
const headingIn = (memo, blocks, anchor) => {
  let at = memo.heads.get(blocks);
  if (at === undefined) memo.heads.set(blocks, (at = headingsOf(blocks)));
  return at(anchor);
};
// wikiMatches(page, pages)[0]?.file: the first page whose file name is `page`, else the first whose title is, case ignored.
const wikiFile = (memo, page, pages) => {
  if (memo.byBase === null) {
    memo.byBase = new Map();
    memo.byKey = new Map();
    for (const p of pages) {
      if (!memo.byBase.has(p.base)) memo.byBase.set(p.base, p);
      for (const k of p.keys) if (!memo.byKey.has(k)) memo.byKey.set(k, p);
    }
  }
  const key = page.trim().toLowerCase();
  return (memo.byBase.get(key) ?? memo.byKey.get(key))?.file;
};
// `f(key)` once per key: a Map of what it gave.
const once = (f) => {
  const got = new Map();
  return (key) => {
    if (!got.has(key)) got.set(key, f(key));
    return got.get(key);
  };
};

// A vault path as an address from a note in `dir`: led by ./ or ../, each part encoded.
const hrefFrom = (dir, to) => {
  const rel = path.posix.relative(dir, to);
  return (rel.startsWith('../') ? rel : `./${rel}`)
    .split('/')
    .map((s) => (s === '.' || s === '..' ? s : enc(s)))
    .join('/');
};

/**
 * One doc's files: its note and each local image or file it shows or links, [[vault path, { data } or { from }]].
 * A link to a doc of the folder goes in as ./<link>.json#Heading, which the obsidian flavour writes as a
 * [[link]]; one whose words carry marks stays a Markdown link, then pointed at the note's .md.
 */
export function noteFiles(site, d, byFile, io) {
  const copy = structuredClone(d.doc);
  const blocks = blocksOf(copy);
  const note = site.notes.get(d.id);
  const files = [];
  const done = new Set();
  const asMd = new Map();
  const memo = noteMemo();
  // Each address's path, file, vault path and note address worked out once in this note, however many links
  // give it: a deep folder's long path is not walked again for each.
  const dir = path.dirname(d.file);
  const resolved = once((to) => path.resolve(dir, to));
  const local = once((to) => {
    const real = fileAt(resolved(to));
    const rel = real === null || site.realFolder === null ? '' : path.relative(site.realFolder, real);
    return inside(rel) ? { real, vault: `attachments/${posix(rel)}` } : null;
  });
  const fromNote = once((to) => hrefFrom(note.dir, to));
  const linkOf = once((id) => `./${site.notes.get(id).link.split('/').map(enc).join('/')}.json`);
  // A local file: copied to attachments/ at its path in the folder; its vault path, or null when it is none.
  const attach = (href, what, at) => {
    const file = local(target(href));
    if (file !== null) return files.push([file.vault, { from: file.real }]), file.vault;
    io.stderr(`${shown(d.name)}: ${what} ${shown(href)} at ${shown(at)} is not a file in the folder; not copied\n`);
    return null;
  };
  for (const img of images(blocks)) {
    if (img.type === 'field-image' || !isRelative(img.src)) continue;
    const vault = attach(img.src, 'image', img.path);
    // A vault path with no ./, the form the flavour writes as ![[attachments/...]].
    if (vault !== null) img.block.src = vault.replaceAll(' ', '%20');
    done.add(img.block.src);
  }
  for (const a of addresses(blocks)) {
    if (!isRelative(a.href) || done.has(a.href)) continue;
    const file = target(a.href);
    if (!/\.json$/i.test(file)) {
      const vault = attach(a.href, 'link', a.path);
      if (vault !== null) for (const set of a.sets) set(fromNote(vault));
      continue;
    }
    const to = byFile.get(resolved(file));
    if (!to) {
      io.stderr(`${shown(d.name)}: link ${shown(a.href)} at ${shown(a.path)} names no doc of the folder; left as written\n`);
      continue;
    }
    const hash = a.href.indexOf('#');
    const heading = hash === -1 ? '' : headingIn(memo, blocksOf(to.doc), decoded(a.href.slice(hash + 1)));
    const tail = heading === '' ? '' : `#${enc(heading)}`;
    const href = `${linkOf(to.id)}${tail}`;
    asMd.set(href, fromNote(site.notes.get(to.id).file) + tail);
    for (const set of a.sets) set(href);
  }
  // A [[wikilink]] to a doc of the folder (file name, else title, case ignored) names its note; [[#heading]] this one.
  for (const w of wikilinks(blocks)) {
    const cut = w.target.indexOf('#');
    const page = (cut < 0 ? w.target : w.target.slice(0, cut)).trim();
    const anchor = cut < 0 ? '' : w.target.slice(cut + 1).trim();
    const to = page === '' ? d : byFile.get(wikiFile(memo, page, site.wikiPages));
    if (!to || (page === '' && anchor === '')) continue;
    const heading = anchor === '' ? '' : headingIn(memo, blocksOf(to.doc), anchor);
    w.set((page === '' ? '' : site.notes.get(to.id).link) + (heading === '' ? '' : `#${heading}`));
  }
  const doc = Array.isArray(copy) ? { blocks: copy } : copy;
  if (typeof doc.title !== 'string' || doc.title.trim() === '') doc.title = titleOf(d.doc, d.file);
  let text = toMarkdown(doc, { flavor: 'obsidian', frontMatter: 'yaml' });
  // Each ](<json>) made ](<md>) in one pass. Neither address holds ] ( or ) (enc writes them as %XX), so each
  // one to swap is a ](…) with none of those inside, no two overlap, and no swap makes or breaks another.
  if (asMd.size) text = text.replace(/\]\(([^()\]]*)\)/g, (m, json) => (asMd.has(json) ? `](${asMd.get(json)})` : m));
  files.push([note.file, { data: text }]);
  return files;
}
