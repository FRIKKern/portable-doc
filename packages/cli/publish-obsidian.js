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
import { wikiMatches, wikilinks } from './wikilinks.js';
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
  const notes = new Map();
  for (const d of docs) {
    const dir = d.id.split('/').slice(0, -1).map((s) => noteName(s) || '_').join('/');
    const base = noteName(d.title) || noteName(d.id.split('/').pop()) || 'Untitled';
    let name = base;
    for (let n = 2; taken.has(`${dir}/${name}`.toLowerCase()); n++) name = `${base} ${n}`;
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
  const heads = outline(blocks);
  const i = anchors(heads).indexOf(anchor);
  return i < 0 ? anchor : heads[i].text.replace(/[[\]|#^]/g, ' ').replace(/\s+/g, ' ').trim();
}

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
  // A local file: copied to attachments/ at its path in the folder; its vault path, or null when it is none.
  const attach = (href, what, at) => {
    const real = fileAt(path.resolve(path.dirname(d.file), target(href)));
    const rel = real === null || site.realFolder === null ? '' : path.relative(site.realFolder, real);
    if (inside(rel)) return files.push([`attachments/${posix(rel)}`, { from: real }]), `attachments/${posix(rel)}`;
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
    if (!/\.json$/i.test(target(a.href))) {
      const vault = attach(a.href, 'link', a.path);
      if (vault !== null) for (const set of a.sets) set(hrefFrom(note.dir, vault));
      continue;
    }
    const to = byFile.get(path.resolve(path.dirname(d.file), target(a.href)));
    if (!to) {
      io.stderr(`${shown(d.name)}: link ${shown(a.href)} at ${shown(a.path)} names no doc of the folder; left as written\n`);
      continue;
    }
    const hash = a.href.indexOf('#');
    const heading = hash === -1 ? '' : headingAt(blocksOf(to.doc), decoded(a.href.slice(hash + 1)));
    const tail = heading === '' ? '' : `#${enc(heading)}`;
    const href = `./${site.notes.get(to.id).link.split('/').map(enc).join('/')}.json${tail}`;
    asMd.set(href, hrefFrom(note.dir, site.notes.get(to.id).file) + tail);
    for (const set of a.sets) set(href);
  }
  // A [[wikilink]] to a doc of the folder (file name, else title, case ignored) names its note; [[#heading]] this one.
  for (const w of wikilinks(blocks)) {
    const cut = w.target.indexOf('#');
    const page = (cut < 0 ? w.target : w.target.slice(0, cut)).trim();
    const anchor = cut < 0 ? '' : w.target.slice(cut + 1).trim();
    const to = page === '' ? d : byFile.get(wikiMatches(page, site.wikiPages)[0]?.file);
    if (!to || (page === '' && anchor === '')) continue;
    const heading = anchor === '' ? '' : headingAt(blocksOf(to.doc), anchor);
    w.set((page === '' ? '' : site.notes.get(to.id).link) + (heading === '' ? '' : `#${heading}`));
  }
  const doc = Array.isArray(copy) ? { blocks: copy } : copy;
  if (typeof doc.title !== 'string' || doc.title.trim() === '') doc.title = titleOf(d.doc, d.file);
  let text = toMarkdown(doc, { flavor: 'obsidian', frontMatter: 'yaml' });
  for (const [json, md] of asMd) text = text.split(`](${json})`).join(`](${md})`);
  files.push([note.file, { data: text }]);
  return files;
}
