// SPDX-License-Identifier: Apache-2.0
// `portable-doc publish`: a folder of docs as a MkDocs or Docusaurus site source, an Antora component, a GitHub wiki, a Hugo content tree or a Docsify site, pages, images and the nav file.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { toAsciiDoc, toMarkdown } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { anchors } from '../anchors.js';
import { eachBlock, isHeading } from '../block-walk.js';
import { outline } from '../doc-anchors.js';
import { UsageError, errorLine, moreLine, parseArgs, readWords, writeWords } from '../shared.js';
import { isFolder, jsonFiles } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { addresses } from '../link-list.js';
import { titleOf } from '../outline-folder.js';
import { shown } from '../words.js';
import { images } from './images.js';
import { homeOf, pageNames, sidebar, wikiLinks } from '../publish-wiki.js';
import { bundleDir, hugoFront, hugoPage, hugoWeights, refUnsafe } from '../publish-hugo.js';
import { docsifyHref, docsifyHtml, docsifyPage, docsifySidebar } from '../publish-docsify.js';
import { wikiMatches, wikiPages } from '../wikilinks.js';
import { isRelative, target } from './links.js';

export const order = 3.25;
export const synopsis = '<folder> --to <mkdocs, docusaurus, antora, github-wiki, hugo or docsify> -o <folder>';
export const summary = "write a folder of docs as a MkDocs, Docusaurus or Antora site source, a GitHub wiki, a Hugo content tree or a Docsify site: pages, images and the nav from the folder's outline";
export const usage = `Usage: portable-doc publish <folder> --to mkdocs -o <folder> [--force] [--dry-run]
       portable-doc publish <folder> --to docusaurus -o <folder> [--force] [--dry-run]
       portable-doc publish <folder> --to antora -o <folder> [--name <name>] [--version <version>] [--force] [--dry-run]
       portable-doc publish <folder> --to github-wiki -o <folder> [--force] [--dry-run]
       portable-doc publish <folder> --to hugo -o <folder> [--bundles] [--menu] [--force] [--dry-run]
       portable-doc publish <folder> --to docsify -o <folder> [--name <name>] [--docsify-ids] [--force] [--dry-run]

Each .json doc under the folder, in file-name order, becomes docs/<name>.md at the same path in the site folder
(antora: modules/ROOT/pages/<name>.adoc, written by render's AsciiDoc writer; github-wiki: <Page-Name>.md, see below;
hugo: content/<name>.md, a folder's index doc as its _index.md; docsify: <name>.md, a folder's index doc as its README.md).
  --to <mkdocs|docusaurus|antora|github-wiki|hugo|docsify>  mkdocs: MkDocs Material admonitions, and nav: in mkdocs.yml (its other keys kept);
                            docusaurus: :::note admonitions, and sidebars.js with one category per folder;
                            antora: modules/ROOT/nav.adoc of nested * xref: lines, and antora.yml (its other keys kept);
                            github-wiki: one page per doc at the folder's top, named as the wiki names pages (its title,
                            spaces as hyphens, -2 on a clash), the folder's index (else first) doc as Home.md, with
                            GitHub alerts, and _Sidebar.md of nested [[links]] in outline order. Nothing is pushed;
                            hugo: render --flavor hugo's shortcodes, +++ front matter with the title, the doc's
                            meta (date, draft, tags) and a weight in outline order, and each local image under static/;
                            docsify: GitHub alerts and front matter with the title, _sidebar.md of nested links in
                            outline order, and index.html loading a pinned Docsify (written only when absent, or --force).
  --bundles                 hugo: each page as a bundle, <name>/index.md, its images beside it
  --menu                    hugo: each page at the top of content/ in the main menu (menus = "main")
  --name <name>             antora: the component name (default: the folder's name, lowercased);
                            docsify: the site's name (default: the folder's name)
  --docsify-ids             docsify: a link to a heading as page.md?id=anchor, the form Docsify scrolls to (default #anchor)
  --version <version>       antora: the component version (default ~, a versionless component)
  -o, --output <folder>     the site folder to write
  --force                   overwrite a file publish did not write, or one changed since it wrote it
  --dry-run                 list each file it would write; write nothing
A link to a doc of the folder points at its page (mkdocs: ./page.md#anchor; docusaurus: the doc id;
antora: xref:page.adoc#anchor[words]), and each local image a doc shows is copied beside its page
(antora: to modules/ROOT/images/, its image:: target set to match; github-wiki: to images/, its src set to match;
a link or [[wikilink]] to a doc of the folder is [[Page Name]], [[words|Page Name]] or [[Page Name#anchor]];
hugo: a link to a doc of the folder is {{< ref "/page.md#anchor" >}}; docsify: /page.md#anchor from the site's top). At most 10,000 docs; nothing outside the folder is read.
Exit: 0 written (or listed), 1 a doc is invalid or a file publish did not write is in the way,
2 usage error, unreadable folder or doc, or an output that cannot be written.`;

export const flags = { '--to': 'to=', '--output': 'output=', '-o': 'output=', '--name': 'name=', '--version': 'version=', '--bundles': 'bundles', '--menu': 'menu', '--docsify-ids': 'docsifyIds', '--force': 'force', '--dry-run': 'dryRun' };
export const MAX_DOCS = 10000;
const SITES = ['mkdocs', 'docusaurus', 'antora', 'github-wiki', 'hugo', 'docsify'];
// What publish wrote last time, each file's sha-256, so a hand edit is never overwritten.
const RECORD = '.portable-doc-publish';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const posix = (rel) => rel.split(path.sep).join('/');
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const inside = (rel) => rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
const decoded = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
const realOf = (at) => {
  try {
    return fs.realpathSync(at);
  } catch {
    return null;
  }
};

/** The address a site page uses for `to` (a doc id: its path less .json) from page `from`: page.md for mkdocs, the doc id for docusaurus. */
export function pageHref(site, from, to) {
  const rel = path.posix.relative(path.posix.dirname(from), to);
  // A bare a/b.md would read as no address at all to the Markdown writer, so a link down or across starts ./.
  const href = (rel.startsWith('../') ? rel : `./${rel}`) + (site === 'mkdocs' ? '.md' : '');
  return href.split('/').map(encodeURIComponent).join('/');
}

// The pages as a tree in outline order: [{ id, title }] for a page, [{ folder, items }] for a folder.
function navTree(pages) {
  const root = [];
  for (const p of pages) {
    let items = root;
    for (const folder of p.id.split('/').slice(0, -1)) {
      let node = items.find((n) => n.folder === folder);
      if (!node) items.push((node = { folder, items: [] }));
      items = node.items;
    }
    items.push(p);
  }
  return root;
}

const q = JSON.stringify; // a JSON string is a YAML double-quoted scalar too
const yamlNav = (items, pad) => items.map((n) => (n.folder === undefined ? `${pad}- ${q(n.title)}: ${q(`${n.id}.md`)}\n` : `${pad}- ${q(n.folder)}:\n${yamlNav(n.items, `${pad}    `)}`)).join('');
const sidebarItems = (items) => items.map((n) => (n.folder === undefined ? { type: 'doc', id: n.id, label: n.title } : { type: 'category', label: n.folder, items: sidebarItems(n.items) }));

/** mkdocs.yml with its top-level nav: replaced by `nav` (other keys kept as written); a new one names the site `name`. */
export function mkdocsYml(old, nav, name) {
  if (old === null) return `site_name: ${q(name)}\n${nav}`;
  const kept = [];
  let inNav = false;
  for (const line of old.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^nav\s*:/.test(line)) inNav = true;
    else if (inNav && /^[^\s#-]/.test(line)) inNav = false;
    if (!inNav) kept.push(line);
  }
  return `${kept.join('\n').replace(/\n*$/, '\n')}${nav}`;
}

// Antora: a page's path under modules/ROOT/pages, nav words and a macro target as AsciiDoc reads them.
const adocMacro = (s) => s.replace(/[\s[\]{}]/g, (c) => encodeURIComponent(c));
const adocWords = (s) => s.replace(/\s+/g, ' ').trim().replace(/\]/g, '\\]');
const yamlWord = (s) => (/^[a-z][\w.-]*$/i.test(s) && !/^(?:true|false|null|yes|no|on|off|y|n)$/i.test(s) ? s : q(s));
const adocNav = (items, depth) => items.map((n) => `${'*'.repeat(depth)} ${n.folder === undefined ? `xref:${adocMacro(`${n.id}.adoc`)}[${adocWords(n.title)}]` : `${adocWords(n.folder)}\n${adocNav(n.items, depth + 1)}`}`).join('\n');

/** Each heading with no id of its own given its anchor, so an xref to page.adoc#anchor finds the [[anchor]] the writer puts there. */
function anchorHeadings(blocks) {
  const heads = [];
  eachBlock(blocks, (b) => void (isHeading(b) && heads.push(b)));
  const names = anchors(outline(blocks));
  heads.forEach((b, i) => {
    if (typeof b.id !== 'string' || b.id.trim() === '') b.id = names[i];
  });
}

/** antora.yml with name, version and nav set; `old` (its text, or null) keeps every other top-level key and comment as written. */
export function antoraYml(old, name, version) {
  const own = { name: `name: ${yamlWord(name)}`, version: `version: ${version === '~' ? '~' : yamlWord(version)}`, nav: 'nav:\n- modules/ROOT/nav.adoc' };
  const out = [];
  const set = new Set();
  let skip = false;
  for (const line of old === null ? [] : old.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n')) {
    // A key at column 0 starts a block; indented, list, comment and blank lines belong to the one above.
    const key = /^([\w-]+)\s*:(?:\s|$)/.exec(line)?.[1];
    if (key !== undefined) skip = Object.hasOwn(own, key);
    if (skip && key !== undefined && !set.has(key)) set.add(key), out.push(own[key]);
    if (!skip) out.push(line);
  }
  for (const key of Object.keys(own)) if (!set.has(key)) out.push(own[key]);
  return `${out.join('\n')}\n`;
}

// The output folder's record of what publish wrote: { relative path: sha-256 }.
function readRecord(out) {
  try {
    const files = JSON.parse(fs.readFileSync(path.join(out, RECORD), 'utf8')).files;
    return isMap(files) ? files : {};
  } catch {
    return {};
  }
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('publish takes one folder');
  if (files[0] === '-' || !isFolder(files[0])) throw new UsageError(`publish reads a folder of docs; ${shown(files[0])} is not one`);
  if (!SITES.includes(opts.to)) throw new UsageError(`--to must be mkdocs, docusaurus, antora, github-wiki, hugo or docsify${opts.to === undefined ? '' : `, not ${shown(opts.to)}`}`);
  if (opts.output === undefined || opts.output === '-') throw new UsageError('give the site folder to write with -o <folder>');
  const folder = path.resolve(files[0]);
  const out = path.resolve(opts.output);
  if (out === folder) throw new UsageError('-o must not be the folder of docs itself');
  const antora = opts.to === 'antora';
  const wiki = opts.to === 'github-wiki';
  const hugo = opts.to === 'hugo';
  const docsify = opts.to === 'docsify';
  if (!hugo && (opts.bundles || opts.menu)) throw new UsageError('--bundles and --menu are for --to hugo');
  if (!docsify && opts.docsifyIds) throw new UsageError('--docsify-ids is for --to docsify');
  if (!antora && (opts.version !== undefined || (!docsify && opts.name !== undefined))) throw new UsageError('--name and --version are for --to antora; --name is for --to docsify too');
  const name = opts.name ?? (docsify ? path.basename(folder) : path.basename(folder).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|-+$/g, '') || 'docs');
  if (docsify && (name.trim() === '' || /[\n\r]/.test(name))) throw new UsageError('--name is one line of words');
  if (!docsify && !/^\w[\w.-]*$/.test(name)) throw new UsageError(`--name takes letters, digits, ., _ and -, not ${shown(name)}`);
  const version = opts.version ?? '~';
  if (version.trim() === '' || /[\n\r]/.test(version)) throw new UsageError('--version is one line of words');
  const list = jsonFiles(files[0]).filter((f) => !inside(path.relative(out, path.resolve(f))));
  if (list.length > MAX_DOCS) throw new UsageError(`${list.length} docs, more than ${MAX_DOCS} at once: publish a smaller folder`);
  const docs = [];
  let invalid = false;
  for (const file of list) {
    const input = await loadDoc(file, io);
    if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
    const result = validate(input.doc);
    if (!result.ok) {
      invalid = true;
      io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more));
    }
    docs.push({ file: path.resolve(file), name: input.name, doc: input.doc, id: posix(path.relative(folder, path.resolve(file))).replace(/\.json$/i, '') });
  }
  if (invalid) return io.stderr('portable-doc publish: nothing written, a doc is invalid\n'), 1;
  const byFile = new Map(docs.map((d) => [d.file, d]));
  const realFolder = realOf(folder);
  const planned = new Map(); // site path -> { data, from } (from: an image file to copy)
  // Antora: the AsciiDoc writer keeps a relative link only when it starts ./, so each link to a doc
  // goes in under a ./ folder no doc can name, taken off once written: its xref is the component's.
  const via = `./.publish-${crypto.randomBytes(8).toString('hex')}/`;
  // GitHub wiki: each link to a doc goes in as an address no doc can hold, numbered, and comes out a [[link]] (publish-wiki.js).
  const names = wiki ? pageNames(docs.map((d) => ({ id: d.id, title: titleOf(d.doc, d.file) })), homeOf(docs)) : null;
  const sentinel = `https://publish-${crypto.randomBytes(8).toString('hex')}.invalid/`;
  const targets = [];
  const toPage = (to, anchor) => `${sentinel}${targets.push({ name: names.get(to.id), anchor }) - 1}`;
  const pages = wiki ? wikiPages(docs) : [];
  const nav = navTree(docs.map((d) => ({ id: d.id, title: titleOf(d.doc, d.file) })));
  // Hugo: each link to a doc goes in as ./<root>/<its page>.json, which the hugo writer makes a ref; <root>/ becomes / after.
  const weights = hugo ? hugoWeights(nav) : null;
  const root = `publish-${crypto.randomBytes(8).toString('hex')}`;
  for (const d of docs) {
    const copy = structuredClone(d.doc);
    for (const a of addresses(blocksOf(copy))) {
      if (!isRelative(a.href) || !/\.json$/i.test(target(a.href))) continue;
      const to = byFile.get(path.resolve(path.dirname(d.file), target(a.href)));
      if (!to) {
        io.stderr(`${shown(d.name)}: link ${shown(a.href)} at ${shown(a.path)} names no doc of the folder; left as written\n`);
        continue;
      }
      const hash = a.href.indexOf('#');
      if (wiki) {
        const href = toPage(to, hash === -1 ? '' : decoded(a.href.slice(hash + 1)));
        for (const set of a.sets) set(href);
        continue;
      }
      if (docsify) {
        const href = docsifyHref(docsifyPage(to.id), hash === -1 ? '' : a.href.slice(hash), opts.docsifyIds);
        for (const set of a.sets) set(href);
        continue;
      }
      if (hugo) {
        const page = hugoPage(to.id, opts.bundles);
        const anchor = hash === -1 ? '' : a.href.slice(hash);
        if (refUnsafe(page, anchor)) io.stderr(`${shown(d.name)}: link ${shown(a.href)} at ${shown(a.path)} names a page or anchor a ref cannot hold; left as written\n`);
        else for (const set of a.sets) set(`./${root}/${page.replace(/\.md$/, '.json')}${anchor}`);
        continue;
      }
      const href = antora ? `${via}${to.id}.adoc` : pageHref(opts.to, d.id, to.id);
      for (const set of a.sets) set(href + (hash === -1 ? '' : a.href.slice(hash)));
    }
    for (const img of images(blocksOf(copy))) {
      if (img.type === 'field-image' || !isRelative(img.src)) continue;
      const real = realOf(path.resolve(path.dirname(d.file), target(img.src)));
      const rel = real === null || realFolder === null ? '' : path.relative(realFolder, real);
      if (!inside(rel)) io.stderr(`${shown(d.name)}: image ${shown(img.src)} at ${shown(img.path)} is not a file in the folder; not copied\n`);
      else if (wiki) {
        planned.set(`images/${posix(rel)}`, { from: real });
        img.block.src = `./images/${posix(rel)}`;
      } else if (hugo && opts.bundles) {
        // A page resource: beside its page, at the path the doc gives it, or under images/ when that leaves the bundle.
        const own = realOf(path.dirname(d.file));
        const local = own === null ? '' : path.relative(own, real);
        const res = inside(local) ? posix(local) : `images/${posix(rel)}`;
        planned.set(`content/${bundleDir(hugoPage(d.id, true))}${res}`, { from: real });
        img.block.src = `./${res}`;
      } else if (docsify) {
        // Beside its page, at its path in the folder; Docsify reads an image's src from the page's own folder.
        planned.set(posix(rel), { from: real });
        const up = path.posix.relative(path.posix.dirname(d.id), posix(rel));
        img.block.src = up.startsWith('../') ? up : `./${up}`;
      } else if (hugo) {
        planned.set(`static/${posix(rel)}`, { from: real });
        img.block.src = `/${posix(rel)}`;
      } else if (!antora) planned.set(`docs/${posix(rel)}`, { from: real });
      else {
        planned.set(`modules/ROOT/images/${posix(rel)}`, { from: real });
        img.block.src = posix(rel);
      }
    }
    if (wiki) {
      // A [[wikilink]] to a doc of the folder: by file name, else title, case ignored; [[#heading]] is this page.
      const resolveWikilink = (t) => {
        const cut = t.indexOf('#');
        const page = (cut < 0 ? t : t.slice(0, cut)).trim();
        const to = page === '' ? d : byFile.get(wikiMatches(page, pages)[0]?.file);
        return to ? toPage(to, cut < 0 ? '' : t.slice(cut + 1).trim()) : null;
      };
      planned.set(`${names.get(d.id)}.md`, { data: wikiLinks(toMarkdown(copy, { callouts: 'github', resolveWikilink }), sentinel, targets) });
    } else if (docsify) {
      const page = docsifyPage(d.id);
      if (planned.has(page) || page === '_sidebar.md') return io.stderr(`${shown(d.name)}: its page ${shown(page)} is another file's too; nothing written\n`), 1;
      const doc = Array.isArray(copy) ? { blocks: copy } : copy;
      if (typeof doc.title !== 'string' || doc.title.trim() === '') doc.title = titleOf(d.doc, d.file);
      planned.set(page, { data: toMarkdown(doc, { callouts: 'github', frontMatter: true }) });
    } else if (hugo) {
      const doc = hugoFront(copy, d.id, titleOf(d.doc, d.file), weights.get(d.id), opts.menu);
      planned.set(`content/${hugoPage(d.id, opts.bundles)}`, { data: toMarkdown(doc, { flavor: 'hugo' }).split(`ref "${root}/`).join('ref "/') });
    } else if (!antora) planned.set(`docs/${d.id}.md`, { data: toMarkdown(copy, { callouts: opts.to, frontMatter: true }) });
    else {
      anchorHeadings(blocksOf(copy));
      planned.set(`modules/ROOT/pages/${d.id}.adoc`, { data: toAsciiDoc(copy).split(`xref:${via}`).join('xref:') });
    }
  }
  // The config file whose other keys are kept: mkdocs.yml or antora.yml; written whatever is there.
  const ymlName = { mkdocs: 'mkdocs.yml', antora: 'antora.yml' }[opts.to];
  let yml = null;
  if (ymlName) {
    let old = null;
    try {
      old = fs.readFileSync(path.join(out, ymlName), 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') return io.stderr(`${shown(path.join(opts.output, ymlName))}: cannot read: ${readWords(error)}\n`), 2;
    }
    if (antora) {
      planned.set('modules/ROOT/nav.adoc', { data: `${adocNav(nav, 1)}\n` });
      yml = antoraYml(old, name, version);
    } else yml = mkdocsYml(old, `nav:\n${yamlNav(nav, '  ')}`, path.basename(folder));
  } else if (wiki) planned.set('_Sidebar.md', { data: sidebar(nav, names) });
  else if (docsify) {
    planned.set('_sidebar.md', { data: docsifySidebar(nav) });
    // index.html is the site's to edit: written when absent, or with --force.
    const home = docs.length && !planned.has('README.md') ? docsifyPage(docs[0].id) : '';
    if (opts.force || !fs.existsSync(path.join(out, 'index.html'))) planned.set('index.html', { data: docsifyHtml(name, home) });
  } else if (!hugo) planned.set('sidebars.js', { data: `// Written by portable-doc publish from the folder's outline.\nmodule.exports = ${JSON.stringify({ docs: sidebarItems(nav) }, null, 2)};\n` });
  // Each file's bytes; one already there that publish did not write, or that changed since, is in the way.
  const record = readRecord(out);
  const blocked = [];
  for (const [rel, entry] of planned) {
    try {
      entry.bytes = entry.from === undefined ? Buffer.from(entry.data) : fs.readFileSync(entry.from);
    } catch (error) {
      return io.stderr(`${shown(entry.from)}: cannot read: ${readWords(error)}\n`), 2;
    }
    let had = null;
    try {
      had = fs.readFileSync(path.join(out, rel));
    } catch {
      /* not there: nothing in the way */
    }
    if (had !== null && !had.equals(entry.bytes) && record[rel] !== sha(had) && !opts.force) blocked.push(rel);
  }
  for (const rel of blocked) io.stderr(`${shown(path.join(opts.output, rel))}: publish did not write it, or it changed since; not overwritten (--force overwrites it)\n`);
  if (opts.dryRun) {
    const names = [...planned.keys(), ...(yml === null ? [] : [ymlName])].filter((rel) => !blocked.includes(rel));
    io.stdout(names.map((rel) => `would write ${shown(path.join(opts.output, rel))}\n`).join(''));
    return blocked.length ? 1 : 0;
  }
  if (blocked.length) return io.stderr('portable-doc publish: nothing written\n'), 1;
  const written = { ...record };
  const put = (rel, data) => {
    fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
    fs.writeFileSync(path.join(out, rel), data);
  };
  for (const [rel, entry] of [...planned, ...(yml === null ? [] : [[ymlName, { bytes: Buffer.from(yml) }]])]) {
    try {
      put(rel, entry.bytes);
    } catch (error) {
      return io.stderr(`${shown(path.join(opts.output, rel))}: cannot write: ${writeWords(error)}\n`), 2;
    }
    written[rel] = sha(entry.bytes);
  }
  try {
    put(RECORD, `${JSON.stringify({ files: written }, null, 2)}\n`);
  } catch (error) {
    return io.stderr(`${shown(path.join(opts.output, RECORD))}: cannot write: ${writeWords(error)}\n`), 2;
  }
  const pics = [...planned.values()].filter((e) => e.from !== undefined).length;
  const tail = hugo ? '' : docsify ? `${planned.has('index.html') ? ', _sidebar.md and index.html' : ' and _sidebar.md'}` : ` and ${ymlName ?? (wiki ? '_Sidebar.md' : 'sidebars.js')}`;
  io.stderr(`${shown(opts.output)}: ${docs.length} page${docs.length === 1 ? '' : 's'}${hugo ? ' and' : ','} ${pics} image${pics === 1 ? '' : 's'}${antora ? ', nav.adoc' : ''}${tail} written for ${opts.to}\n`);
  return 0;
}

export const readme = `## Publish

\`\`\`console
$ npx portable-doc publish content --to mkdocs -o site
$ npx portable-doc publish content --to docusaurus -o website --dry-run
$ npx portable-doc publish content --to antora -o component --name harbour
$ npx portable-doc publish content --to github-wiki -o wiki
$ npx portable-doc publish content --to hugo -o site --menu
$ npx portable-doc publish content --to docsify -o site --name Harbour
\`\`\`

- Writes a folder of docs as a site source: each \`.json\` doc becomes
  \`docs/<name>.md\` at the same path, written by \`render --format markdown
  --front-matter\` with the site's callouts (\`--callouts mkdocs\` or
  \`--callouts docusaurus\`).
- A link to a doc of the folder points at its page: \`./page.md#anchor\` for
  MkDocs, the doc id (\`./page#anchor\`) for Docusaurus. A link to a \`.json\`
  file that is no doc of the folder stays as written and is named on stderr.
- Each local image a doc shows is copied beside its page, so its \`src\` still
  holds; one outside the folder is named on stderr and not copied.
- The nav follows the folder's outline, file-name order, each page by its
  title: MkDocs gets \`nav:\` in \`mkdocs.yml\`, its other keys (\`theme\`,
  \`plugins\`) kept as written; Docusaurus gets \`sidebars.js\`, one category
  per folder.
- \`--to antora\` writes an Antora component: each doc as
  \`modules/ROOT/pages/<name>.adoc\` by \`render --format asciidoc\`, a link to
  a doc of the folder as \`xref:<name>.adoc#anchor[words]\` (each heading gets
  the anchor such a link names), each local image copied to
  \`modules/ROOT/images/\` with its \`image::\` target set to match,
  \`modules/ROOT/nav.adoc\` as nested \`* xref:\` lines, and \`antora.yml\` with
  \`name\` (\`--name\`, or the folder's name), \`version\` (\`--version\`, default
  \`~\`) and \`nav\`, its other keys kept as written.
- \`--to github-wiki\` writes a folder to commit to a GitHub wiki's repository
  (nothing is pushed): each doc as one page at the top, named as the wiki
  names pages (its title, spaces as hyphens, \`-2\` on a clash), the folder's
  \`index\` (else first) doc as \`Home.md\`, written by \`render --format
  markdown --callouts github\`; a link or \`[[wikilink]]\` to a doc of the
  folder as \`[[Page Name]]\`, \`[[words|Page Name]]\` or
  \`[[Page Name#anchor]]\`; each local image copied under \`images/\` with its
  \`src\` set to match; and \`_Sidebar.md\` of nested \`[[links]]\` by title in
  the outline's order.
- \`--to hugo\` writes a Hugo content tree: each doc as \`content/<name>.md\`
  (a folder's \`index\` doc as its \`_index.md\`) by \`render --format markdown
  --flavor hugo\`, with \`+++\` front matter holding its title, its meta
  (\`date\`, \`draft\`, \`tags\`) and a \`weight\` in the outline's order; a
  link to a doc of the folder as \`{{< ref "/page.md#anchor" >}}\`; each local
  image copied under \`static/\` with its \`src\` set to match. \`--bundles\`
  writes each page as a bundle, \`content/<name>/index.md\`, its images beside
  it; \`--menu\` puts each page at the top of \`content/\` in the main menu.
- \`--to docsify\` writes a Docsify site, served as it is with no build: each
  doc as \`<name>.md\` (a folder's \`index\` doc as its \`README.md\`) by
  \`render --format markdown --callouts github --front-matter\`; a link to a
  doc of the folder as \`/page.md#anchor\` from the site's top
  (\`--docsify-ids\`: \`/page.md?id=anchor\`, the form Docsify scrolls to);
  each local image copied beside its page; \`_sidebar.md\` of nested links by
  title in the outline's order; and \`index.html\` loading Docsify 4.13.1, its
  front matter and alerts plugins, named by \`--name\` (default the folder's
  name), written only when absent unless \`--force\`.
- It never overwrites a file it did not write, or one edited since: it names
  each and writes nothing, exit 1; \`--force\` overwrites them. It keeps what it
  wrote in \`.portable-doc-publish\` in the site folder. \`--dry-run\` lists the
  files it would write.
- An invalid doc writes nothing (exit 1). At most 10,000 docs; nothing outside
  the folder is read, and docs under the site folder are not published.`;
