// SPDX-License-Identifier: Apache-2.0
// `portable-doc publish`: a folder of docs as a MkDocs or Docusaurus site source, an Antora component, a GitHub wiki, a Hugo content tree, a Docsify site, an Obsidian vault, a Notion import, a Starlight content tree, a GitBook space, a VitePress site source, an Azure DevOps wiki or an mdBook source, pages, images and the nav file.

import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { toAsciiDoc, toMarkdown } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { anchors } from '../anchors.js';
import { eachBlock, isHeading } from '../block-walk.js';
import { outline } from '../doc-anchors.js';
import { UsageError, errorLine, moreLine, parseArgs, readWords, writeWords } from '../shared.js';
import { isFolder, jsonFiles } from '../check.js';
import { CONFIG_FILE, readConfig, varsFor } from '../config.js';
import { untilStopped } from '../convert-watch.js';
import { loadDoc } from '../load-doc.js';
import { addresses } from '../link-list.js';
import { titleOf } from '../outline-folder.js';
import { tagPages } from '../tag-pages.js';
import { shown } from '../words.js';
import { images } from './images.js';
import { homeOf, pageNames, sidebar, wikiLinks } from '../publish-wiki.js';
import { bundleDir, hugoFront, hugoPage, hugoWeights, refUnsafe } from '../publish-hugo.js';
import { docsifyHref, docsifyHtml, docsifyPage, docsifySidebar } from '../publish-docsify.js';
import { APP_JSON, noteFiles, vaultNames } from '../publish-obsidian.js';
import { notionFiles, notionPages, writeNotionZip } from '../publish-notion.js';
import { gitbookDoc, gitbookHref, gitbookPage, gitbookSummary } from '../publish-gitbook.js';
import { mdbookDoc, mdbookPage, mdbookSummary, mdbookToml } from '../publish-mdbook.js';
import { vitepressDoc, vitepressPage, vitepressRoute, vitepressSidebar } from '../publish-vitepress.js';
import { azureDoc, azureHref, azurePages } from '../publish-azure-wiki.js';
import { starlightAsset, starlightMdx, starlightPage, starlightRoute, starlightSidebar } from '../publish-starlight.js';
import { wikiMatches, wikiPages } from '../wikilinks.js';
import { isRelative, target } from './links.js';
import { EXT, feedRoot } from './feed.js';
import { robotsTxt, sitemapFiles, sitemapPages } from '../sitemap.js';
import { addSearchLinks, searchFiles } from '../publish-search.js';
import { newestPages } from './versions.js';
import { fillVars } from '../vars.js';
import { publishReadme } from '../publish-readme.js';
import { MAX_ASSET_BYTES, existsInside, fileIdInside, insideFolder, isFileInside, readInside, realPath, removeInside, rmdirInside, writeInside } from '../inside-folder.js';

export const order = 3.25;
export const synopsis = '<folder> --to <mkdocs, docusaurus, antora, github-wiki, hugo, docsify, obsidian, notion, starlight, gitbook, vitepress, azure-devops-wiki or mdbook> -o <folder>';
export const summary = "write a folder of docs as a MkDocs, Docusaurus or Antora site source, a GitHub wiki, a Hugo content tree, a Docsify site, an Obsidian vault, a Notion import, an Astro Starlight content tree, a GitBook space, a VitePress site source, an Azure DevOps wiki or an mdBook source: pages, images and the nav from the folder's outline";
export const usage = `Usage: portable-doc publish <folder> --to mkdocs -o <folder> [--force] [--dry-run] [--clean] [--watch [--prune]]
       portable-doc publish <folder> --to docusaurus -o <folder> [--force] [--dry-run] [--clean] [--watch [--prune]]
       portable-doc publish <folder> --to antora -o <folder> [--name <name>] [--version <version>] [--force] [--dry-run] [--clean] [--watch [--prune]]
       portable-doc publish <folder> --to github-wiki -o <folder> [--force] [--dry-run] [--clean] [--watch [--prune]]
       portable-doc publish <folder> --to hugo -o <folder> [--bundles] [--menu] [--force] [--dry-run] [--clean] [--watch [--prune]]
       portable-doc publish <folder> --to docsify -o <folder> [--name <name>] [--docsify-ids] [--force] [--dry-run] [--clean] [--watch [--prune]]
       portable-doc publish <folder> --to obsidian -o <folder> [--force] [--dry-run] [--clean] [--watch [--prune]]
       portable-doc publish <folder> --to notion -o <folder> [--force] [--dry-run] [--clean] [--watch [--prune]]
       portable-doc publish <folder> --to starlight -o <folder> [--force] [--dry-run] [--clean] [--watch [--prune]]
       portable-doc publish <folder> --to gitbook -o <folder> [--force] [--dry-run] [--clean] [--watch [--prune]]
       portable-doc publish <folder> --to vitepress -o <folder> [--force] [--dry-run] [--clean] [--watch [--prune]]
       portable-doc publish <folder> --to azure-devops-wiki -o <folder> [--force] [--dry-run] [--clean] [--watch [--prune]]
       portable-doc publish <folder> --to mdbook -o <folder> [--force] [--dry-run] [--clean] [--watch [--prune]]
       portable-doc publish --readme <doc> [-o <file>] [--check] [--force]

Each .json doc under the folder, in file-name order, becomes docs/<name>.md at the same path in the site folder
(antora: modules/ROOT/pages/<name>.adoc, written by render's AsciiDoc writer; github-wiki: <Page-Name>.md, see below;
hugo: content/<name>.md, a folder's index doc as its _index.md; docsify: <name>.md, a folder's index doc as its README.md;
obsidian: <path>/<Title>.md, its title as a safe file name, <Title 2>.md on a clash in its folder;
notion: <Title>.md, a subfolder as its index doc's <Title>.md with its docs in <Title>/, as Notion nests pages;
starlight: src/content/docs/<name>.mdx; gitbook: <name>.md, a folder's index doc as its README.md;
vitepress: <name>.md;
azure-devops-wiki: <Page-Name>.md, its title as the wiki names pages, a subfolder as its index doc's page with its docs
in <Page-Name>/, as the wiki nests pages; mdbook: src/<name>.md, a folder's index doc as its README.md).
  --to <mkdocs|docusaurus|antora|github-wiki|hugo|docsify|obsidian|notion|starlight|gitbook|vitepress|azure-devops-wiki|mdbook>  mkdocs: MkDocs Material admonitions, and nav: in mkdocs.yml (its other keys kept);
                            docusaurus: :::note admonitions, and sidebars.js with one category per folder;
                            antora: modules/ROOT/nav.adoc of nested * xref: lines, and antora.yml (its other keys kept);
                            github-wiki: one page per doc at the folder's top, named as the wiki names pages (its title,
                            spaces as hyphens, -2 on a clash), the folder's index (else first) doc as Home.md, with
                            GitHub alerts, and _Sidebar.md of nested [[links]] in outline order. Nothing is pushed;
                            hugo: render --flavor hugo's shortcodes, +++ front matter with the title, the doc's
                            meta (date, draft, tags) and a weight in outline order, and each local image under static/;
                            docsify: GitHub alerts and front matter with the title, _sidebar.md of nested links in
                            outline order, and index.html loading a pinned Docsify (written only when absent, or --force);
                            obsidian: render --flavor obsidian with YAML front matter (title and meta: aliases, tags),
                            each local image or linked file under attachments/, and .obsidian/app.json with wikilinks on
                            and that attachment folder (written only when absent, or --force);
                            notion: the tree Notion's Markdown import takes, as a folder, or with -o <name>.zip as
                            one zip (entries sorted, one fixed time, so the same docs give the same bytes):
                            render --flavor notion (callouts with emoji, toggles, checklists), each page led by its
                            title as a # heading, its local images in a folder named for it. Notion is not called;
                            starlight: front matter with the title, meta.description, sidebar.order in outline order
                            and meta.draft; callouts as :::note, :::tip, :::caution or :::danger asides, tabs and code
                            tabs as <Tabs>, cards as <CardGrid>, steps as <Steps>, each { } < > of the words escaped;
                            and starlight-sidebar.json, the sidebar to give starlight() in astro.config.mjs;
                            gitbook: each page led by its title as a # heading, callouts as {% hint %}, tabs and code
                            tabs as {% tabs %}, expandables as <details>, each {% and {{ of the words escaped, each
                            local image under .gitbook/assets/, and SUMMARY.md: a link per page in outline order, a
                            folder's pages nested under its index doc (listed in its place when it has none);
                            vitepress: front matter with the title and meta.description, each page led by its title
                            as a # heading, callouts as ::: tip, info, warning or danger, code tabs as ::: code-group,
                            tabs as sections, expandables as ::: details, the body in ::: v-pre so Vue reads no {{ }},
                            each local image under public/, and .vitepress/sidebar.json, the sidebar in outline order;
                            azure-devops-wiki: spaces as hyphens and - % # encoded in page names, contents blocks as
                            [[_TOC_]], diagrams as ::: mermaid, each line-leading ::: and #<digits> of the words
                            escaped, each local image under .attachments/, and a .order file per folder, its pages
                            in outline order;
                            mdbook: each page led by its title as a # heading, callouts as quotes with a bold tone label,
                            each {{# of the words escaped, each local image under src/, src/SUMMARY.md: the top index
                            doc as the introduction, then a link per page in outline order nested by folder, and
                            book.toml with the top index doc's title, meta.author and meta.lang. mdbook is not run
  --readme <doc>            write the repo's README.md (or -o <file>) from one doc, no folder and no --to: GitHub
                            Markdown (callouts as alerts, diagrams as \`\`\`mermaid), the doc's title as its # heading, each
                            relative link or image made to resolve from the README's folder (a link to a .json doc names
                            its .md page), and a comment at its top naming the doc. The doc and the README must be inside
                            the repo (the folder up from here holding .git, else this one) by real path; a README this
                            did not write (no such comment) is replaced only with --force
  --check                   with --readme: write nothing; exit 1 when the README differs from what would be written
  --bundles                 hugo: each page as a bundle, <name>/index.md, its images beside it
  --menu                    hugo: each page at the top of content/ in the main menu (menus = "main")
  --name <name>             antora: the component name (default: the folder's name, lowercased);
                            docsify: the site's name (default: the folder's name)
  --docsify-ids             docsify: a link to a heading as page.md?id=anchor, the form Docsify scrolls to (default #anchor)
  --version <version>       antora: the component version (default ~, a versionless component)
  -o, --output <folder>     the site folder to write (notion: or a .zip file)
  --force                   overwrite a file publish did not write, or one changed since it wrote it
  --dry-run                 list each file it would write; write nothing
  --clean                   also delete each file the last publish wrote (as .portable-doc-publish lists it) that this
                            one does not, and folders it leaves empty: a renamed or deleted doc's old page; a file
                            publish did not write, or one changed since (unless --force), is kept; never through a
                            symlink; with --dry-run lists them; with no record of a last publish deletes nothing
  --watch                   then watch the folder as watch does (saves within 150 ms count once) and publish each
                            saved doc again: its page, and the nav file only when the outline's order or titles
                            change; a file is written, and named, only when its bytes differ. Runs until Ctrl-C.
  --prune                   with --watch: a deleted doc's page is removed too, else it is left and named
  --sitemap                 with --base-url: also write sitemap.xml, each page's address and the day its doc last
                            changed (its last git commit, else its file's time), and robots.txt naming it (one there
                            is kept unless --force), where the site serves its top: docs/ (mkdocs), static/ (docusaurus,
                            hugo) or the site folder (docsify); a doc with meta.draft or meta.noindex true is left out
  --search                  with --base-url (mkdocs, docusaurus, hugo or docsify): also write search-index.json, as index
                            writes it, and search.html beside it, where --sitemap writes, a page with a search box that
                            ranks every section as search does (up to 20, each with its heading, page link and snippet)
                            from that file, no server; each page opens with a Search link to search.html?q= (not with
                            --watch); a doc with meta.draft or meta.noindex true is left out; an index over 20 MB, exit 2
  --base-url <url>          with --sitemap or --search: the http or https address the pages live under
  --ext <e>                 with --sitemap or --search: what replaces .json in each address: .html (the default), another .ext or /
  --tag-pages               also publish tags/<tag> for each tag, linking the docs that carry it, and tags/index, as
                            tags --index writes them (not with --watch); a doc there with meta.generated true is replaced
  --incremental             render again only the pages whose doc changed since the last publish (its words, or the
                            title or anchors of a doc it links to), keeping the rest as written; a changed option,
                            portable-doc.json or portable-doc version renders every page; the nav, sitemap, search
                            index and tag pages are always written again; says how many pages it rendered and skipped
  --latest                  mkdocs, docusaurus, hugo or docsify, with versions in portable-doc.json (see versions):
                            also write the newest version's pages under its latest name (default latest/), and open
                            each older version's page with a callout linking to the same page in the newest version
A link to a doc of the folder points at its page (mkdocs: ./page.md#anchor; docusaurus: the doc id;
antora: xref:page.adoc#anchor[words]), and each local image a doc shows is copied beside its page
(antora: to modules/ROOT/images/, its image:: target set to match; github-wiki: to images/, its src set to match;
a link or [[wikilink]] to a doc of the folder is [[Page Name]], [[words|Page Name]] or [[Page Name#anchor]];
hugo: a link to a doc of the folder is {{< ref "/page.md#anchor" >}}; docsify: /page.md#anchor from the site's top;
obsidian: a link or [[wikilink]] to a doc of the folder is [[Title]], [[Title#Heading]] or [[Title|words]], folder/Title
when two notes share a title; notion: a link to a doc of the folder is the relative path of its page, ../Title.md,
without its #anchor, as Notion's import links pages; starlight: its route, /folder/page/#anchor, lowercased, an index
doc as its folder's; gitbook: the relative path of its page, ./page.md#anchor; vitepress: its clean
route, /folder/page#anchor, an index doc as its folder's; azure-devops-wiki: its wiki path, /Parent/Child-Page#anchor;
mdbook: the relative path of its chapter, ./page.md#anchor). At most 10,000 docs; nothing outside the folder is read.
Exit: 0 written (or listed, or stopped watching, or with --check up to date), 1 a doc is invalid or a file publish did
not write is in the way, or with --check the README is stale, 2 usage error, unreadable folder or doc, or an output that cannot be written.`;

export const flags = { '--to': 'to=', '--output': 'output=', '-o': 'output=', '--name': 'name=', '--version': 'version=', '--bundles': 'bundles', '--menu': 'menu', '--docsify-ids': 'docsifyIds', '--force': 'force', '--dry-run': 'dryRun', '--watch': 'watch', '--prune': 'prune', '--sitemap': 'sitemap', '--base-url': 'baseUrl=', '--ext': 'ext=', '--latest': 'latest', '--tag-pages': 'tagPages', '--search': 'search', '--incremental': 'incremental', '--clean': 'clean', '--readme': 'readme=', '--check': 'check' };
export const MAX_DOCS = 10000;
const SITES = ['mkdocs', 'docusaurus', 'antora', 'github-wiki', 'hugo', 'docsify', 'obsidian', 'notion', 'starlight', 'gitbook', 'vitepress', 'azure-devops-wiki', 'mdbook'];
// What publish wrote last time, each file's sha-256, so a hand edit is never overwritten.
const RECORD = '.portable-doc-publish';
// --sitemap: the folder of the site source each site serves as its top.
const SITEMAP_DIR = { mkdocs: 'docs/', docusaurus: 'static/', hugo: 'static/', docsify: '' };
// --latest: the folder of the site source each site keeps its pages under.
const LATEST_DIR = { mkdocs: 'docs/', docusaurus: 'docs/', hugo: 'content/', docsify: '' };
const { version: VERSION } = createRequire(import.meta.url)('../package.json');

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const posix = (rel) => rel.split(path.sep).join('/');
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const inside = (rel) => rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
// What a kept page may copy: an image file, never a template, a page or a script (a doc may show x.html as an image).
const IMAGE_EXT = /\.(?:png|jpe?g|gif|svg|webp|avif|bmp|ico|tiff?)$/i;
// A path with a name that starts with a dot (.git, .github, ..): publish writes no page or image there.
const dotted = (rel) => rel.split(/[\\/]/).some((name) => name.startsWith('.'));
const decoded = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};
const realOf = realPath;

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

// The output folder's record of what publish wrote: { relative path: sha-256 }; `key` 'pages' gives
// each doc's page key and files instead, { id: { key, files: [[site path, image path in the folder or null]] } }.
function readRecord(out, key = 'files') {
  try {
    const files = JSON.parse(readInside(out, RECORD, { encoding: 'utf8' }))[key];
    return isMap(files) ? files : {};
  } catch {
    return {};
  }
}

/**
 * A page's key: what its files follow. The tool version, the options and portable-doc.json; the doc as published
 * (vars filled, notices and search links added); the id, title and headings of each doc it links to; and where
 * each local image it shows is. A page whose key is the last publish's is the same bytes again.
 */
function pageKey(site, d, byFile, heads) {
  // Sorted, so flags in another order are the same options; how and where it is run is not what a page holds.
  const opts = Object.entries(site.opts).filter(([name]) => !['output', 'force', 'dryRun', 'incremental', 'clean'].includes(name)).sort(([x], [y]) => (x < y ? -1 : 1));
  const links = [];
  for (const a of addresses(blocksOf(d.doc))) {
    if (!isRelative(a.href) || !/\.json$/i.test(target(a.href))) continue;
    const to = byFile.get(path.resolve(path.dirname(d.file), target(a.href)));
    if (to && !heads.has(to.file)) heads.set(to.file, sha(JSON.stringify([to.id, titleOf(to.doc, to.file), outline(blocksOf(to.doc))])));
    links.push(to ? heads.get(to.file) : null);
  }
  const pics = images(blocksOf(d.doc)).map((img) => (img.type !== 'field-image' && isRelative(img.src) ? realOf(path.resolve(path.dirname(d.file), target(img.src))) : null));
  return sha(JSON.stringify([VERSION, opts, site.name, site.version, site.config, d.id, d.doc, links, pics]));
}

/** --incremental: each doc's files kept from the last publish into `pages` when its key is the same and its page is as written; the docs kept. */
function keepPages(site, docs, keys, pages) {
  const record = readRecord(site.out);
  const last = readRecord(site.out, 'pages');
  const kept = new Map();
  for (const d of docs) {
    const was = last[d.id];
    if (!isMap(was) || was.key !== keys.get(d.file) || !Array.isArray(was.files) || site.tagged.has(d.file)) continue;
    // The images this doc shows now, by real path inside the folder: the only files a kept page may copy.
    const pics = new Set(images(blocksOf(d.doc)).flatMap((img) => (img.type !== 'field-image' && isRelative(img.src) ? [insideFolder(site.folder, path.resolve(path.dirname(d.file), target(img.src)))] : [])));
    const files = [];
    for (const entry of was.files) {
      // The record is a file in the site folder anyone can edit, so what it says is checked: a site path inside the
      // site folder by real path, with no dot name (.git, .github); a copied file one of this doc's own images,
      // to a site path of the same extension. Anything else is not taken, and the page is rendered again.
      const [rel, from] = Array.isArray(entry) ? entry : [];
      if (typeof rel !== 'string' || !inside(path.normalize(rel)) || dotted(rel) || insideFolder(site.out, rel) === null) continue;
      if (from !== null) {
        const at = typeof from === 'string' ? insideFolder(site.folder, from) : null;
        if (at !== null && pics.has(at) && IMAGE_EXT.test(rel) && path.extname(rel).toLowerCase() === path.extname(at).toLowerCase()) files.push([rel, { from: at }]);
        continue;
      }
      try {
        const data = readInside(site.out, rel, { max: MAX_ASSET_BYTES });
        if (record[rel] === sha(data)) files.push([rel, { data }]);
      } catch {
        /* gone: rendered again */
      }
    }
    if (files.length === was.files.length) pages.set(d.file, files), kept.set(d.file, files);
  }
  return kept;
}

/** One doc read and checked: { d }, or { code } (2 unreadable, 1 invalid) with why on stderr. */
async function docAt(file, folder, io) {
  const input = await loadDoc(file, io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), { code: 2 };
  const result = validate(input.doc);
  if (!result.ok) return io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more)), { code: 1 };
  // portable-doc.json's vars filled in the pages, never in the doc's file.
  return { d: { file: path.resolve(file), name: input.name, doc: fillVars(input.doc, varsFor(file)).doc, id: posix(path.relative(folder, path.resolve(file))).replace(/\.json$/i, '') } };
}

/** A link to doc `to` as a numbered address that wikiLinks turns into a [[link]]. */
const toPage = (site, to, anchor) => `${site.sentinel}${site.targets.push({ name: site.names.get(to.id), anchor }) - 1}`;

/** One doc's files: its page and each local image it shows, [[site path, { data } or { from: an image file }]]. */
function pageFiles(site, d, byFile, io) {
  if (site.obsidian) return noteFiles(site, d, byFile, io);
  if (site.notion) return notionFiles(site, d, byFile, io);
  const files = [];
  const copy = structuredClone(d.doc);
  for (const a of addresses(blocksOf(copy))) {
    if (!isRelative(a.href) || !/\.json$/i.test(target(a.href))) continue;
    const to = byFile.get(path.resolve(path.dirname(d.file), target(a.href)));
    if (!to) {
      io.stderr(`${shown(d.name)}: link ${shown(a.href)} at ${shown(a.path)} names no doc of the folder; left as written\n`);
      continue;
    }
    const hash = a.href.indexOf('#');
    if (site.wiki) {
      const href = toPage(site, to, hash === -1 ? '' : decoded(a.href.slice(hash + 1)));
      for (const set of a.sets) set(href);
      continue;
    }
    if (site.docsify) {
      const href = docsifyHref(docsifyPage(to.id), hash === -1 ? '' : a.href.slice(hash), site.opts.docsifyIds);
      for (const set of a.sets) set(href);
      continue;
    }
    if (site.starlight || site.vitepress) {
      for (const set of a.sets) set((site.starlight ? starlightRoute : vitepressRoute)(to.id) + (hash === -1 ? '' : a.href.slice(hash)));
      continue;
    }
    if (site.gitbook || site.mdbook) {
      for (const set of a.sets) set(gitbookHref(gitbookPage(d.id), gitbookPage(to.id), hash === -1 ? '' : a.href.slice(hash)));
      continue;
    }
    if (site.azure) {
      for (const set of a.sets) set(azureHref(site.tree.pages.get(to.id), hash === -1 ? '' : a.href.slice(hash)));
      continue;
    }
    if (site.hugo) {
      const page = hugoPage(to.id, site.opts.bundles);
      const anchor = hash === -1 ? '' : a.href.slice(hash);
      if (refUnsafe(page, anchor)) io.stderr(`${shown(d.name)}: link ${shown(a.href)} at ${shown(a.path)} names a page or anchor a ref cannot hold; left as written\n`);
      else for (const set of a.sets) set(`./${site.root}/${page.replace(/\.md$/, '.json')}${anchor}`);
      continue;
    }
    const href = site.antora ? `${site.via}${to.id}.adoc` : pageHref(site.to, d.id, to.id);
    for (const set of a.sets) set(href + (hash === -1 ? '' : a.href.slice(hash)));
  }
  for (const img of images(blocksOf(copy))) {
    if (img.type === 'field-image' || !isRelative(img.src)) continue;
    // Only a plain file inside the folder by real path: no ../, no symlink that leads out.
    const at = path.resolve(path.dirname(d.file), target(img.src));
    const real = isFileInside(site.folder, at) ? insideFolder(site.folder, at) : null;
    const rel = real === null || site.realFolder === null ? '' : path.relative(site.realFolder, real);
    if (!inside(rel)) io.stderr(`${shown(d.name)}: image ${shown(img.src)} at ${shown(img.path)} is not a file in the folder; not copied\n`);
    else if (site.wiki) {
      files.push([`images/${posix(rel)}`, { from: real }]);
      img.block.src = `./images/${posix(rel)}`;
    } else if (site.hugo && site.opts.bundles) {
      // A page resource: beside its page, at the path the doc gives it, or under images/ when that leaves the bundle.
      const own = realOf(path.dirname(d.file));
      const local = own === null ? '' : path.relative(own, real);
      const res = inside(local) ? posix(local) : `images/${posix(rel)}`;
      files.push([`content/${bundleDir(hugoPage(d.id, true))}${res}`, { from: real }]);
      img.block.src = `./${res}`;
    } else if ((site.starlight || site.vitepress || site.mdbook) && !starlightAsset(rel)) io.stderr(`${shown(d.name)}: image ${shown(img.src)} at ${shown(img.path)} is a file ${site.starlight ? 'Astro' : site.mdbook ? 'mdBook' : 'VitePress'} would build as a page or run; not copied\n`);
    else if (site.docsify || site.starlight || site.mdbook) {
      // Beside its page, at its path in the folder; Docsify, Astro and mdBook read an image's src from the page's own folder.
      files.push([`${site.starlight ? 'src/content/docs/' : site.mdbook ? 'src/' : ''}${posix(rel)}`, { from: real }]);
      const up = path.posix.relative(path.posix.dirname(d.id), posix(rel));
      img.block.src = up.startsWith('../') ? up : `./${up}`;
    } else if (site.vitepress) {
      // VitePress serves public/ at the site's top.
      files.push([`public/${posix(rel)}`, { from: real }]);
      img.block.src = `/${posix(rel)}`;
    } else if (site.gitbook) {
      files.push([`.gitbook/assets/${posix(rel)}`, { from: real }]);
      img.block.src = gitbookHref(gitbookPage(d.id), `.gitbook/assets/${posix(rel)}`);
    } else if (site.azure) {
      files.push([`.attachments/${posix(rel)}`, { from: real }]);
      img.block.src = `/.attachments/${posix(rel)}`;
    } else if (site.hugo) {
      files.push([`static/${posix(rel)}`, { from: real }]);
      img.block.src = `/${posix(rel)}`;
    } else if (!site.antora) files.push([`docs/${posix(rel)}`, { from: real }]);
    else {
      files.push([`modules/ROOT/images/${posix(rel)}`, { from: real }]);
      img.block.src = posix(rel);
    }
  }
  if (site.wiki) {
    // A [[wikilink]] to a doc of the folder: by file name, else title, case ignored; [[#heading]] is this page.
    const resolveWikilink = (t) => {
      const cut = t.indexOf('#');
      const page = (cut < 0 ? t : t.slice(0, cut)).trim();
      const to = page === '' ? d : byFile.get(wikiMatches(page, site.wikiPages)[0]?.file);
      return to ? toPage(site, to, cut < 0 ? '' : t.slice(cut + 1).trim()) : null;
    };
    files.push([`${site.names.get(d.id)}.md`, { data: wikiLinks(toMarkdown(copy, { callouts: 'github', resolveWikilink }), site.sentinel, site.targets) }]);
  } else if (site.docsify) {
    const doc = Array.isArray(copy) ? { blocks: copy } : copy;
    if (typeof doc.title !== 'string' || doc.title.trim() === '') doc.title = titleOf(d.doc, d.file);
    files.push([docsifyPage(d.id), { data: toMarkdown(doc, { callouts: 'github', frontMatter: true }) }]);
  } else if (site.gitbook) {
    files.push([gitbookPage(d.id), { data: gitbookDoc(blocksOf(copy), titleOf(d.doc, d.file)) }]);
  } else if (site.mdbook) {
    files.push([mdbookPage(d.id), { data: mdbookDoc(blocksOf(copy), titleOf(d.doc, d.file)) }]);
  } else if (site.vitepress) {
    files.push([vitepressPage(d.id), { data: vitepressDoc(copy, titleOf(d.doc, d.file)) }]);
  } else if (site.azure) {
    files.push([site.tree.pages.get(d.id), { data: azureDoc(blocksOf(copy)) }]);
  } else if (site.starlight) {
    files.push([starlightPage(d.id), { data: starlightMdx(copy, titleOf(d.doc, d.file), site.weights.get(d.id)) }]);
  } else if (site.hugo) {
    const doc = hugoFront(copy, d.id, titleOf(d.doc, d.file), site.weights.get(d.id), site.opts.menu);
    files.push([`content/${hugoPage(d.id, site.opts.bundles)}`, { data: toMarkdown(doc, { flavor: 'hugo' }).split(`ref "${site.root}/`).join('ref "/') }]);
  } else if (!site.antora) files.push([`docs/${d.id}.md`, { data: toMarkdown(copy, { callouts: site.to, frontMatter: true }) }]);
  else {
    anchorHeadings(blocksOf(copy));
    files.push([`modules/ROOT/pages/${d.id}.adoc`, { data: toAsciiDoc(copy).split(`xref:${site.via}`).join('xref:') }]);
  }
  return files;
}

/**
 * The site's files from `docs`: each page (from `pages`, file -> its files, filled for a doc not there) and the
 * nav file; `yml` is mkdocs.yml or antora.yml, written whatever is there. A number is the exit code of a failure.
 */
function siteFiles(site, docs, pages, io) {
  const byFile = new Map(docs.map((d) => [d.file, d]));
  const planned = new Map(); // site path -> { data } or { from }
  if (site.wiki) {
    // A wiki page's name, and so each link to it, follows every title: each page is rendered again.
    pages.clear();
    site.names = pageNames(docs.map((d) => ({ id: d.id, title: titleOf(d.doc, d.file) })), homeOf(docs));
    site.targets = [];
    site.wikiPages = wikiPages(docs);
  }
  if (site.obsidian) {
    // A note's name, and so each [[link]] to it, follows every title: each note is rendered again.
    pages.clear();
    site.notes = vaultNames(docs.map((d) => ({ id: d.id, title: titleOf(d.doc, d.file) })));
    site.wikiPages = wikiPages(docs);
  }
  if (site.notion) {
    // A page's name, and so each link to it and its images' folder, follows every title: each page is rendered again.
    pages.clear();
    site.tree = notionPages(docs.map((d) => ({ id: d.id, title: titleOf(d.doc, d.file) })));
  }
  const nav = navTree(docs.map((d) => ({ id: d.id, title: titleOf(d.doc, d.file) })));
  if (site.azure) {
    // A page's name and folder, and so each link to it, follows every title: each page is rendered again.
    pages.clear();
    site.tree = azurePages(docs.map((d) => ({ id: d.id, title: titleOf(d.doc, d.file) })), nav);
  }
  if (site.hugo || site.starlight) {
    // Each page's front matter holds its place in the outline (Hugo's weight, Starlight's sidebar.order), so each page is rendered again.
    pages.clear();
    site.weights = hugoWeights(nav);
  }
  if (site.docsify || site.gitbook || site.mdbook) {
    // Two docs, a/index.json and a/README.json, would share a/README.md; _sidebar.md (SUMMARY.md) is the site's.
    const taken = new Set([site.docsify ? '_sidebar.md' : 'SUMMARY.md']);
    for (const d of docs) {
      const page = docsifyPage(d.id);
      if (taken.has(page)) return io.stderr(`${shown(d.name)}: its page ${shown(page)} is another file's too; nothing written\n`), 1;
      taken.add(page);
    }
  }
  for (const d of docs) {
    if (!pages.has(d.file)) pages.set(d.file, pageFiles(site, d, byFile, io));
    for (const [rel, entry] of pages.get(d.file)) planned.set(rel, entry);
  }
  if (site.wiki) return { planned: planned.set('_Sidebar.md', { data: sidebar(nav, site.names) }), yml: null };
  if (site.hugo || site.notion) return { planned, yml: null };
  if (site.starlight) return { planned: planned.set('starlight-sidebar.json', { data: starlightSidebar(nav) }), yml: null };
  if (site.gitbook) return { planned: planned.set('SUMMARY.md', { data: gitbookSummary(nav) }), yml: null };
  if (site.mdbook) {
    // The book's title, authors and language are its top index doc's; the folder's name when it has none.
    const top = docs.find((d) => /^index$/i.test(d.id));
    const title = isMap(top?.doc) && typeof top.doc.title === 'string' && top.doc.title.trim() !== '' ? top.doc.title.trim() : path.basename(site.folder);
    planned.set('src/SUMMARY.md', { data: mdbookSummary(nav) });
    return { planned: planned.set('book.toml', { data: mdbookToml(title, isMap(top?.doc) ? top.doc.meta : null) }), yml: null };
  }
  if (site.vitepress) return { planned: planned.set('.vitepress/sidebar.json', { data: vitepressSidebar(nav) }), yml: null };
  if (site.azure) {
    for (const [rel, data] of site.tree.orders) planned.set(rel, { data });
    return { planned, yml: null };
  }
  if (site.obsidian) {
    // .obsidian/ is the vault's to edit once it is open: app.json is written when absent, or with --force.
    if (site.opts.force || !existsInside(site.out, '.obsidian/app.json')) planned.set('.obsidian/app.json', { data: APP_JSON });
    return { planned, yml: null };
  }
  if (site.docsify) {
    planned.set('_sidebar.md', { data: docsifySidebar(nav) });
    // index.html is the site's to edit: written when absent, or with --force.
    const home = docs.length && !planned.has('README.md') ? docsifyPage(docs[0].id) : '';
    if (site.opts.force || !existsInside(site.out, 'index.html')) planned.set('index.html', { data: docsifyHtml(site.name, home) });
    return { planned, yml: null };
  }
  if (site.ymlName === undefined) {
    planned.set('sidebars.js', { data: `// Written by portable-doc publish from the folder's outline.\nmodule.exports = ${JSON.stringify({ docs: sidebarItems(nav) }, null, 2)};\n` });
    return { planned, yml: null };
  }
  let old = null;
  try {
    old = readInside(site.out, site.ymlName, { encoding: 'utf8' });
  } catch (error) {
    if (error.code !== 'ENOENT') return io.stderr(`${shown(path.join(site.output, site.ymlName))}: cannot read: ${readWords(error)}\n`), 2;
  }
  if (!site.antora) return { planned, yml: mkdocsYml(old, `nav:\n${yamlNav(nav, '  ')}`, path.basename(site.folder)) };
  planned.set('modules/ROOT/nav.adoc', { data: `${adocNav(nav, 1)}\n` });
  return { planned, yml: antoraYml(old, site.name, site.version) };
}

/** --latest: the config's version folders as doc ids in `folder`, oldest first, and the latest folder's; a UsageError when one is not in it. */
function versionsIn(folder) {
  const config = readConfig(folder);
  if (!config?.versions) throw new UsageError('--latest needs versions in portable-doc.json, such as { "versions": { "folders": ["v1", "v2"] } }');
  const ids = config.versions.folders.map((name) => {
    const rel = path.relative(realOf(folder) ?? folder, path.resolve(config.dir, name));
    if (!inside(rel)) throw new UsageError(`--latest: the version folder ${shown(name)} is not in ${shown(folder)}`);
    return posix(rel);
  });
  return { ids, latest: path.posix.join(path.posix.dirname(ids.at(-1)), config.versions.latest) };
}

/** --latest: each older version's doc in `docs` led by a callout linking to its page in the newest version, when that has one. */
function addNotices(docs, { ids }) {
  const newest = ids.at(-1);
  const pages = newestPages(docs.filter((d) => d.id.startsWith(`${newest}/`)).map((d) => ({ ...d, rel: d.id.slice(newest.length + 1) })));
  docs.forEach((d, i) => {
    const old = ids.slice(0, -1).find((v) => d.id.startsWith(`${v}/`));
    const to = old === undefined ? undefined : pages.get(d.id.slice(old.length + 1));
    if (!to) return;
    const rel = posix(path.relative(path.dirname(d.file), to.file)).split('/').map(encodeURIComponent).join('/');
    const t = (value) => ({ type: 'text', value });
    const notice = { type: 'callout', tone: 'warning', content: [t(`This page is for ${path.posix.basename(old)}. `), { type: 'link', href: rel.startsWith('../') ? rel : `./${rel}`, children: [t(`Read it for ${path.posix.basename(newest)}`)] }, t('.')] };
    const doc = structuredClone(d.doc);
    blocksOf(doc).unshift(notice);
    docs[i] = { ...d, doc };
  });
}

/** --latest: each file of the newest version's pages written under the latest folder too, joined to siteFiles' `files`. */
function withLatest(site, files) {
  if (typeof files === 'number' || site.latest === null) return files;
  const from = `${LATEST_DIR[site.to]}${site.latest.ids.at(-1)}/`;
  for (const [rel, entry] of [...files.planned]) if (rel.startsWith(from)) files.planned.set(`${LATEST_DIR[site.to]}${site.latest.latest}/${rel.slice(from.length)}`, entry);
  return files;
}

/** --sitemap: sitemap.xml, and robots.txt when none is there (or --force), joined to siteFiles' `files` (or its exit code). */
function withSitemap(site, docs, files) {
  if (typeof files === 'number' || site.sitemap === null) return files;
  const { root, ext } = site.sitemap;
  const dir = SITEMAP_DIR[site.to];
  const pages = sitemapPages(docs.map((d) => ({ file: d.file, rel: `${d.id}.json`, dir: site.folder, doc: d.doc })), root, ext);
  for (const [name, text] of sitemapFiles(pages, root)) files.planned.set(dir + name, { data: text });
  if (site.opts.force || !existsInside(site.out, `${dir}robots.txt`)) files.planned.set(`${dir}robots.txt`, { data: robotsTxt(root) });
  return files;
}

/**
 * --clean: each file of the record that `keep` does not hold, as `stale`, or as `changed` when its bytes are not
 * what publish wrote (and no --force). Only a plain file inside the site folder, reached through no symlink. One that
 * is the same file as a kept one (a page renamed only by letter case, on a disk that folds case) is `same`: it stays.
 */
function staleFiles(site, record, keep) {
  const realOut = realOf(site.out);
  const stale = [];
  const changed = [];
  const same = [];
  let kept; // which file each kept name is, read when first needed
  const isKept = (rel) => {
    kept ??= new Set([...keep].map((k) => fileIdInside(site.out, k)).filter((id) => id !== null));
    return kept.has(fileIdInside(site.out, rel));
  };
  for (const [rel, hash] of Object.entries(record)) {
    const norm = path.normalize(rel);
    // Only a path publish could have written: none with a dot name (.git/HEAD), whatever the record says.
    if (keep.has(rel) || rel === RECORD || realOut === null || !inside(norm) || dotted(norm)) continue;
    // A symlink on its way, or at it: publish wrote none of those.
    if (insideFolder(site.out, norm) !== path.join(realOut, norm)) continue;
    try {
      if (!isFileInside(site.out, norm)) continue; // gone or a folder
      if (isKept(norm)) {
        same.push(rel);
        continue;
      }
      (sha(readInside(site.out, norm, { max: MAX_ASSET_BYTES })) === hash || site.opts.force ? stale : changed).push(rel);
    } catch {
      continue;
    }
  }
  return { stale, changed, same };
}

/**
 * Write each planned file whose bytes differ from the file there; one publish did not write, or that changed
 * since, is in the way (unless --force) and then nothing is written. Returns { code, wrote: [site paths] }.
 */
function writeSite(site, { planned, yml }, io, manifest = null) {
  const { out, output, opts } = site;
  const record = readRecord(out);
  const blocked = [];
  const had = new Map();
  for (const [rel, entry] of planned) {
    try {
      entry.bytes = entry.from === undefined ? Buffer.from(entry.data) : readInside(site.folder, entry.from, { max: MAX_ASSET_BYTES });
    } catch (error) {
      return io.stderr(`${shown(entry.from)}: cannot read: ${readWords(error)}\n`), { code: 2 };
    }
    try {
      had.set(rel, readInside(out, rel, { max: MAX_ASSET_BYTES }));
    } catch {
      continue; // not there: nothing in the way
    }
    if (!had.get(rel).equals(entry.bytes) && record[rel] !== sha(had.get(rel)) && !opts.force) blocked.push(rel);
  }
  for (const rel of blocked) io.stderr(`${shown(path.join(output, rel))}: publish did not write it, or it changed since; not overwritten (--force overwrites it)\n`);
  let clean = { stale: [], changed: [], same: [] };
  if (opts.clean && !existsInside(out, RECORD)) io.stderr(`${shown(output)}: no record of a last publish; --clean deletes nothing\n`);
  else if (opts.clean) clean = staleFiles(site, record, new Set([...planned.keys(), site.ymlName]));
  for (const rel of clean.changed) io.stderr(`${shown(path.join(output, rel))}: changed since publish wrote it; not deleted (--force deletes it)\n`);
  if (opts.dryRun) {
    const names = [...planned.keys(), ...(yml === null ? [] : [site.ymlName])].filter((rel) => !blocked.includes(rel));
    io.stdout(names.map((rel) => `would write ${shown(path.join(output, rel))}\n`).join('') + clean.stale.map((rel) => `would delete ${shown(path.join(output, rel))}\n`).join(''));
    return { code: blocked.length ? 1 : 0, wrote: [] };
  }
  if (blocked.length) return io.stderr('portable-doc publish: nothing written\n'), { code: 1, wrote: [] };
  const written = { ...record };
  for (const rel of clean.same) delete written[rel]; // its file is a kept one's, under that one's name
  const wrote = [];
  const put = (rel, data) => {
    try {
      if (readInside(out, rel, { max: MAX_ASSET_BYTES }).equals(data)) return false; // the same bytes: a site server sees no change
    } catch {
      /* not there yet */
    }
    writeInside(out, rel, data);
    return true;
  };
  for (const [rel, entry] of [...planned, ...(yml === null ? [] : [[site.ymlName, { bytes: Buffer.from(yml) }]])]) {
    try {
      if (put(rel, entry.bytes)) wrote.push(rel);
    } catch (error) {
      return io.stderr(`${shown(path.join(output, rel))}: cannot write: ${writeWords(error)}\n`), { code: 2, wrote };
    }
    written[rel] = sha(entry.bytes);
  }
  // --clean: a file the last publish wrote and this one did not goes, and each folder it leaves empty, up to the site folder.
  let failed = false;
  for (const rel of clean.stale) {
    try {
      removeInside(out, rel);
    } catch (error) {
      failed = true;
      io.stderr(`${shown(path.join(output, rel))}: cannot delete: ${writeWords(error)}\n`);
      continue;
    }
    delete written[rel];
    io.stdout(`${shown(path.join(output, rel))}: deleted, publish no longer writes it\n`);
    for (let dir = path.dirname(path.normalize(rel)); dir !== '.'; dir = path.dirname(dir)) {
      try {
        rmdirInside(out, dir); // only an empty folder goes
      } catch {
        break;
      }
    }
  }
  // A page gone (--prune) leaves the record too.
  for (const rel of Object.keys(written)) if (!planned.has(rel) && rel !== site.ymlName && !existsInside(out, rel)) delete written[rel];
  try {
    put(RECORD, Buffer.from(`${JSON.stringify(manifest === null ? { files: written } : { files: written, pages: manifest }, null, 2)}\n`));
  } catch (error) {
    return io.stderr(`${shown(path.join(output, RECORD))}: cannot write: ${writeWords(error)}\n`), { code: 2, wrote };
  }
  return { code: failed ? 2 : 0, wrote };
}

/**
 * --watch: after the first publish, publish each saved doc again: its page is rendered again (every page when a
 * doc comes or goes, as a link may now name a doc), the nav is rendered from the outline, and only files whose
 * bytes differ are written and named. A deleted doc's page stays, or goes with --prune. `hooks` as convert's.
 */
function watchSite(site, docs, pages, list, io, hooks) {
  let held = new Map(docs.map((d) => [d.file, d]));
  let ids = docs.map((d) => d.id).join('\n');
  const pageOf = (file) => {
    const id = posix(path.relative(site.folder, file)).replace(/\.json$/i, '');
    return path.join(site.out, site.wiki ? `${site.names.get(id) ?? `${id}.json.new`}.md` : site.antora ? `modules/ROOT/pages/${id}.adoc` : site.hugo ? `content/${hugoPage(id, site.opts.bundles)}` : site.starlight ? starlightPage(id) : site.vitepress ? vitepressPage(id) : site.mdbook ? path.join('src', docsifyPage(id)) : site.docsify || site.gitbook ? docsifyPage(id) : site.azure ? (site.tree.pages.get(id) ?? `${id}.json.new.md`) : site.obsidian ? (site.notes.get(id)?.file ?? `${id}.json.new.md`) : site.notion ? (site.tree.pages.get(id)?.file ?? `${id}.json.new.md`) : `docs/${id}.md`);
  };
  // A saved .json doc of the folder; never one under the site folder, so publish's own writes start nothing.
  const pick = (rel) => {
    const file = path.join(site.folder, rel);
    return /\.json$/i.test(rel) && path.basename(rel) !== CONFIG_FILE && !inside(path.relative(site.out, file)) ? file : undefined;
  };
  async function republish(saved) {
    let now = [];
    try {
      now = jsonFiles(site.folder).filter((f) => !inside(path.relative(site.out, path.resolve(f))));
    } catch (error) {
      if (!(error instanceof UsageError)) throw error; // no docs left
    }
    if (now.length > MAX_DOCS) return void io.stderr(`portable-doc publish: ${now.length} docs, more than ${MAX_DOCS}; not published\n`);
    const next = [];
    for (const file of now.map((f) => path.resolve(f))) {
      let d = held.get(file);
      if (d === undefined || file === saved) {
        const got = await docAt(file, site.folder, io);
        if (got.d) d = got.d;
        else if (d !== undefined) io.stderr(`${shown(d.name)}: not published again; its page keeps the last valid save\n`);
      }
      if (d !== undefined) next.push(d);
    }
    held = new Map(next.map((d) => [d.file, d]));
    const nextIds = next.map((d) => d.id).join('\n');
    if (nextIds !== ids) pages.clear(), (ids = nextIds);
    pages.delete(saved);
    const files = withSitemap(site, next, siteFiles(site, next, pages, io));
    if (typeof files === 'number') return;
    const { wrote } = writeSite(site, files, io);
    if (wrote.length) io.stdout(wrote.map((rel) => `${shown(path.join(site.output, rel))}: written\n`).join(''));
  }
  return untilStopped({ command: 'publish', root: site.folder, recursive: true, pick, inputs: list, target: pageOf, reconvert: republish, gone: republish, prune: site.opts.prune, io, ...hooks });
}

/** --tag-pages: `docs` with tags --index's pages as docs of the folder at tags/; true when a doc of its own is in the way. */
function withTagPages(docs, folder, given, io, tagged) {
  const { pages, skipped } = tagPages(docs, path.join(folder, 'tags'), readConfig(folder)?.lint?.tags);
  for (const tag of skipped) io.stderr(`portable-doc publish: ${shown(tag)} is not in lint.tags; no page published for it\n`);
  for (const p of pages) {
    const at = docs.findIndex((d) => d.file === p.file);
    const id = posix(path.relative(folder, p.file)).replace(/\.json$/i, '');
    const d = { file: p.file, name: path.join(given, `${id}.json`), doc: p.doc, id };
    tagged.add(p.file);
    if (at === -1) docs.push(d);
    else if (isMap(docs[at].doc) && isMap(docs[at].doc.meta) && docs[at].doc.meta.generated === true) docs[at] = d;
    else return io.stderr(`${shown(docs[at].name)}: a doc of the folder is where --tag-pages puts a tag page; nothing written\n`), true;
  }
  return false;
}

/** `hooks` ({ watch, clock, stopped }) replace fs.watch, the timers and Ctrl-C in tests of --watch. */
export async function run(args, io, hooks = {}) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.readme !== undefined) return publishReadme(files, opts, io);
  if (opts.check) throw new UsageError('--check goes with --readme');
  if (files.length !== 1) throw new UsageError('publish takes one folder');
  if (files[0] === '-' || !isFolder(files[0])) throw new UsageError(`publish reads a folder of docs; ${shown(files[0])} is not one`);
  if (!SITES.includes(opts.to)) throw new UsageError(`--to must be mkdocs, docusaurus, antora, github-wiki, hugo, docsify, obsidian, notion, starlight, gitbook, vitepress, azure-devops-wiki or mdbook${opts.to === undefined ? '' : `, not ${shown(opts.to)}`}`);
  if (opts.output === undefined || opts.output === '-') throw new UsageError('give the site folder to write with -o <folder>');
  if (opts.prune && !opts.watch) throw new UsageError('--prune goes with --watch');
  if (opts.watch && opts.tagPages) throw new UsageError('--tag-pages lists every doc, so it does not go with --watch');
  if (opts.watch && opts.incremental) throw new UsageError('--watch publishes only each saved doc again already, so --incremental does not go with it');
  if (opts.watch && opts.clean) throw new UsageError('--clean goes without --watch; --watch --prune removes a deleted doc\'s page');
  if (opts.watch && opts.dryRun) throw new UsageError('--watch writes the site on each save, so it does not go with --dry-run');
  const zipped = opts.to === 'notion' && /\.zip$/i.test(opts.output);
  if (zipped && opts.watch) throw new UsageError('--watch writes a folder; publish --to notion -o <folder> --watch');
  if (zipped && opts.clean) throw new UsageError('--clean cleans a site folder; a .zip is written whole each time');
  const folder = path.resolve(files[0]);
  const out = path.resolve(opts.output);
  if (out === folder) throw new UsageError('-o must not be the folder of docs itself');
  const antora = opts.to === 'antora';
  const hugo = opts.to === 'hugo';
  const docsify = opts.to === 'docsify';
  if (!hugo && (opts.bundles || opts.menu)) throw new UsageError('--bundles and --menu are for --to hugo');
  if (!docsify && opts.docsifyIds) throw new UsageError('--docsify-ids is for --to docsify');
  if (!antora && (opts.version !== undefined || (!docsify && opts.name !== undefined))) throw new UsageError('--name and --version are for --to antora; --name is for --to docsify too');
  const name = opts.name ?? (docsify ? path.basename(folder) : path.basename(folder).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|-+$/g, '') || 'docs');
  if (docsify && (name.trim() === '' || /[\n\r]/.test(name))) throw new UsageError('--name is one line of words');
  if (!docsify && !/^\w[\w.-]*$/.test(name)) throw new UsageError(`--name takes letters, digits, ., _ and -, not ${shown(name)}`);
  if (!opts.sitemap && !opts.search && (opts.baseUrl !== undefined || opts.ext !== undefined)) throw new UsageError('--base-url and --ext go with --sitemap or --search');
  if (opts.search && (SITEMAP_DIR[opts.to] === undefined || opts.watch)) throw new UsageError('--search is for mkdocs, docusaurus, hugo or docsify, and indexes every doc, so it does not go with --watch');
  if (opts.search && opts.baseUrl === undefined) throw new UsageError('--search needs --base-url, the address the pages live under');
  if (opts.sitemap && SITEMAP_DIR[opts.to] === undefined) throw new UsageError('--sitemap is for mkdocs, docusaurus, hugo or docsify: an Antora component, a GitHub wiki, an Obsidian vault or a Notion import is not served as it is');
  if (opts.sitemap && opts.baseUrl === undefined) throw new UsageError('--sitemap needs --base-url, the address the pages live under');
  const siteRoot = opts.sitemap || opts.search ? feedRoot(opts.baseUrl) : null;
  if (siteRoot === null && opts.baseUrl !== undefined) throw new UsageError(`--base-url takes an http or https address, not ${shown(opts.baseUrl)}`);
  const ext = opts.ext ?? '.html';
  if (!EXT.test(ext)) throw new UsageError(`--ext is an extension such as .html, or /, not ${shown(ext)}`);
  if (opts.latest && (LATEST_DIR[opts.to] === undefined || opts.watch)) throw new UsageError('--latest is for mkdocs, docusaurus, hugo or docsify, and does not go with --watch');
  const latest = opts.latest ? versionsIn(folder) : null;
  const version = opts.version ?? '~';
  if (version.trim() === '' || /[\n\r]/.test(version)) throw new UsageError('--version is one line of words');
  const list = jsonFiles(files[0]).filter((f) => !inside(path.relative(out, path.resolve(f))));
  if (list.length > MAX_DOCS) throw new UsageError(`${list.length} docs, more than ${MAX_DOCS} at once: publish a smaller folder`);
  const docs = [];
  let invalid = false;
  for (const file of list) {
    const got = await docAt(file, folder, io);
    if (got.code === 2) return 2;
    if (got.code === 1) invalid = true;
    else docs.push(got.d);
  }
  if (invalid) return io.stderr('portable-doc publish: nothing written, a doc is invalid\n'), 1;
  const tagged = new Set(); // --tag-pages' docs: they list other docs, so they are rendered on each publish
  if (opts.tagPages && withTagPages(docs, folder, files[0], io, tagged)) return 1;
  if (latest && docs.some((d) => d.id.startsWith(`${latest.latest}/`))) throw new UsageError(`--latest writes ${shown(latest.latest)}, a folder that holds docs already`);
  if (latest) addNotices(docs, latest);
  const search = opts.search ? searchFiles(docs, siteRoot, ext) : null;
  if (typeof search === 'string') return io.stderr(search), 2;
  if (search) addSearchLinks(docs, siteRoot);
  // Antora: the AsciiDoc writer keeps a relative link only when it starts ./, so each link to a doc
  // goes in under a ./ folder no doc can name, taken off once written: its xref is the component's.
  const via = `./.publish-${crypto.randomBytes(8).toString('hex')}/`;
  const ymlName = { mkdocs: 'mkdocs.yml', antora: 'antora.yml' }[opts.to];
  // GitHub wiki: each link to a doc goes in as an address no doc can hold, numbered, and comes out a [[link]] (publish-wiki.js).
  const sentinel = `https://publish-${crypto.randomBytes(8).toString('hex')}.invalid/`;
  // Hugo: each link to a doc goes in as ./<root>/<its page>.json, which the hugo writer makes a ref; <root>/ becomes / after.
  const root = `publish-${crypto.randomBytes(8).toString('hex')}`;
  const site = { opts, to: opts.to, antora, wiki: opts.to === 'github-wiki', hugo, docsify, obsidian: opts.to === 'obsidian', notion: opts.to === 'notion', starlight: opts.to === 'starlight', gitbook: opts.to === 'gitbook', vitepress: opts.to === 'vitepress', azure: opts.to === 'azure-devops-wiki', mdbook: opts.to === 'mdbook', via, sentinel, root, folder, realFolder: realOf(folder), out, output: opts.output, name, version, ymlName, sitemap: opts.sitemap ? { root: siteRoot, ext } : null, latest, config: readConfig(folder), tagged };
  const pages = new Map(); // doc file -> its page's files, kept for --watch
  const byFile = new Map(docs.map((d) => [d.file, d]));
  const heads = new Map(); // doc file -> the sha-256 of its id, title and headings, what a link to it follows
  const keys = new Map(docs.map((d) => [d.file, pageKey(site, d, byFile, heads)]));
  const kept = opts.incremental ? keepPages(site, docs, keys, pages) : new Map();
  const planned = withLatest(site, withSitemap(site, docs, siteFiles(site, docs, pages, io)));
  if (typeof planned === 'number') return planned;
  for (const [name, text] of search ?? []) planned.planned.set(SITEMAP_DIR[opts.to] + name, { data: text });
  // Each doc's page key and files, so the next --incremental knows which pages it can keep.
  const manifest = Object.fromEntries(docs.map((d) => [d.id, { key: keys.get(d.file), files: pages.get(d.file).map(([rel, e]) => [rel, e.from === undefined ? null : posix(path.relative(site.realFolder ?? folder, e.from))]) }]));
  const code = zipped ? writeNotionZip(site, planned.planned, io) : writeSite(site, planned, io, manifest).code;
  if (code !== 0 || opts.dryRun) return code;
  if (opts.incremental) {
    // A site that renders every page on each publish (its names or weights follow every title) keeps none.
    const skipped = [...kept].filter(([file, files]) => pages.get(file) === files).length;
    io.stderr(`${shown(opts.output)}: ${docs.length - skipped} page${docs.length - skipped === 1 ? '' : 's'} rendered, ${skipped} skipped as unchanged since the last publish\n`);
  }
  const pics = [...planned.planned.values()].filter((e) => e.from !== undefined).length;
  const app = planned.planned.has('.obsidian/app.json');
  const tail = hugo || site.notion ? '' : site.obsidian ? (app ? ' and .obsidian/app.json' : '') : docsify ? (planned.planned.has('index.html') ? ', _sidebar.md and index.html' : ' and _sidebar.md') : site.mdbook ? ', src/SUMMARY.md and book.toml' : ` and ${ymlName ?? (site.wiki ? '_Sidebar.md' : site.starlight ? 'starlight-sidebar.json' : site.gitbook ? 'SUMMARY.md' : site.vitepress ? '.vitepress/sidebar.json' : site.azure ? '.order files' : 'sidebars.js')}`;
  io.stderr(`${shown(opts.output)}: ${docs.length} page${docs.length === 1 ? '' : 's'}${hugo || site.notion || (site.obsidian && !app) ? ' and' : ','} ${pics} image${pics === 1 ? '' : 's'}${antora ? ', nav.adoc' : ''}${tail} written for ${opts.to}\n`);
  return opts.watch ? watchSite(site, docs, pages, list.map((f) => path.resolve(f)), io, hooks) : 0;
}

export const readme = `## Publish

\`\`\`console
$ npx portable-doc publish content --to mkdocs -o site
$ npx portable-doc publish content --to docusaurus -o website --dry-run
$ npx portable-doc publish content --to antora -o component --name harbour
$ npx portable-doc publish content --to github-wiki -o wiki
$ npx portable-doc publish content --to hugo -o site --menu
$ npx portable-doc publish content --to docsify -o site --name Harbour
$ npx portable-doc publish content --to obsidian -o vault
$ npx portable-doc publish content --to notion -o notion.zip
$ npx portable-doc publish content --to starlight -o site
$ npx portable-doc publish content --to gitbook -o space
$ npx portable-doc publish content --to vitepress -o site
$ npx portable-doc publish content --to azure-devops-wiki -o wiki
$ npx portable-doc publish content --to mdbook -o book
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
- \`--to obsidian\` writes an Obsidian vault: each doc as \`<path>/<Title>.md\`,
  its title made a safe file name (\`<Title 2>.md\` on a clash in its folder), by
  \`render --format markdown --flavor obsidian\` with YAML front matter (its
  title, and meta such as \`aliases\` and \`tags\`); a link or
  \`[[wikilink]]\` to a doc of the folder as \`[[Title]]\`,
  \`[[Title#Heading]]\` or \`[[Title|words]]\` (\`[[folder/Title]]\` when two
  notes share a title); each local image or linked file copied under
  \`attachments/\` with its address set to match; and
  \`.obsidian/app.json\` with wikilinks on and that attachment folder, written
  only when absent unless \`--force\`. \`import <vault> -o <folder>\` reads it back.
- \`--to notion\` writes the tree Notion's Markdown import takes (Notion is
  not called): each doc as \`<Title>.md\`, its title made a file name every
  platform takes (\`/\` and \`:\` as spaces, \`<Title 2>.md\` on a clash), led
  by its title as a \`#\` heading, by \`render --format markdown --flavor
  notion\` (callouts with emoji, toggles, checklists); a subfolder as the page
  of its \`index\` doc with its docs in a folder of the same name, as Notion
  nests subpages; each local image copied into a folder named for its page; a
  link to a doc of the folder as the relative path of its page
  (\`../Title.md\`). With \`-o <name>.zip\` it writes one zip, entries sorted
  at one fixed time, so the same docs give the same bytes; a file there that
  is not a zip is kept unless \`--force\`. \`import <folder> --notion\` reads
  the unzipped tree back.
- \`--to starlight\` writes an Astro Starlight content tree: each doc as
  \`src/content/docs/<name>.mdx\`, with front matter holding its title,
  \`meta.description\`, \`sidebar.order\` in the outline's order and
  \`meta.draft\`; callouts as \`:::note\`, \`:::tip\`, \`:::caution\` or
  \`:::danger\` asides (the title in brackets), tabs and code tabs as
  \`<Tabs><TabItem label>\`, cards as \`<CardGrid><Card>\` and steps as
  \`<Steps>\`, their import written once per page, the rest as \`render
  --format markdown\` writes it, and each \`{ } < >\` of the doc's words
  escaped so none of it runs as JSX; a link to a doc of the folder as its route,
  \`/folder/page/#anchor\`, lowercased, an index doc as its folder's; each
  local image copied beside its page; and \`starlight-sidebar.json\`, the
  \`sidebar\` to give \`starlight()\` in \`astro.config.mjs\` (the config is
  not written).
- \`--to gitbook\` writes a GitBook space to sync from git: each doc as
  \`<name>.md\` (a folder's index doc as its \`README.md\`, the top one the
  space's), led by its title as a \`#\` heading; callouts as
  \`{% hint style="info" %}\` (\`warning\`, \`danger\`, \`success\`), tabs and
  code tabs as \`{% tabs %}{% tab title="…" %}\`, expandables as
  \`<details>\`, the rest as \`render --format markdown\` writes it, each
  \`{%\` and \`{{\` of the doc's words escaped; a link to a doc of the folder
  as the relative path of its page; each local image under
  \`.gitbook/assets/\`; and \`SUMMARY.md\`, a link per page in the outline's
  order, a folder's pages nested under its index doc. \`import\` reads the
  pages' GitBook blocks back.
- \`--to vitepress\` writes a VitePress site source (no package is installed
  and nothing is built): each doc as \`<name>.md\` (an index doc as its
  folder's page, the top one the home page), with front matter holding its
  title and \`meta.description\`, led by its title as a \`#\` heading;
  callouts as \`::: tip\`, \`info\`, \`warning\` or \`danger\` containers with
  the title after, code tabs as \`::: code-group\` with \`[label]\` after each
  fence's language, tabs as sections, expandables as \`::: details\`, the rest
  as \`render --format markdown\` writes it; the body in a \`::: v-pre\`
  container so Vue reads no \`{{ }}\`, each \`<\` of the words as \`&lt;\` and
  code holding an \`@include\` as HTML, so VitePress imports no file; a link
  to a doc of the folder as its clean route, \`/folder/page#anchor\`; each
  local image under \`public/\`; and \`.vitepress/sidebar.json\`, the
  \`sidebar\` for \`.vitepress/config\` in the outline's order, a folder as a
  group (the config is not written).
- \`--to azure-devops-wiki\` writes the git tree of an Azure DevOps wiki:
  each doc as \`<Page-Name>.md\`, its title with spaces as hyphens and
  \`-\` \`%\` \`#\` encoded, a subfolder as its index doc's page with its
  docs in a folder of that name; contents blocks as \`[[_TOC_]]\`, diagrams
  as \`::: mermaid\`, the rest as \`render --format markdown\` writes it, each
  line-leading \`:::\` and \`#<digits>\` of the doc's words escaped; a link to
  a doc of the folder as its wiki path, \`/Parent/Child-Page#anchor\`; each
  local image under \`.attachments/\`; and a \`.order\` file per folder, its
  pages in the outline's order.
- \`--to mdbook\` writes an mdBook source, ready for \`mdbook build\` (mdbook
  is not run): each doc as \`src/<name>.md\` (a folder's index doc as its
  \`README.md\`), led by its title as a \`#\` heading, as \`render --format
  markdown\` writes it, callouts as quotes with a bold tone label (mdBook has
  no admonitions without plugins), each \`{{#\` of the doc's words escaped so
  mdBook includes no file; a link to a doc of the folder as the relative path
  of its chapter; each local image under \`src/\` beside its page;
  \`src/SUMMARY.md\`, the top index doc as the introduction, then a link per
  page in the outline's order, a folder's pages nested under its index doc;
  and \`book.toml\` with the top index doc's title (else the folder's name),
  \`meta.author\` as \`authors\` and \`meta.lang\` as \`language\`.
- It never overwrites a file it did not write, or one edited since: it names
  each and writes nothing, exit 1; \`--force\` overwrites them. It keeps what it
  wrote in \`.portable-doc-publish\` in the site folder, and writes a file only
  when its bytes differ. \`--dry-run\` lists the files it would write.
- \`--clean\` also deletes each file the last publish wrote, as that record
  lists it, that this one does not, such as a renamed or deleted doc's old
  page, and each folder that leaves empty. A file publish did not write is
  never touched, one changed since is kept unless \`--force\`, and no symlink
  is followed. With \`--dry-run\` it lists them; with no record it deletes
  nothing and says so.
- \`--incremental\` renders again only the pages whose doc changed since the
  last publish, or whose linked doc's title or headings did, and keeps the rest
  as written; a changed option, \`portable-doc.json\` or portable-doc version
  renders every page. The nav, sitemap, search index and tag pages are always
  written again, and it says how many pages it rendered and skipped. The site
  is the one a full publish writes, byte for byte.
- \`--watch\` keeps the site current while \`mkdocs serve\` or a site server runs:
  after the first publish it watches the folder as [\`watch\`](#watch) does
  (saves within 150 ms count as one) and publishes each saved doc again. Only
  files whose bytes differ are written, each named, so the page changes, and
  the nav file (\`mkdocs.yml\`, \`sidebars.js\`, \`nav.adoc\`, \`_Sidebar.md\`)
  only when a doc's title or the folder's order changes; a save that changes
  nothing writes nothing. A doc saved invalid keeps its last page. A deleted
  doc's page is left and named; \`--prune\` removes it. The site folder is
  never watched, even inside the docs folder. Ctrl-C stops it with exit 0.
- \`--sitemap --base-url <url>\` also writes \`sitemap.xml\`, each page's
  address under the URL (\`--ext\` as \`index\` takes it) with the day its doc
  last changed in git, and \`robots.txt\` naming it (one already there is
  kept unless \`--force\`), where the site serves its top: \`docs/\` for
  MkDocs, \`static/\` for Docusaurus and Hugo, the site folder for Docsify.
  Drafts and docs with \`meta.noindex\` are left out.
- \`--search --base-url <url>\` also writes \`search-index.json\`, as
  [\`index\`](#index) writes it, and \`search.html\` beside it, where
  \`--sitemap\` writes: a page with a labelled search box that ranks every
  section as \`search\` does, up to 20, each with its heading, page link and
  snippet, read from that file with the reader inline, no server. Each page
  opens with a Search link to \`search.html?q=\`. Drafts and docs with
  \`meta.noindex\` are left out; an index over 20 MB is refused (exit 2).
- \`--latest\` (MkDocs, Docusaurus, Hugo, Docsify) reads
  [\`versions\`](#versions) from \`portable-doc.json\`: it also writes the
  newest version's pages under the latest folder (default \`latest/\`), and
  opens each older version's page with a warning callout linking to the same
  page in the newest version, when that has one.
- \`--readme <doc>\` writes the repo's \`README.md\` (or \`-o <file>\`) from one
  doc in GitHub Markdown: callouts as alerts, diagrams as mermaid fences, the
  title as its \`#\` heading. Each relative link and image is made to resolve
  from the README's folder (\`./setup.json\` in \`docs/intro.json\` becomes
  \`./docs/setup.md\`, \`./img/a.png\` becomes \`./docs/img/a.png\`), and a
  comment at its top names the doc. \`--check\` writes nothing and exits 1 when
  the README is stale, for CI. A README with no such comment is replaced only
  with \`--force\`; a doc or README outside the repo (by real path, so no
  \`../\` or symlink out) is refused.
- An invalid doc writes nothing (exit 1). At most 10,000 docs; nothing outside
  the folder is read, and docs under the site folder are not published.`;
