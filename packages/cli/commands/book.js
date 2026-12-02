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
import { chapterPages, epubEntries } from '../epub.js';
import { bookMeta, takeAuthors } from '../book-meta.js';
import { images } from './images.js';
import { isRelative, target } from './links.js';
import { outline } from './outline.js';

export const order = 3.2;
export const synopsis = '<file or folder> -o <out.epub>';
export const summary = 'make an EPUB e-book from a doc or a folder of docs, with a contents list from the headings';
export const usage = `Usage: portable-doc book <file | folder> -o <out.epub> [--title <text>] [--author <name>]... [--lang <tag>] [--date <date>] [--cover <image>] [--force]

A folder stands for every .json doc under it, in file-name order, one chapter each.
  -o, --output <file>   the EPUB to write; never the input file
  --title <text>        the book's title; else the doc's title, or for a folder its name
  --author <name>       a writer of the book, once for each; else the first doc's meta.author or meta.authors
  --lang <tag>          the book's language, such as nb or en-GB; else the first doc's meta.lang, else en
  --date <date>         the book's date, such as 2026 or 2026-12-02; else the first doc's meta.date
  --cover <image>       a png or jpeg shown first as the cover; else the first doc's meta.cover, from its folder
  --force               make the book even when a doc fails validation
Local images are packed in; web images stay links.
Exit: 0 written, 1 a doc is invalid (without --force), 2 usage error (a cover that is not a readable png
or jpeg too), unreadable file, bad JSON, html asked for before @portable-doc/react is built, or an
output that cannot be written.`;

const flags = {
  '--output': 'output=',
  '-o': 'output=',
  '--title': 'title=',
  '--author': 'author=',
  '--lang': 'lang=',
  '--date': 'date=',
  '--cover': 'cover=',
  '--force': 'force',
};

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const titleOf = (doc, file) => (isMap(doc) && typeof doc.title === 'string' ? doc.title.trim() : '') || path.basename(file).replace(/\.json$/i, '');

const MEDIA = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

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
  const { rest, authors } = takeAuthors(args);
  const { files, opts } = parseArgs(flags, rest);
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
  const meta = bookMeta(docs[0], { ...opts, authors });
  if (meta.error) return io.stderr(meta.error), 2;
  if (meta.note) io.stderr(meta.note);
  const css = stylesheet();
  if (css === null) return io.stderr('portable-doc book: html needs @portable-doc/react built; run "npm run react:build" in the repo\n'), 2;
  const packed = new Map();
  const chapters = [];
  for (const { file, doc } of docs) {
    const r = await renderHtml(blocksOf(packImages(doc, file, packed, io)), { headingIds: true });
    if (r.missing) return io.stderr(`portable-doc book: ${r.missing}\n`), 2;
    const heads = outline(blocksOf(doc));
    const ids = anchors(heads);
    const { lang = meta.lang, dir } = pageLang(doc);
    chapters.push({ title: titleOf(doc, file), html: r.html, heads: heads.map((h, j) => ({ level: h.level, text: h.text, id: ids[j] })), lang, dir });
  }
  const pages = chapterPages(chapters);
  const title = opts.title?.trim() || (folder ? path.basename(path.resolve(files[0])) : titleOf(docs[0].doc, files[0]));
  const { authors: writers, lang, dir, date, cover } = meta;
  const hash = crypto.createHash('sha256').update(title).update(writers.join('\0')).update(pages.map((c) => c.data).join('\0'));
  if (cover) hash.update(cover.data);
  const hex = hash.digest('hex');
  const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  const book = zip(epubEntries({ title, lang, dir, uuid, modified: new Date().toISOString(), css, pages, images: [...packed.values()], authors: writers, date, cover }));
  try {
    fs.writeFileSync(opts.output, book);
  } catch (error) {
    return io.stderr(`${shown(opts.output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(opts.output)}: ${pages.length} chapter${pages.length === 1 ? '' : 's'}, ${packed.size} image${packed.size === 1 ? '' : 's'} packed${cover ? ', a cover' : ''}\n`);
  return 0;
}

export const readme = `## Book

\`\`\`console
$ npx portable-doc book guide.json -o guide.epub
$ npx portable-doc book docs/ -o handbook.epub --title "Handbook"
$ npx portable-doc book docs/ -o handbook.epub --cover cover.png --author "Ada" --author "Bo" --lang nb
\`\`\`

- Writes an EPUB 3 e-book that reads offline on a phone or an e-reader: one
  chapter per doc, made with the same renderer as \`render --format html
  --heading-ids\` and styled with \`paper-surface.css\`, and a contents list
  from the headings, each linked to its place in its chapter.
- A folder stands for every \`.json\` doc under it, in file-name order.
- The book's title is \`--title\`, else the doc's \`title\` (for a folder, the
  folder's name); each chapter's is its doc's \`title\`, else its file name.
- The writers, language, date and cover come from \`--author\` (once for each
  writer), \`--lang\`, \`--date\` and \`--cover\`, else from the first doc's
  \`meta.author\` or \`meta.authors\`, \`meta.lang\` (else \`en\`), \`meta.date\` and
  \`meta.cover\` (a path from the doc's folder), so a folder of docs with front
  matter needs no flags. A chapter with no \`meta.lang\` takes the book's.
- The cover, a png or jpeg, is packed as the cover image and shown on a page
  before the first chapter. A cover that is not a readable png or jpeg exits 2;
  no writer is fine.
- Local images (\`./img/map.png\`) are packed into the book; web images stay
  links. A local image that is not there, or not png, jpeg, gif, svg or webp, is
  named on stderr and left as it was.
- An invalid doc writes no book: its errors go to stderr and the exit is 1;
  \`--force\` makes it anyway. It loads the built renderer, so run \`npm run
  react:build\` once first; without it the command exits 2 and says what to run.`;
