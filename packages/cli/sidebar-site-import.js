// SPDX-License-Identifier: Apache-2.0
// `import site/ -o folder`: a Docsify or VuePress docs site, a folder of Markdown pages with its own navigation.
//   Docsify     index.html setting window.$docsify, and _sidebar.md, at the folder's top
//   VuePress    .vuepress/config.js, .ts or .mjs at the folder's top, or under its docs/ (then docs/ is the site)
//   any .md page                a doc at the same relative path (guide/intro.md as guide/intro.json); README.md
//                               is its folder's home, the doc that / and guide/ name
//   links between pages         /guide/intro, guide/intro.md, #/guide/intro and ../a.html to the page's doc, #part kept
//   the sidebar                 _sidebar.md's links in order, or VuePress's sidebar when it is a JSON-like literal
//                               (strings, [path, title] pairs, { link or path, children }): meta.order and index.json
//   _sidebar.md, _navbar.md and _coverpage.md   no docs (site_page_left_out)
//   ::: tip, warning and danger callouts, as the Markdown import reads them
// The config is read as text and never run: a sidebar that is no literal (a call, a variable, 'auto') gives the
// folder order, README first, with a site_sidebar_unread notice. The folder walk, the config, every page and the
// link rewriting draw on the import work meter (import-work.js). Only real files under the folder are read (no
// symlink, no dot folder but .vuepress's config); nothing is fetched.

import fs from 'node:fs';
import path from 'node:path';
import { meterFor } from '@portable-doc/text';
import { isFolder } from './check.js';
import { docHref, pagesUnder } from './github-wiki-import.js';
import { fileInside, textInside } from './import-file.js';
import { markdownDoc } from './import-kit.js';
import { withIds } from './import-ids.js';
import { dotRelative } from './import-url.js';
import { UsageError, jsonText, readWords, writeWords } from './shared.js';
import { shown } from './words.js';

const PAGE = /\.(?:md|markdown)$/i;
const NAV = /(?:^|\/)_(?:sidebar|navbar|coverpage)\.md$/i;
const HTML_MOST = 1_000_000;
const lstat = (at) => fs.lstatSync(at, { throwIfNoEntry: false });
const isFile = (at) => lstat(at)?.isFile() === true;
const isDir = (at) => lstat(at)?.isDirectory() === true;
const docOf = (page) => page.replace(PAGE, '.json');
// One token of a JSON-like literal: space, a comment, a string, punctuation, a word (a key, true, false, null),
// a number, else one other character, which ends the literal.
const TOKEN = /\s+|\/\/[^\n]*|\/\*[^]*?\*\/|"(?:[^"\\\n]|\\.)*"|'[^'\\\n]*'|[[\]{},:]|[A-Za-z_$][\w$]*|-?\d+(?:\.\d+)?|[^]/y;
const KEY = /\s*:/y;

/** The site in `folder`: { kind: 'docsify' | 'vuepress', root, config? }, or undefined (a folder it cannot read too). */
export function siteOf(folder) {
  try {
    const html = () => fileInside(fs.realpathSync(folder), 'index.html', HTML_MOST, { link: false })?.data?.toString('utf8') ?? '';
    if (isFile(path.join(folder, '_sidebar.md')) && html().includes('window.$docsify')) return { kind: 'docsify', root: folder };
    for (const root of [folder, path.join(folder, 'docs')]) {
      const config = isDir(root) && isDir(path.join(root, '.vuepress')) && ['config.js', 'config.ts', 'config.mjs'].map((n) => path.join(root, '.vuepress', n)).find(isFile);
      if (config) return { kind: 'vuepress', root, config };
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/** A Docsify or VuePress site folder. */
export const isSidebarSite = (folder) => siteOf(folder) !== undefined;

/** The page of the Set `pages` that `href`, written in page `from`, names, as Docsify and VuePress route it: { page, frag }, or undefined. */
export function pageOf(href, from, pages) {
  const m = /^(?:#(?=\/))?([^?#]*)(?:\?[^#]*)?(#.*)?$/s.exec(href);
  if (!m || !m[1] || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return undefined;
  let p;
  try {
    p = decodeURI(m[1]);
  } catch {
    return undefined;
  }
  for (const base of p.startsWith('/') ? [''] : [path.posix.dirname(from), '']) {
    const at = path.posix.normalize(`${base}/${p}`).replace(/^(?:\.?\/)+/, '');
    const stem = at.replace(/\.html$/i, '');
    const tries = at === '' || at.endsWith('/') ? [`${at}README.md`, `${at}index.md`] : [at, `${stem}.md`, `${stem}/README.md`];
    const page = tries.find((t) => pages.has(t));
    if (page) return { page, frag: m[2] ?? '' };
  }
  return undefined;
}

/** Rewrite in place each link in `doc` naming a page as a link to its doc from `from`, each node charged on `meter`; `seen` gets each linked page in order. */
export function relinkSite(doc, from, pages, meter, seen = []) {
  const stack = [[doc, 'blocks']];
  while (stack.length) {
    const [parent, at] = stack.pop();
    const node = parent[at];
    if (!meter.spend(1)) return [{ code: meter.limits.notice, path: '', fix: `links past the import's work budget of ${meter.limits.budget} kept as written` }];
    const to = node?.type === 'link' && typeof node.href === 'string' ? pageOf(node.href, from, pages) : undefined;
    if (to) {
      seen.push(to.page);
      parent[at] = { ...node, href: docHref(from, docOf(to.page)) + to.frag };
    } else if (node && typeof node === 'object') {
      const keys = Object.keys(node);
      for (let i = keys.length - 1; i >= 0; i--) if (node[keys[i]] && typeof node[keys[i]] === 'object') stack.push([node, keys[i]]);
    }
  }
  return [];
}

/** One page's Markdown as { doc, notices } on its own meter: relative addresses led by ./, links between pages to their docs. */
export function readSitePage(text, from, pages, limits, seen = []) {
  const meter = meterFor(limits);
  meter.spend(text.length);
  const { doc, notices } = markdownDoc(dotRelative(text), { limits: meter });
  return { doc, notices: [...notices, ...relinkSite(doc, from, pages, meter, seen)] };
}

/**
 * VuePress's sidebar from its config's text, which is never run: the paths it lists in order when `sidebar:`
 * holds a JSON-like literal (an array, or an object of route to array), else undefined. Every token and item is
 * charged on `meter`; one past it gives undefined too.
 */
export function sidebarOf(text, meter) {
  const start = /\bsidebar\s*:\s*(?=[[{])/.exec(text);
  if (!start) return undefined;
  TOKEN.lastIndex = start.index + start[0].length;
  const parts = [];
  let open = 0;
  do {
    const tok = TOKEN.exec(text)?.[0];
    if (tok === undefined || !meter.spend(tok.length)) return undefined;
    KEY.lastIndex = TOKEN.lastIndex;
    if (/^(?:\s|\/[/*])/.test(tok)) continue;
    let part = tok;
    if (tok === '[' || tok === '{') open += 1;
    else if (tok === ']' || tok === '}') {
      open -= 1;
      if (parts.at(-1) === ',') parts.pop(); // a trailing comma, which JSON has not
    } else if (tok[0] === "'" && tok.length > 1) part = JSON.stringify(tok.slice(1, -1));
    else if (/^[A-Za-z_$]/.test(tok) && !/^(?:true|false|null)$/.test(tok)) {
      if (!KEY.test(text)) return undefined; // a variable or a call: no literal
      part = JSON.stringify(tok);
    } else if (!/^["\d-]|^[,:]$|^(?:true|false|null)$/.test(tok)) return undefined;
    parts.push(part);
  } while (open > 0);
  let value;
  try {
    value = JSON.parse(parts.join(''));
  } catch {
    return undefined;
  }
  const paths = [];
  const items = [];
  const list = (xs) => {
    if (Array.isArray(xs) && meter.spend(xs.length)) for (let i = xs.length - 1; i >= 0; i--) items.push(xs[i]);
  };
  const lists = Array.isArray(value) ? [value] : Object.values(value);
  for (let i = lists.length - 1; i >= 0; i--) list(lists[i]);
  while (items.length && meter.spend(1)) {
    const item = items.pop();
    if (typeof item === 'string') paths.push(item);
    else if (Array.isArray(item) && typeof item[0] === 'string') paths.push(item[0]);
    else if (item && typeof item === 'object') {
      const at = [item.link, item.path].find((v) => typeof v === 'string');
      if (at !== undefined) paths.push(at);
      list(item.children);
    }
  }
  return paths;
}

// A page's title when it has none of its own: its file name, hyphens as spaces; a README its folder's name, Home at the top.
function titleOf(page) {
  const name = path.posix.basename(page).replace(PAGE, '');
  const dir = path.posix.dirname(page);
  return (/^readme$/i.test(name) ? (dir === '.' ? 'Home' : path.posix.basename(dir)) : name).replace(/-/g, ' ');
}
// The pages as a Markdown list of links from the site's top, each named by its title.
const listOf = (pages) => pages.map((p) => `- [${titleOf(p).replace(/[\\`*_[\]<>!&]/g, '\\$&')}](${encodeURI(`/${p}`).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'))})`).join('\n');

/** Import the site in `folder` into `out`: { root, docs: [{ file, output, notices }], notices }, each file under the site's root, or { error, output? }. */
export function importSite(folder, out, { ids = false, limits, onRead } = {}) {
  const site = siteOf(folder);
  if (!site) return { error: { kind: 'read', message: 'no Docsify or VuePress site here' } };
  const notices = [];
  const meter = meterFor(limits);
  let all;
  try {
    all = pagesUnder(site.root, meter);
  } catch (error) {
    return { error: { kind: 'read', message: readWords(error) } };
  }
  if (meter.over) notices.push({ code: meter.limits.notice, path: '', fix: `pages past the import's work budget of ${meter.limits.budget} left out` });
  // Each page, _sidebar.md and the config through fileInside (import-file.js): the site's own regular file, one name, no FIFO.
  let root;
  const read = (file) => textInside((root ??= fs.realpathSync(site.root)), file, meter.limits.budget);
  const pages = all.filter((p) => !NAV.test(p));
  // A Docsify site is told by its index.html, which holds no words of its own.
  for (const p of site.kind === 'docsify' ? [...all, 'index.html'] : all) onRead?.(path.relative(folder, path.join(site.root, p)));
  const known = new Set(pages);
  const indexName = pages.some((p) => docOf(p) === 'index.json') ? 'site-index.json' : 'index.json';
  for (const p of all) if (NAV.test(p)) notices.push({ code: 'site_page_left_out', path: p, fix: `the site's navigation; the sidebar is ${indexName}, its order each page's meta.order` });
  const config = site.config && path.relative(site.root, site.config).split(path.sep).join('/');
  // The sidebar's links in order (else README, then every page): the index doc, and each page's meta.order.
  const seen = [];
  let index;
  try {
    let text;
    if (site.kind === 'docsify') text = read('_sidebar.md');
    else {
      const listed = sidebarOf(read(config), meter)?.map((p) => pageOf(p, 'README.md', known)?.page).filter(Boolean);
      const home = pages.filter((p) => /^readme\.md$/i.test(p));
      if (!listed) notices.push({ code: 'site_sidebar_unread', path: config, fix: 'its sidebar is no JSON-like literal, and the config is never run; the pages are in folder order' });
      text = listOf(listed ? [...new Set(listed)] : [...home, ...pages.filter((p) => !home.includes(p))]);
    }
    index = readSitePage(text, 'index.md', known, limits, seen);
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
      got = readSitePage(read(page), page, known, limits);
    } catch (error) {
      notices.push({ code: 'site_page_unreadable', path: page, fix: readWords(error) });
      continue;
    }
    const { title = titleOf(page), meta, ...rest } = got.doc;
    const doc = { title, ...(meta || order.has(page) ? { meta: { ...meta, ...(order.has(page) ? { order: order.get(page) } : {}) } } : {}), ...rest };
    const failed = save(docOf(page), doc, got.notices, page);
    if (failed) return failed;
  }
  return save(indexName, { title: 'Index', ...index.doc }, index.notices, site.kind === 'docsify' ? '_sidebar.md' : config) ?? { root: site.root, docs, notices };
}

/** `import site/ -o folder`: one doc per page and the index; 0, or 2 when the folder cannot be read or a file written. */
export function runSidebarSite(folder, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a Docsify or VuePress site needs -o naming a folder');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a Docsify or VuePress site`);
  const inside = path.relative(path.resolve(folder), path.resolve(output));
  if (!inside || (inside !== '..' && !inside.startsWith(`..${path.sep}`) && !path.isAbsolute(inside))) throw new UsageError('-o cannot be inside the input folder');
  if (fs.existsSync(output) && !isFolder(output)) throw new UsageError('-o must name a folder when importing a site');
  const got = importSite(folder, output, { ids: opts.ids, onRead: io.onRead });
  if (got.error) {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(folder), ...(got.output ? { output: got.output } : {}), error: got.error }));
    else io.stderr(`${got.output ?? shown(folder)}: ${got.error.message}\n`);
    return 2;
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(got.root), files: got.docs, notices: got.notices }));
  else {
    io.stdout(got.docs.map((d) => `${shown(path.join(got.root, d.file))} -> ${d.output}\n`).join(''));
    const all = [...got.notices.map((n) => ({ ...n, file: n.path, path: '' })), ...got.docs.flatMap((d) => d.notices.map((n) => ({ ...n, file: d.file })))];
    const lines = all.map((n) => `${shown(got.root)}:${n.file}${n.line ? `:${n.line}` : ''}: ${n.code}${n.path ? ` at ${n.path}` : ''}${n.fix ? `: ${n.fix}` : ''}\n`);
    if (lines.length) io.stderr(lines.join(''));
  }
  return 0;
}
