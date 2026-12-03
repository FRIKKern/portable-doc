// SPDX-License-Identifier: Apache-2.0
// `import wiki/ -o folder`: a GitHub or GitLab wiki clone, a git repo of Markdown pages.
//   Home.md (home.md)                 the start page, one doc as every other page
//   any .md page, subfolders too      a doc at the same relative path, Install-Guide.md as Install-Guide.json;
//                                     no title of its own: its file name, hyphens as spaces
//   [[Page Name]], [[words|Page Name]] a link to the page's doc (./Install-Guide.json), the name matched by file
//                                     name, any case, spaces as hyphens, wherever the page sits; else kept
//   [words](Page-Name)                the same, a relative link naming a page without .md
//   _Sidebar.md                       not a page: its links' order is each page's meta.order, and it is the
//                                     index doc (index.json), its links pointing at the docs
//   _Footer.md                        not a page; left out, as the sidebar is, with a wiki_page_left_out notice
// Images and other relative addresses keep their paths, led by ./. Every page draws on its own meter
// (import-work.js), the folder walk, the sidebar and the link rewriting too, so a hostile page is cut with the
// meter's notice. Only real files under the wiki folder are read (no symlink, no dot folder); nothing is fetched.

import fs from 'node:fs';
import path from 'node:path';
import { meterFor } from '@portable-doc/text';
import { isFolder } from './check.js';
import { markdownDoc } from './import-formats.js';
import { withIds } from './import-ids.js';
import { dotRelative } from './import-url.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

const PAGE = /\.(?:md|markdown)$/i;
const LEFT_OUT = /^_(?:sidebar|footer)\.(?:md|markdown)$/i;
const isFile = (at) => fs.lstatSync(at, { throwIfNoEntry: false })?.isFile() === true;
// A page's name as a link names it: Install Guide, install-guide and Install-Guide.md are one page.
const key = (name) => name.replace(PAGE, '').trim().replace(/\s/g, '-').toLowerCase();
const docOf = (page) => page.replace(PAGE, '.json');
/** The link from the doc of page `from` to the doc `to`, both paths with /: ./a.json, ../a.json. */
export const docHref = (from, to) => {
  const rel = path.posix.relative(path.posix.dirname(from), to);
  return rel.startsWith('../') ? rel : `./${rel}`;
};

/** A GitHub or GitLab wiki clone: Home.md and _Sidebar.md (any case) directly in `folder`, as files; false for a folder it cannot read. */
export function isWiki(folder) {
  try {
    return ['Home.md', 'home.md'].some((n) => isFile(path.join(folder, n))) && ['_Sidebar.md', '_sidebar.md'].some((n) => isFile(path.join(folder, n)));
  } catch {
    return false;
  }
}

/** The Markdown files under `folder` as paths with /, sorted; each entry is charged on `meter`, and the walk stops when it runs out. */
export function pagesUnder(folder, meter) {
  const found = [];
  const dirs = [''];
  while (dirs.length && !meter.over) {
    const dir = dirs.pop();
    for (const e of fs.readdirSync(path.join(folder, dir), { withFileTypes: true })) {
      if (!meter.spend(2 + e.name.length)) break;
      const at = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory() && !e.name.startsWith('.')) dirs.push(at);
      else if (e.isFile() && PAGE.test(e.name)) found.push(at);
    }
  }
  return found.sort();
}

/**
 * Rewrite in place each [[wikilink]] and relative link in `doc` that names a page of `byName` as a link to its
 * doc from `from` (the page's path), in document order, each node charged on `meter`. `seen` gets each linked
 * page in that order. Returns the notices: wiki_link_kept for a name no page has, the meter's when it runs out.
 */
export function relinkWiki(doc, from, byName, meter, seen = []) {
  const notices = [];
  const find = (name) => {
    const [, page, frag] = /^([^#]*)(#.*)?$/s.exec(name.trim());
    const to = byName.get(key(page));
    if (to) seen.push(to);
    return to && docHref(from, docOf(to)) + (frag ?? '');
  };
  const stack = [[doc, 'blocks']];
  while (stack.length) {
    const [parent, at] = stack.pop();
    const node = parent[at];
    if (!meter.spend(1)) {
      notices.push({ code: meter.limits.notice, path: '', fix: `links past the import's work budget of ${meter.limits.budget} kept as written` });
      break;
    }
    if (node?.type === 'wikilink') {
      // The Markdown reader takes [[a|b]] as target a, words b; a wiki writes [[words|Page]].
      const words = node.children?.map((c) => c.value ?? '').join('') ?? node.target;
      const piped = words !== node.target;
      const href = find(piped ? words.slice(words.lastIndexOf('|') + 1) : node.target);
      if (href) parent[at] = { type: 'link', href, children: [{ type: 'text', value: piped ? [node.target, ...words.split('|').slice(0, -1)].join('|') : node.target }] };
      else notices.push({ code: 'wiki_link_kept', path: '', fix: `no page named ${node.target}; kept as a wikilink` });
    } else if (node?.type === 'link' && /^\.\/[^:?#]*(?:#.*)?$/s.test(node.href) && (PAGE.test(node.href.split('#')[0]) || !/\.\w+$/.test(node.href.split('#')[0]))) {
      const href = find(path.posix.basename(node.href.split('#')[0]) + node.href.slice(node.href.split('#')[0].length));
      if (href) parent[at] = { ...node, href };
    } else if (node && typeof node === 'object') {
      const keys = Object.keys(node);
      for (let i = keys.length - 1; i >= 0; i--) if (node[keys[i]] && typeof node[keys[i]] === 'object') stack.push([node, keys[i]]);
    }
  }
  return notices;
}

/** One page's Markdown as { doc, notices } on its own meter: relative addresses led by ./, links between pages to their docs. */
export function readWikiPage(text, from, byName, limits, seen = []) {
  const meter = meterFor(limits);
  meter.spend(text.length);
  const { doc, notices } = markdownDoc(dotRelative(text), { limits: meter });
  return { doc, notices: [...notices, ...relinkWiki(doc, from, byName, meter, seen)] };
}

/** Import the wiki clone `folder` into `out`: { docs: [{ file, output, notices }], notices } or { error, output? }. */
export function importWiki(folder, out, { ids = false, limits } = {}) {
  const notices = [];
  let all;
  const meter = meterFor(limits);
  try {
    all = pagesUnder(folder, meter);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  if (meter.over) notices.push({ code: meter.limits.notice, path: '', fix: `pages past the import's work budget of ${meter.limits.budget} left out` });
  const read = (page) => {
    if (fs.statSync(path.join(folder, page)).size > meter.limits.budget) throw new Error(`the page is over the import's work budget of ${meter.limits.budget}`);
    return fs.readFileSync(path.join(folder, page), 'utf8');
  };
  const pages = all.filter((p) => !LEFT_OUT.test(p));
  const indexName = pages.some((p) => key(p) === 'index') ? 'wiki-index.json' : 'index.json';
  for (const p of all) if (LEFT_OUT.test(p)) notices.push({ code: 'wiki_page_left_out', path: p, fix: `the sidebar and footer are the wiki's navigation; the sidebar is ${indexName}, its order each page's meta.order` });
  const byName = new Map();
  for (const p of pages) if (!byName.has(key(path.posix.basename(p)))) byName.set(key(path.posix.basename(p)), p);
  // The sidebar's links in order (else Home, then every page): the index doc, and each page's meta.order.
  const sidebar = all.find((p) => /^_sidebar\./i.test(p));
  const seen = [];
  let index;
  try {
    const home = pages.filter((p) => key(p) === 'home');
    const text = sidebar ? read(sidebar) : [...home, ...pages.filter((p) => key(p) !== 'home')].map((p) => `- [[${path.posix.basename(p).replace(PAGE, '')}]]`).join('\n');
    index = readWikiPage(text, 'index.md', byName, limits, seen);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  const order = new Map([...new Set(seen)].map((p, i) => [p, i + 1]));
  const docs = [];
  const save = (file, doc, said, from) => {
    const target = path.join(out, file);
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (ids) withIds(doc, said);
      fs.writeFileSync(target, jsonText(doc));
    } catch (error) {
      return { error: { kind: 'write', message: `cannot write: ${writeWords(error)}` }, output: shown(target) };
    }
    docs.push({ file: from, output: shown(target), notices: said });
  };
  for (const page of pages) {
    let got;
    try {
      got = readWikiPage(read(page), page, byName, limits);
    } catch (error) {
      notices.push({ code: 'wiki_page_unreadable', path: page, fix: readWords(error) });
      continue;
    }
    const { title = path.posix.basename(page).replace(PAGE, '').replace(/-/g, ' '), meta, ...rest } = got.doc;
    const doc = { title, ...(meta || order.has(page) ? { meta: { ...meta, ...(order.has(page) ? { order: order.get(page) } : {}) } } : {}), ...rest };
    const failed = save(docOf(page), doc, got.notices, page);
    if (failed) return failed;
  }
  return save(indexName, { title: 'Index', ...index.doc }, index.notices, sidebar ?? '') ?? { docs, notices };
}

/** `import wiki/ -o folder [--from github-wiki]`: one doc per page and the index; 0, or 2 when the folder cannot be read or a file written. */
export function runWiki(folder, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a wiki needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a wiki`);
  const inside = path.relative(path.resolve(folder), path.resolve(output));
  if (!inside || (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside))) throw new UsageError('-o cannot be inside the input folder');
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a wiki');
  return printFolderImport(folder, importWiki(folder, output, { ids: opts.ids }), opts, io);
}

/** Print a folder import's { docs, notices } or { error, output? } as runWiki does: 0, or 2 for an error. */
export function printFolderImport(folder, got, opts, io) {
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(folder), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(folder)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(folder), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(path.join(folder, d.file))} -> ${d.output}\n`).join(''));
    const all = [...got.notices.map((n) => ({ ...n, file: n.path, path: '' })), ...got.docs.flatMap((d) => d.notices.map((n) => ({ ...n, file: d.file })))];
    const lines = all.map((n) => `${shown(folder)}:${n.file}${n.line ? `:${n.line}` : ''}: ${n.code}${n.path ? ` at ${n.path}` : ''}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
