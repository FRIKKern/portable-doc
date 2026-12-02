// SPDX-License-Identifier: Apache-2.0
// `portable-doc book`: an EPUB 3 e-book from a doc, or a folder of docs one chapter each, with a contents list from the headings.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { UsageError, errorLine, moreLine, parseArgs, readWords, renderHtml, sameFile, stylesheet, writeWords } from '../shared.js';
import { isFolder, jsonFiles } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { anchors } from '../anchors.js';
import { pageLang } from '../page-lang.js';
import { shown } from '../words.js';
import { zip } from '../zip.js';
import { bookModified, chapterPages, epubEntries } from '../epub.js';
import { checkEpub } from '../epub-check.js';
import { fileImageSize } from '../image-size.js';
import { images } from './images.js';
import { isRelative, target } from './links.js';
import { outline } from './outline.js';
import { wikiPages } from '../wikilinks.js';
import { htmlWikilink, unmatchedLines, wikiResolver } from '../wikilink-links.js';

export const order = 3.2;
export const synopsis = '<file or folder> -o <out.epub>';
export const summary = 'make an EPUB e-book from a doc or a folder of docs, with a contents list from the headings';
export const usage = `Usage: portable-doc book <file | folder> -o <out.epub> [--title <text>] [--cover <image>]
                         [--author <name>]... [--lang <tag>] [--date <date>] [--force] [--verify]
       portable-doc book --check <book.epub>

A folder stands for every .json doc under it, in file-name order, one chapter each.
  -o, --output <file>   the EPUB to write; never the input file
  --title <text>        the book's title; else the doc's title, or for a folder its name
  --cover <image>       a png or jpeg cover: the cover image and a cover page first; else the first
                        doc's meta.cover, a path from that doc
  --author <name>       a creator of the book, given again for each more; else the first doc's
                        meta.author or meta.authors; none is fine
  --lang <tag>          the book's language, such as nb; else the first doc's meta.lang, else en
  --date <date>         the book's date, as 2026-12-01; else the first doc's meta.date
  --force               make the book even when a doc fails validation
  --verify              check the book just written, as --check does
  --check               check an EPUB instead of writing one: mimetype first, stored and exact; the
                        container's package; each manifest file there and each XHTML page listed;
                        unique ids; the spine; one nav, its links and fragments found, each landmark
                        typed; each noteref's note found and marked a footnote; the metadata; each
                        XHTML page well-formed XML. A structural check, not epubcheck.
Each problem is named on stderr with the file inside the book.
Local images are packed in; web images stay links. A [[Target]] wikilink naming a chapter's doc (title,
file name, Target#heading) links to that chapter; an unmatched one stays as written and is listed on stderr.
Footnote markers [n] become pop-up notes; the nav holds landmarks and, past one chapter, a page list; the
package carries accessibility metadata.
Exit: 0 written (or checked sound), 1 a doc is invalid (without --force) or the check found a problem,
2 usage error, unreadable file, bad JSON, html asked for before @portable-doc/react is built,
or an output that cannot be written.`;

const flags = { '--output': 'output=', '-o': 'output=', '--title': 'title=', '--cover': 'cover=', '--lang': 'lang=', '--date': 'date=', '--force': 'force', '--verify': 'verify', '--check': 'check' };

// `args` with each --author <name> (or --author=<name>) taken out, before --: { rest, authors }.
function takeAuthors(args) {
  const rest = [];
  const authors = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') {
      rest.push(...args.slice(i));
      break;
    }
    if (arg !== '--author' && !arg.startsWith('--author=')) {
      rest.push(arg);
      continue;
    }
    const value = arg === '--author' ? args[++i] : arg.slice('--author='.length);
    if (value === undefined || value.trim() === '') throw new UsageError('--author needs a name');
    if (arg === '--author' && value.startsWith('-')) throw new UsageError(`--author needs a name; for one that starts with -, write --author=${shown(value)}`);
    authors.push(value.trim());
  }
  return { rest, authors };
}

// A day, or a day with a time and a zone, as dc:date takes it.
const DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/;
const COVER_TYPES = { png: { ext: '.png', media: 'image/png' }, jpeg: { ext: '.jpg', media: 'image/jpeg' } };

// The cover at `at` as an epubEntries coverImage; a file that is not a readable png or jpeg is a usage error naming `given`.
function readCover(at, given) {
  let size;
  let data;
  try {
    size = fileImageSize(at);
    data = fs.readFileSync(at);
  } catch (error) {
    throw new UsageError(`cover ${shown(given)}: cannot read: ${readWords(error)}`);
  }
  const type = size && COVER_TYPES[size.type];
  if (!type) throw new UsageError(`cover ${shown(given)} is not a png or jpeg image`);
  return { name: `cover${type.ext}`, data, media: type.media, width: size.width, height: size.height };
}

// The book's authors, language, date and cover from the first doc's meta, each one its flag does not give.
function metaOf(doc) {
  const meta = isMap(doc) && isMap(doc.meta) ? doc.meta : {};
  const name = (a) => (typeof a === 'string' ? a.trim() : isMap(a) && typeof a.name === 'string' ? a.name.trim() : '');
  const authors = [meta.author, ...(Array.isArray(meta.authors) ? meta.authors : [])].map(name).filter(Boolean);
  const date = typeof meta.date === 'string' && DATE.test(meta.date.trim()) ? meta.date.trim() : undefined;
  const cover = typeof meta.cover === 'string' && meta.cover.trim() ? meta.cover.trim() : undefined;
  return { authors: [...new Set(authors)], date, cover };
}

// The check's problems on stderr, each as "book.epub: file-in-book: what"; 1 when there is one, else 0.
function report(name, bytes, io) {
  const problems = checkEpub(bytes);
  for (const p of problems) io.stderr(`${shown(name)}: ${p.file ? `${shown(p.file)}: ` : ''}${shown(p.message)}\n`);
  io.stderr(problems.length ? `${shown(name)}: ${problems.length} problem${problems.length === 1 ? '' : 's'} found\n` : `${shown(name)}: sound (a structural check, not epubcheck)\n`);
  return problems.length ? 1 : 0;
}

function check(files, opts, io) {
  const writing = ['output', 'title', 'cover', 'lang', 'date', 'force', 'verify'].some((k) => opts[k] !== undefined) || opts.authors.length;
  if (writing) throw new UsageError('--check reads a book; it takes no -o, --title, --cover, --author, --lang, --date, --force or --verify');
  if (files.length !== 1) throw new UsageError('book --check takes one EPUB file');
  if (files[0] === '-') throw new UsageError('book --check reads a file, not stdin');
  let bytes;
  try {
    bytes = fs.readFileSync(files[0]);
  } catch (error) {
    return io.stderr(`${shown(files[0])}: cannot read: ${readWords(error)}\n`), 2;
  }
  return report(files[0], bytes, io);
}

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
// The texts of the doc's first footnote block, the note an [n] marker names at n - 1.
function notesOf(doc) {
  const notes = blocksOf(doc).find((b) => isMap(b) && b.type === 'footnote')?.notes;
  return Array.isArray(notes) ? notes.map((n) => (isMap(n) && typeof n.text === 'string' ? n.text : '')) : [];
}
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
  opts.authors = authors;
  if (opts.check) return check(files, opts, io);
  if (files.length !== 1) throw new UsageError('book takes one file or folder');
  if (files[0] === '-') throw new UsageError('book reads a file or folder, not stdin');
  if (opts.output === undefined || opts.output === '-') throw new UsageError('give the EPUB to write with -o <out.epub>');
  if (opts.title !== undefined && opts.title.trim() === '') throw new UsageError('--title takes some text');
  if (opts.lang !== undefined && pageLang({ meta: { lang: opts.lang } }).lang === undefined) throw new UsageError(`--lang takes a language tag, such as en or nb-NO, not ${shown(opts.lang)}`);
  if (opts.date !== undefined && !DATE.test(opts.date)) throw new UsageError(`--date takes a date, such as 2026-12-01, not ${shown(opts.date)}`);
  const flagCover = opts.cover === undefined ? undefined : readCover(opts.cover, opts.cover);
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
  const first = metaOf(docs[0].doc);
  const lang = opts.lang ?? pageLang(docs[0].doc).lang ?? 'en';
  const coverImage = flagCover ?? (first.cover === undefined ? undefined : readCover(isRelative(first.cover) ? path.resolve(path.dirname(list[0]), target(first.cover)) : first.cover, first.cover));
  const packed = new Map();
  const chapters = [];
  // Each chapter's wikilinks, matched among the book's docs as links --check matches them, link to their chapter.
  const named = wikiPages(docs);
  const hrefOf = (p) => `chapter-${named.indexOf(p) + 1}.xhtml`;
  for (const [i, { file, doc }] of docs.entries()) {
    for (const line of unmatchedLines(shown(file), file, doc, named)) io.stderr(line);
    const wikilink = htmlWikilink(wikiResolver(named, named[i], hrefOf));
    const r = await renderHtml(blocksOf(packImages(doc, file, packed, io)), { headingIds: true, wikilink });
    if (r.missing) return io.stderr(`portable-doc book: ${r.missing}\n`), 2;
    const heads = outline(blocksOf(doc));
    const ids = anchors(heads);
    const own = pageLang(doc);
    chapters.push({ title: titleOf(doc, file), html: r.html, heads: heads.map((h, j) => ({ level: h.level, text: h.text, id: ids[j] })), lang: own.lang ?? lang, dir: own.dir, notes: notesOf(doc) });
  }
  const pages = chapterPages(chapters);
  const title = opts.title?.trim() || (folder ? path.basename(path.resolve(files[0])) : titleOf(docs[0].doc, files[0]));
  const hash = crypto.createHash('sha256').update(title).update(pages.map((c) => c.data).join('\0')).digest('hex');
  const uuid = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const book = zip(epubEntries({ title, lang, dir: pageLang(docs[0].doc).dir, authors: opts.authors.length ? opts.authors : first.authors, date: opts.date ?? first.date, coverImage, uuid, modified: bookModified(docs.map((d) => d.doc), process.env.SOURCE_DATE_EPOCH), css, pages, images: [...packed.values()] }));
  try {
    fs.writeFileSync(opts.output, book);
  } catch (error) {
    return io.stderr(`${shown(opts.output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(opts.output)}: ${pages.length} chapter${pages.length === 1 ? '' : 's'}, ${packed.size} image${packed.size === 1 ? '' : 's'} packed\n`);
  return opts.verify ? report(opts.output, book, io) : 0;
}

export const readme = `## Book

\`\`\`console
$ npx portable-doc book guide.json -o guide.epub
$ npx portable-doc book docs/ -o handbook.epub --title "Handbook"
$ npx portable-doc book docs/ -o handbook.epub --cover cover.png --author "Kari Nordmann"
\`\`\`

- Writes an EPUB 3 e-book that reads offline on a phone or an e-reader: one
  chapter per doc, made with the same renderer as \`render --format html
  --heading-ids\` and styled with \`paper-surface.css\`, and a contents list
  from the headings, each linked to its place in its chapter.
- A folder stands for every \`.json\` doc under it, in file-name order.
- The book's title is \`--title\`, else the doc's \`title\` (for a folder, the
  folder's name); each chapter's is its doc's \`title\`, else its file name. The
  language is \`--lang\`, else the first doc's \`meta.lang\`, else \`en\`; a chapter
  with no \`meta.lang\` of its own takes the book's.
- The first doc's meta fills in what no flag gives, so a folder of docs with
  front matter needs no flags: \`--author\` (given once per author) else
  \`meta.author\` or \`meta.authors\`, each a \`dc:creator\`, none is fine; \`--date\`
  else \`meta.date\`, as \`dc:date\`; \`--cover\` else \`meta.cover\`, a path from that
  doc. The cover, a png or jpeg, is packed as the cover image with a cover page
  first in the spine; a cover that is not a readable png or jpeg is a usage
  error and the exit is 2.
- A \`[[Target]]\` wikilink that names one of the book's docs, as \`links
  --check\` matches it (its title or file name, \`[[Target#heading]]\` a
  heading or block id in it), links to that doc's chapter, its words kept, so
  the notes read as linked pages. One that names none stays as written and is
  listed on stderr with the nearest real one.
- Local images (\`./img/map.png\`) are packed into the book; web images stay
  links. A local image that is not there, or not png, jpeg, gif, svg or webp, is
  named on stderr and left as it was.
- An invalid doc writes no book: its errors go to stderr and the exit is 1;
  \`--force\` makes it anyway. It loads the built renderer, so run \`npm run
  react:build\` once first; without it the command exits 2 and says what to run.
- \`book --check book.epub\` checks an EPUB's structure: the mimetype first,
  stored and exact, every manifest file there, unique ids, the spine, one nav
  whose links and fragments are found, the metadata, and each XHTML page as
  XML. Each problem is named with its file inside the book and the exit is 1.
  \`--verify\` runs the same check on the book just written. It is a structural
  check, not epubcheck.`;
