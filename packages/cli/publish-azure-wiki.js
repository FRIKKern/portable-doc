// SPDX-License-Identifier: Apache-2.0
// publish --to azure-devops-wiki: a folder of docs as an Azure DevOps wiki's Git tree: <Folder>/<Page-Name>.md pages
// named as the wiki names them, a .order per folder in reading order, a contents block as [[_TOC_]], a diagram as a
// ::: mermaid block, local images under /.attachments and links to a doc as /Folder/Page-Name#anchor.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { toMarkdown } from '@portable-doc/text';
import { eachBlock } from './block-walk.js';
import { images } from './commands/images.js';
import { decoded, isRelative, addresses, target } from './link-list.js';
import { headingAt } from './publish-obsidian.js';
import { shown } from './words.js';

/** The most an attachment may weigh; a bigger file is not copied. */
export const MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024;

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const posix = (rel) => rel.split(path.sep).join('/');
const inside = (rel) => rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
const hex = (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`;

/**
 * A title as the wiki names its page file: no / \ # or control character (a title cannot hold them), no leading
 * dot, % and the characters the wiki encodes (: < > * ? | - ") as %XX, then each run of spaces one hyphen.
 */
export const wikiName = (title) =>
  title
    .replace(/[\\/#\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+\s*/, '')
    .replace(/[%:<>*?|"-]/g, hex)
    .replace(/ /g, '-');

/**
 * Each doc's page by id, docs [{ id, title }] in reading order: { dir, name, file: <dir>/<Name>.md, href: /<dir>/<Name> }.
 * A folder keeps its name as a wiki name; a page its title's (else its file's), -2, -3 on a clash in its folder, case ignored.
 */
export function wikiPagesOf(docs) {
  const taken = new Set();
  const pages = new Map();
  for (const d of docs) {
    const dir = d.id.split('/').slice(0, -1).map((s) => wikiName(s) || '_').join('/');
    const base = wikiName(d.title) || wikiName(d.id.split('/').pop()) || 'Page';
    let name = base;
    for (let n = 2; taken.has(`${dir}/${name}`.toLowerCase()); n++) name = `${base}-${n}`;
    taken.add(`${dir}/${name}`.toLowerCase());
    const at = dir === '' ? name : `${dir}/${name}`;
    pages.set(d.id, { dir, name, file: `${at}.md`, href: `/${at}` });
  }
  return pages;
}

/** Each folder's .order, [[path, { data }]]: its pages and subfolders, one name a line, in the order they first come; a page that shares a subfolder's name is its parent page, listed once. */
export function orderFiles(pages) {
  const lists = new Map();
  const add = (dir, name) => {
    const list = lists.get(dir) ?? lists.set(dir, []).get(dir);
    if (!list.some((n) => n.toLowerCase() === name.toLowerCase())) list.push(name);
  };
  for (const { dir, name } of pages.values()) {
    const parts = dir === '' ? [] : dir.split('/');
    parts.forEach((part, i) => add(parts.slice(0, i).join('/'), part));
    add(dir, name);
  }
  return [...lists].map(([dir, names]) => [dir === '' ? '.order' : `${dir}/.order`, { data: `${names.join('\n')}\n` }]);
}

/** A heading's words as the wiki's anchor: lowercased, each run of spaces a hyphen, no other mark but - and _. */
const wikiAnchor = (words) => words.toLowerCase().trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '');

// A local file inside the folder, real path and under the cap: its real path, else why not.
function attachable(site, at) {
  let real;
  try {
    real = fs.realpathSync(at);
  } catch {
    return { why: 'is not a file in the folder' };
  }
  const rel = site.realFolder === null ? '' : path.relative(site.realFolder, real);
  const stat = inside(rel) ? fs.statSync(real) : null;
  if (stat === null || !stat.isFile()) return { why: 'is not a file in the folder' };
  if (stat.size > MAX_ATTACHMENT_BYTES) return { why: `is over ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB` };
  return { real, rel: posix(rel) };
}

/**
 * One doc's files: its page and each local image it shows, [[wiki path, { data } or { from }]]. The page is the
 * GitHub-flavoured Markdown writer's, its words escaped by it; a contents block and a diagram go in as a token
 * no doc text can hold and come out as [[_TOC_]] and ::: mermaid.
 */
export function azureWikiFiles(site, d, byFile, io) {
  const copy = structuredClone(d.doc);
  const blocks = blocksOf(copy);
  const files = [];
  const token = `azurewiki${crypto.createHash('sha256').update(JSON.stringify(d.doc)).digest('hex').slice(0, 16)}x`;
  const diagrams = [];
  eachBlock(blocks, (b) => {
    if (b.type === 'toc') {
      for (const k of Object.keys(b)) delete b[k];
      Object.assign(b, { type: 'paragraph', content: [{ type: 'text', value: `${token}toc` }] });
    } else if (b.type === 'diagram') {
      diagrams.push(typeof b.source === 'string' ? b.source : '');
      b.source = `${token}${diagrams.length - 1}`;
    }
  });
  for (const img of images(blocks)) {
    if (img.type === 'field-image' || !isRelative(img.src)) continue;
    const got = attachable(site, path.resolve(path.dirname(d.file), target(img.src)));
    if (got.why) {
      io.stderr(`${shown(d.name)}: image ${shown(img.src)} at ${shown(img.path)} ${got.why}; not copied\n`);
      continue;
    }
    files.push([`.attachments/${got.rel}`, { from: got.real }]);
    img.block.src = `/.attachments/${got.rel.split('/').map(encodeURIComponent).join('/')}`;
  }
  for (const a of addresses(blocks)) {
    if (!isRelative(a.href) || !/\.json$/i.test(target(a.href))) continue;
    const to = byFile.get(path.resolve(path.dirname(d.file), target(a.href)));
    if (!to) {
      io.stderr(`${shown(d.name)}: link ${shown(a.href)} at ${shown(a.path)} names no doc of the folder; left as written\n`);
      continue;
    }
    const hash = a.href.indexOf('#');
    const heading = hash === -1 ? '' : wikiAnchor(headingAt(blocksOf(to.doc), decoded(a.href.slice(hash + 1))));
    for (const set of a.sets) set(site.pages.get(to.id).href + (heading === '' ? '' : `#${heading}`));
  }
  // ```mermaid around the token, at any depth (`p` each later line's lead), as ::: mermaid ... :::; a source
  // line opening with ::: would close the block, so it gets a space before it.
  const text = toMarkdown(copy)
    .replace(new RegExp(`\`{3,}mermaid\\n(.*)${token}(\\d+)\\n.*\`{3,}`, 'g'), (m, p, n) => {
      const lines = diagrams[Number(n)].replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
      return ['::: mermaid', ...lines.map((l) => p + (/^\s*:::/.test(l) ? ` ${l}` : l)), `${p}:::`].join('\n');
    })
    .replaceAll(`${token}toc`, '[[_TOC_]]');
  files.push([site.pages.get(d.id).file, { data: text }]);
  return files;
}
