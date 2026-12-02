// SPDX-License-Identifier: Apache-2.0
// `portable-doc book`: an EPUB 3 e-book from a doc, or a folder of docs one chapter each, with a contents list from the headings.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { UsageError, errorLine, moreLine, parseArgs, renderHtml, sameFile, stylesheet, writeWords } from '../shared.js';
import { isFolder, jsonFiles } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { anchors } from '../anchors.js';
import { pageLang } from '../page-lang.js';
import { shown } from '../words.js';
import { zip } from '../zip.js';
import { images } from './images.js';
import { isRelative, target } from './links.js';
import { outline } from './outline.js';
import { missLines, wikiPages, wikiResolver, wikilinkHtml } from '../wikilinks.js';

export const order = 3.2;
export const synopsis = '<file or folder> -o <out.epub>';
export const summary = 'make an EPUB e-book from a doc or a folder of docs, with a contents list from the headings';
export const usage = `Usage: portable-doc book <file | folder> -o <out.epub> [--title <text>] [--force]

A folder stands for every .json doc under it, in file-name order, one chapter each.
  -o, --output <file>   the EPUB to write; never the input file
  --title <text>        the book's title; else the doc's title, or for a folder its name
  --force               make the book even when a doc fails validation
Local images are packed in; web images stay links.
Exit: 0 written, 1 a doc is invalid (without --force), 2 usage error, unreadable file, bad JSON,
html asked for before @portable-doc/react is built, or an output that cannot be written.`;

const flags = { '--output': 'output=', '-o': 'output=', '--title': 'title=', '--force': 'force' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const titleOf = (doc, file) => (isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '') || path.basename(file).replace(/\.json$/i, '');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const MEDIA = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/** The renderer's HTML as XHTML: void tags closed, bare and unquoted attributes quoted, &nbsp; as a number, svg in its namespace. */
export function xhtml(html) {
  const tags = html.replace(/<([A-Za-z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/g, (_, name, attrs, closed) => {
    const list = [...attrs.matchAll(/([^\s=>/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g)].map(([, a, v]) => ` ${a}=${v === undefined ? `"${a}"` : /^["']/.test(v) ? v : `"${v}"`}`);
    if (name.toLowerCase() === 'svg' && !list.some((a) => a.startsWith(' xmlns='))) list.push(' xmlns="http://www.w3.org/2000/svg"');
    return `<${name}${list.join('')}${closed || VOID.has(name.toLowerCase()) ? '/' : ''}>`;
  });
  return tags.replace(/&nbsp;/g, '&#160;').replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;');
}

/** Headings nested by level as an EPUB nav <ol>: items [{ level, html }]; a deeper heading goes under the one before it. */
function nested(items) {
  const root = { children: [] };
  const stack = [{ level: 0, node: root }];
  for (const item of items) {
    while (stack.at(-1).level >= item.level) stack.pop();
    const node = { html: item.html, children: [] };
    stack.at(-1).node.children.push(node);
    stack.push({ level: item.level, node });
  }
  const list = (nodes) => `<ol>${nodes.map((n) => `<li>${n.html}${n.children.length ? list(n.children) : ''}</li>`).join('')}</ol>`;
  return root.children.length ? list(root.children) : '';
}

const page = ({ title, lang, dir, body, head = '' }) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${esc(lang)}" xml:lang="${esc(lang)}"${dir ? ` dir="${esc(dir)}"` : ''}>
<head>
<meta charset="utf-8"/>
<title>${esc(title)}</title>
${head}</head>
<body>
${body}</body>
</html>
`;

const CONTAINER = `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles>
<rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/>
</rootfiles>
</container>
`;

// Each local image in `doc` copied into the book as images/image-N.ext and its src pointed there; a doc is cloned first.
// A file not there, or of a type an EPUB cannot hold, stays as it was and is named on stderr.
function packImages(doc, file, packed, io) {
  const copy = structuredClone(doc);
  for (const img of images(blocksOf(copy))) {
    if (img.type === 'field-image' || !isRelative(img.src)) continue;
    const at = path.resolve(path.dirname(file), target(img.src));
    const media = MEDIA[path.extname(at).toLowerCase()];
    let entry = packed.get(at);
    if (!entry) {
      if (!media) {
        io.stderr(`${shown(file)}: image ${shown(img.src)} at ${img.path} is not png, jpeg, gif, svg or webp; left as a link\n`);
        continue;
      }
      let data;
      try {
        data = fs.readFileSync(at);
      } catch {
        io.stderr(`${shown(file)}: image ${shown(img.src)} at ${img.path} is not there; left as a link\n`);
        continue;
      }
      entry = { name: `images/image-${packed.size + 1}${path.extname(at).toLowerCase()}`, data, media };
      packed.set(at, entry);
    }
    img.block.src = `./${entry.name}`;
  }
  return copy;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('book takes one file or folder');
  if (files[0] === '-') throw new UsageError('book reads a file or folder, not stdin');
  if (opts.output === undefined || opts.output === '-') throw new UsageError('give the EPUB to write with -o <out.epub>');
  if (opts.title !== undefined && opts.title.trim() === '') throw new UsageError('--title takes some text');
  const folder = isFolder(files[0]);
  const list = folder ? jsonFiles(files[0]) : files;
  if (list.some((f) => sameFile(f, opts.output))) throw new UsageError('-o would overwrite an input file');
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
    docs.push({ file, doc: input.doc });
  }
  if (invalid && !opts.force) return io.stderr(`portable-doc book: no book written, a doc is invalid (--force makes it anyway)\n`), 1;
  const css = stylesheet();
  if (css === null) return io.stderr('portable-doc book: html needs @portable-doc/react built; run "npm run react:build" in the repo\n'), 2;
  const packed = new Map();
  const chapters = [];
  // Each [[Target]] naming a doc of the book links to its chapter (by title, file name or Target#heading).
  const pages = wikiPages(docs);
  for (const [i, { file, doc }] of docs.entries()) {
    const wiki = wikiResolver(pages, pages[i], (p) => `chapter-${pages.indexOf(p) + 1}.xhtml`);
    const r = await renderHtml(blocksOf(packImages(doc, file, packed, io)), { headingIds: true, wikilink: wikilinkHtml(wiki.resolve) });
    io.stderr(missLines(shown(file), wiki.misses()));
    if (r.missing) return io.stderr(`portable-doc book: ${r.missing}\n`), 2;
    const name = `chapter-${i + 1}.xhtml`;
    const title = titleOf(doc, file);
    const heads = outline(blocksOf(doc));
    const ids = anchors(heads);
    const body = xhtml(r.html);
    const { lang = 'en', dir } = pageLang(doc);
    const toc = nested(heads.map((h, j) => ({ level: h.level, html: `<a href="${name}#${esc(encodeURIComponent(ids[j]))}">${esc(h.text || ids[j])}</a>` })));
    chapters.push({ name, body, toc: `<a href="${name}">${esc(title)}</a>${toc}`, svg: /<svg\b/.test(body), data: page({ title, lang, dir, body, head: '<link rel="stylesheet" type="text/css" href="style.css"/>\n' }) });
  }
  const title = opts.title?.trim() || (folder ? path.basename(path.resolve(files[0])) : titleOf(docs[0].doc, files[0]));
  const lang = pageLang(docs[0].doc).lang ?? 'en';
  const nav = page({ title, lang, body: `<nav epub:type="toc" id="toc">\n<h1>${esc(title)}</h1>\n<ol>${chapters.map((c) => `<li>${c.toc}</li>`).join('')}</ol>\n</nav>\n` });
  const hash = crypto.createHash('sha256').update(title).update(chapters.map((c) => c.data).join('\0')).digest('hex');
  const uuid = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const items = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="style" href="style.css" media-type="text/css"/>',
    ...chapters.map((c, i) => `<item id="chapter-${i + 1}" href="${c.name}" media-type="application/xhtml+xml"${c.svg ? ' properties="svg"' : ''}/>`),
    ...[...packed.values()].map((p, i) => `<item id="image-${i + 1}" href="${p.name}" media-type="${p.media}"/>`),
  ];
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="${esc(lang)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="book-id">urn:uuid:${uuid}</dc:identifier>
<dc:title>${esc(title)}</dc:title>
<dc:language>${esc(lang)}</dc:language>
<meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
</metadata>
<manifest>
${items.join('\n')}
</manifest>
<spine>
${chapters.map((_, i) => `<itemref idref="chapter-${i + 1}"/>`).join('\n')}
</spine>
</package>
`;
  const book = zip([
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: CONTAINER },
    { name: 'EPUB/package.opf', data: opf },
    { name: 'EPUB/nav.xhtml', data: nav },
    { name: 'EPUB/style.css', data: css },
    ...chapters.map((c) => ({ name: `EPUB/${c.name}`, data: c.data })),
    ...[...packed.values()].map((p) => ({ name: `EPUB/${p.name}`, data: p.data })),
  ]);
  try {
    fs.writeFileSync(opts.output, book);
  } catch (error) {
    return io.stderr(`${shown(opts.output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(opts.output)}: ${chapters.length} chapter${chapters.length === 1 ? '' : 's'}, ${packed.size} image${packed.size === 1 ? '' : 's'} packed\n`);
  return 0;
}

export const readme = `## Book

\`\`\`console
$ npx portable-doc book guide.json -o guide.epub
$ npx portable-doc book docs/ -o handbook.epub --title "Handbook"
\`\`\`

- Writes an EPUB 3 e-book that reads offline on a phone or an e-reader: one
  chapter per doc, made with the same renderer as \`render --format html
  --heading-ids\` and styled with \`paper-surface.css\`, and a contents list
  from the headings, each linked to its place in its chapter.
- A folder stands for every \`.json\` doc under it, in file-name order.
- The book's title is \`--title\`, else the doc's \`title\` (for a folder, the
  folder's name); each chapter's is its doc's \`title\`, else its file name. The
  language is the first doc's \`meta.lang\`, else \`en\`.
- Each \`[[Target]]\` naming a doc of the book (by title, file name or
  \`Target#heading\`, as \`links --check\` matches them) links to its chapter,
  words kept; one that matches none stays as written and is listed on stderr
  with the nearest name.
- Local images (\`./img/map.png\`) are packed into the book; web images stay
  links. A local image that is not there, or not png, jpeg, gif, svg or webp, is
  named on stderr and left as it was.
- An invalid doc writes no book: its errors go to stderr and the exit is 1;
  \`--force\` makes it anyway. It loads the built renderer, so run \`npm run
  react:build\` once first; without it the command exits 2 and says what to run.`;
