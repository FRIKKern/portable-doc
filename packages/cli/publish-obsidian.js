// SPDX-License-Identifier: Apache-2.0
// publish --to obsidian: each doc's note in an Obsidian vault, named by its title, [[wikilinks]] between
// notes, attachments in one folder and a .obsidian/app.json that keeps new links as wikilinks there.

import { anchors } from './anchors.js';
import { eachBlock } from './block-walk.js';
import { outline } from './doc-anchors.js';

/** The vault's folder for images and files the notes link to; app.json names it. */
export const ATTACHMENTS = 'attachments';

/** .obsidian/app.json: new links written as [[wikilinks]], new attachments put in the attachments folder. */
export const appJson = () => `${JSON.stringify({ useMarkdownLinks: false, newLinkFormat: 'shortest', attachmentFolderPath: ATTACHMENTS }, null, 2)}\n`;

/** A title as a note's file name: no character Obsidian refuses in one (\ / : * ? " < > | # ^ [ ]), spaces as one. */
export const noteName = (title) =>
  title
    .replace(/[\\/:*?"<>|#^[\]\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+\s*/, '');

/**
 * Each doc's note by id, docs [{ id, title }] in order: { file, link }. The note sits at the doc's folder as
 * <Title>.md (-2, -3 for a clash there, case ignored); `link` is what a [[wikilink]] names it by, its name, or its
 * path in the vault when another note shares that name, so two docs with one title get distinct links.
 */
export function noteNames(docs) {
  const taken = new Set();
  const named = [];
  for (const d of docs) {
    const dir = d.id.slice(0, d.id.lastIndexOf('/') + 1);
    const base = noteName(d.title) || noteName(d.id.slice(dir.length)) || 'Untitled';
    let name = base;
    for (let n = 2; taken.has(`${dir}${name}`.toLowerCase()); n++) name = `${base}-${n}`;
    taken.add(`${dir}${name}`.toLowerCase());
    named.push([d.id, dir, name]);
  }
  const count = new Map();
  for (const [, , name] of named) count.set(name.toLowerCase(), (count.get(name.toLowerCase()) ?? 0) + 1);
  return new Map(named.map(([id, dir, name]) => [id, { file: `${dir}${name}.md`, link: count.get(name.toLowerCase()) > 1 ? `${dir}${name}` : name }]));
}

// Heading words as Obsidian matches them in [[Note#Heading]]: [ ] | # ^ and line breaks read as spaces.
const headingWords = (text) => text.replace(/[[\]|#^\r\n]/g, ' ').replace(/\s+/g, ' ').trim();
const BLOCK_ID = /^[A-Za-z0-9-]+$/;

/**
 * The subpath an #anchor of `blocks` is in Obsidian: #Heading words for a heading's anchor, #^id for another
 * block's id (which the note then writes as ^id), else ''; `block` is that id, or null.
 */
export function subpathOf(blocks, anchor) {
  if (anchor === '') return { sub: '', block: null };
  const heads = outline(blocks);
  const at = anchors(heads).indexOf(anchor);
  if (at !== -1) return { sub: `#${headingWords(heads[at].text)}`, block: null };
  let found = false;
  eachBlock(blocks, (b) => void (b.id === anchor && (found = true)));
  return found && BLOCK_ID.test(anchor) ? { sub: `#^${anchor}`, block: anchor } : { sub: '', block: null };
}

// Words as the Markdown writer escapes them: no mark, code span or bracket a [[link]] would show as typed.
const PLAIN = /^(?:[^\\[\]|*`~<\r\n]|\\[!-/:-@[-`{-~])+$/;
const unescape = (md) => md.replace(/\\([!-/:-@[-`{-~])/g, '$1');
const regex = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
// A Markdown link Obsidian follows: the note's path in the vault, spaces and the rest encoded.
const hrefOf = (t) => encodeURI(t.file) + (t.sub ? `#${encodeURIComponent(t.sub.slice(1))}` : '');

/**
 * Markdown `md` with each [words](<sentinel><n>) as its wikilink to targets[n], { link, sub, file }: [[link#sub]]
 * when the words are those, else [[link#sub|words]]. Words with marks or brackets, or an alias in a table row
 * (its | would end the cell), stay a Markdown link to the note; any other use of the sentinel is that address.
 */
export function obsidianLinks(md, sentinel, targets) {
  const at = regex(sentinel);
  return md
    .replace(new RegExp(`\\[((?:[^[\\]\\\\\\n]|\\\\.)*)\\]\\(<?${at}(\\d+)>?\\)`, 'g'), (m, words, n, i, all) => {
      const t = targets[Number(n)];
      const full = t.link + t.sub;
      const w = unescape(words);
      const plain = PLAIN.test(words) && !/[[\]|]/.test(w) && w.trim() === w;
      if (plain && w === full) return `[[${full}]]`;
      if (plain && all[all.lastIndexOf('\n', i) + 1] !== '|') return `[[${full}|${w}]]`;
      return `[${words}](${hrefOf(t)})`;
    })
    .replace(new RegExp(`${at}(\\d+)`, 'g'), (m, n) => hrefOf(targets[Number(n)]));
}
