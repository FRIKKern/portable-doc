// SPDX-License-Identifier: Apache-2.0
// `portable-doc book`: an EPUB 3 e-book from a doc, or a folder of docs one chapter each, with a contents list from the headings.

import crypto from 'node:crypto';
import path from 'node:path';
import { MAX_ASSET_BYTES, insideFolder, readFileGiven, readInside, writeFileGiven } from '../inside-folder.js';
import { validate } from '@portable-doc/validate';
import { UsageError, errorLine, moreLine, parseArgs, readWords, renderHtml, sameFile, stylesheet, writeWords } from '../shared.js';
import { isFolder, jsonFiles } from '../check.js';
import { loadDoc } from '../load-doc.js';
import { anchors } from '../anchors.js';
import { pageLang } from '../page-lang.js';
import { shown } from '../words.js';
import { zip } from '../zip.js';
import { ISO, bookModified, chapterPages, epubEntries } from '../epub.js';
import { imageSize } from '../image-size.js';
import { checkEpub } from '../epub-check.js';
import { images } from './images.js';
import { isRelative, target } from './links.js';
import { outline } from './outline.js';
import { wikiPages } from '../wikilinks.js';
import { htmlWikilink, unmatchedLines, wikiResolver } from '../wikilink-links.js';

export const order = 3.2;
export const synopsis = '<file or folder> -o <out.epub>';
export const summary = 'make an EPUB e-book from a doc or a folder of docs, with a contents list from the headings';
export const usage = `Usage: portable-doc book <file | folder> -o <out.epub> [--title <text>] [--author <name>]... [--cover <image>]
         [--lang <tag>] [--date <yyyy-mm-dd>] [--force] [--verify]
       portable-doc book --check <book.epub>

A folder stands for every .json doc under it, in file-name order, one chapter each.
  -o, --output <file>   the EPUB to write; never the input file
  --title <text>        the book's title; else the doc's title, or for a folder its name
  --author <name>       a writer of the book, given once per writer; else the first doc's meta.author
                        or meta.authors; none is fine
  --cover <image>       a png or jpeg shown as the cover, a cover page first; else the first doc's
                        meta.cover, a path from that doc's folder
  --lang <tag>          the book's language, such as nb; else the first doc's meta.lang, else en
  --date <yyyy-mm-dd>   the book's date; else the first doc's meta.date
  --force               make the book even when a doc fails validation
  --verify              check the book just written, as --check does
  --check               check an EPUB instead of writing one: mimetype first, stored and exact; the
                        container's package; each manifest file there and each XHTML page listed;
                        unique ids; the spine; one nav, its links and fragments found, each landmark
                        typed; each noteref's note found and marked a footnote; the metadata; each
                        XHTML page well-formed XML. A structural check, not epubcheck.
Each problem is named on stderr with the file inside the book.
Local images and base64 data: images are packed in; web images stay links. A [[Target]] wikilink naming
a chapter's doc (title, file name, Target#heading) links to that chapter; an unmatched one stays as written
and is listed on stderr.
Footnote markers [n] become pop-up notes; the nav holds landmarks and, past one chapter, a page list; the
package carries accessibility metadata.
Exit: 0 written (or checked sound), 1 a doc is invalid (without --force) or the check found a problem,
2 usage error, unreadable file, bad JSON, html asked for before @portable-doc/react is built,
or an output that cannot be written.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--title': 'title=', '--author': 'author=', '--cover': 'cover=', '--lang': 'lang=', '--date': 'date=', '--force': 'force', '--verify': 'verify', '--check': 'check' };
const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;

// Each --author, which may be given more than once, out of the arguments; the rest as they were. It stays in
// flags only so a near miss such as --autor is named.
function takeAuthors(args) {
  const authors = [];
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') return { authors, rest: [...rest, ...args.slice(i)] };
    if (a !== '--author' && !a.startsWith('--author=')) {
      rest.push(a);
      continue;
    }
    const value = a === '--author' ? args[++i] : a.slice('--author='.length);
    if (value === undefined || value.trim() === '' || (a === '--author' && value.startsWith('-'))) throw new UsageError('--author needs a name; for one that starts with -, write --author=<name>');
    authors.push(value.trim());
  }
  return { authors, rest };
}

/** The cover `data` as { name, data, media, width, height }, the book's cover item; null when it is not a png or jpeg. */
export function coverImage(data) {
  const size = imageSize(data);
  if (!size || (size.type !== 'png' && size.type !== 'jpeg')) return null;
  const ext = size.type === 'png' ? 'png' : 'jpg';
  return { name: `images/cover.${ext}`, data, media: `image/${size.type}`, width: size.width, height: size.height };
}

// The cover at `at` (read by `read`, the file given by default), as coverImage gives it; a file that is not a readable png or jpeg is a usage error.
function readCover(at, said, read = () => readFileGiven(at)) {
  let data;
  try {
    data = read();
  } catch (error) {
    throw new UsageError(`${said} ${shown(at)}: cannot read: ${readWords(error)}`);
  }
  const cover = coverImage(data);
  if (!cover) throw new UsageError(`${said} ${shown(at)} is not a png or jpeg image`);
  return cover;
}

const metaOf = (doc) => (isMap(doc) && isMap(doc.meta) ? doc.meta : {});
const names = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v : []).map((n) => (isMap(n) ? n.name : n)).filter((n) => typeof n === 'string' && n.trim()).map((n) => n.trim());

// The check's problems on stderr, each as "book.epub: file-in-book: what"; 1 when there is one, else 0.
function report(name, bytes, io) {
  const problems = checkEpub(bytes);
  for (const p of problems) io.stderr(`${shown(name)}: ${p.file ? `${shown(p.file)}: ` : ''}${shown(p.message)}\n`);
  io.stderr(problems.length ? `${shown(name)}: ${problems.length} problem${problems.length === 1 ? '' : 's'} found\n` : `${shown(name)}: sound (a structural check, not epubcheck)\n`);
  return problems.length ? 1 : 0;
}

function check(files, opts, io) {
  if (opts.output !== undefined || opts.title !== undefined || opts.cover !== undefined || opts.lang !== undefined || opts.date !== undefined || opts.authors.length || opts.force || opts.verify) {
    throw new UsageError('--check reads a book; it takes no -o, --title, --author, --cover, --lang, --date, --force or --verify');
  }
  if (files.length !== 1) throw new UsageError('book --check takes one EPUB file');
  if (files[0] === '-') throw new UsageError('book --check reads a file, not stdin');
  let bytes;
  try {
    bytes = readFileGiven(files[0]);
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
// A base64 data: image of a type an EPUB can hold, and the extension its file in the book takes.
const DATA_IMAGE = /^data:(image\/(?:png|jpeg|gif|svg\+xml|webp));base64,([A-Za-z0-9+/]*={0,2})$/i;
const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/svg+xml': '.svg', 'image/webp': '.webp' };

// Each local image in `doc`, and each base64 data: image (the reader writes no data: src), copied into the book as
// images/image-N.ext and its src pointed there; a doc is cloned first.
// A file not there, or of a type an EPUB cannot hold, stays as it was and is named on stderr; with `read` false
// no file is read and every local image stays as it was.
function packImages(doc, file, packed, io, read) {
  const copy = structuredClone(doc);
  for (const img of images(blocksOf(copy))) {
    if (img.type === 'field-image') continue;
    const inline = DATA_IMAGE.exec(img.src.trim());
    if (inline) {
      const media = inline[1].toLowerCase();
      if (!packed.has(img.src)) packed.set(img.src, { name: `images/image-${packed.size + 1}${EXT[media]}`, data: Buffer.from(inline[2], 'base64'), media });
      img.block.src = `./${packed.get(img.src).name}`;
      continue;
    }
    if (!isRelative(img.src)) continue;
    if (!read) {
      io.stderr(`${shown(file)}: image ${shown(img.src)} at ${img.path} is a local file, and no file is read; left as a link\n`);
      continue;
    }
    // Only a plain file inside the doc's folder by real path: no ../, no absolute path, no symlink out.
    const dir = path.dirname(path.resolve(file));
    const at = insideFolder(dir, path.resolve(dir, target(img.src)));
    if (at === null) {
      io.stderr(`${shown(file)}: image ${shown(img.src)} at ${img.path} is not a file in the doc's folder; left as a link\n`);
      continue;
    }
    const media = MEDIA[path.extname(at).toLowerCase()];
    let entry = packed.get(at);
    if (!entry) {
      if (!media) {
        io.stderr(`${shown(file)}: image ${shown(img.src)} at ${img.path} is not png, jpeg, gif, svg or webp; left as a link\n`);
        continue;
      }
      let data;
      try {
        data = readInside(dir, at, { max: MAX_ASSET_BYTES });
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

/**
 * The EPUB portable-doc book writes for `docs` ([{ file, doc }], in reading order), titled `title`: { book, chapters,
 * images } (the zip's bytes, its chapter count and how many images were packed), or { missing } naming what to build
 * when the renderer is not built. `authors`, `lang` and `date` fall back to the first doc's meta; `cover` is
 * coverImage's. A doc's local images are read from beside its file and packed in, or, `read` false, left as links;
 * each thing worth saying goes to io.stderr as a line.
 */
export async function makeBook(docs, { title, authors = [], lang, date, cover, read = true }, io) {
  const css = stylesheet();
  if (css === null) return { missing: 'html needs @portable-doc/react built; run "npm run react:build" in the repo' };
  // The book's metadata: each one given, else the first doc's meta, so a folder of docs with front matter needs no flags.
  const first = metaOf(docs[0].doc);
  const writers = authors.length ? authors : names(first.authors).length ? names(first.authors) : names(first.author);
  const metaDate = typeof first.date === 'string' && ISO.test(first.date.trim()) ? first.date.trim() : undefined;
  const { lang: metaLang, dir } = pageLang(docs[0].doc);
  const bookLang = lang ?? metaLang ?? 'en';
  const packed = new Map();
  const chapters = [];
  // Each chapter's wikilinks, matched among the book's docs as links --check matches them, link to their chapter.
  const named = wikiPages(docs);
  const hrefOf = (p) => `chapter-${named.indexOf(p) + 1}.xhtml`;
  for (const [i, { file, doc }] of docs.entries()) {
    for (const line of unmatchedLines(shown(file), file, doc, named)) io.stderr(line);
    const wikilink = htmlWikilink(wikiResolver(named, named[i], hrefOf));
    const r = await renderHtml(blocksOf(packImages(doc, file, packed, io, read)), { headingIds: true, wikilink });
    if (r.missing) return { missing: r.missing };
    const heads = outline(blocksOf(doc));
    const ids = anchors(heads);
    const page = pageLang(doc);
    chapters.push({ title: titleOf(doc, file), html: r.html, heads: heads.map((h, j) => ({ level: h.level, text: h.text, id: ids[j] })), lang: page.lang ?? bookLang, dir: page.dir, notes: notesOf(doc) });
  }
  const pages = chapterPages(chapters);
  const hash = crypto.createHash('sha256').update(title).update(pages.map((c) => c.data).join('\0')).digest('hex');
  const uuid = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const book = zip(epubEntries({ title, lang: bookLang, dir, uuid, authors: writers, date: date ?? metaDate, cover, modified: bookModified(docs.map((d) => d.doc), process.env.SOURCE_DATE_EPOCH), css, pages, images: [...packed.values()] }));
  return { book, chapters: pages.length, images: packed.size };
}

export async function run(args, io) {
  const { authors: given, rest } = takeAuthors(args);
  const { files, opts } = parseArgs(flags, rest);
  opts.authors = given;
  if (opts.check) return check(files, opts, io);
  if (files.length !== 1) throw new UsageError('book takes one file or folder');
  if (files[0] === '-') throw new UsageError('book reads a file or folder, not stdin');
  if (opts.output === undefined || opts.output === '-') throw new UsageError('give the EPUB to write with -o <out.epub>');
  if (opts.title !== undefined && opts.title.trim() === '') throw new UsageError('--title takes some text');
  if (opts.lang !== undefined && !LANG.test(opts.lang)) throw new UsageError(`--lang takes a language tag, such as en or nb-NO, not ${shown(opts.lang)}`);
  if (opts.date !== undefined && !ISO.test(opts.date)) throw new UsageError(`--date takes a date, such as 2026-12-01, not ${shown(opts.date)}`);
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
  // The cover: --cover, else the first doc's meta.cover, a path from that doc's folder.
  const metaCover = typeof metaOf(docs[0].doc).cover === 'string' ? metaOf(docs[0].doc).cover.trim() || undefined : undefined;
  if (opts.cover === undefined && metaCover && !isRelative(metaCover)) io.stderr(`${shown(docs[0].file)}: meta.cover ${shown(metaCover)} is not a local file; no cover\n`);
  // A doc's meta.cover, as its images: only a plain file inside the doc's folder by real path (no ../, no symlink out).
  const coverDir = path.dirname(path.resolve(docs[0].file));
  const coverIn = opts.cover === undefined && metaCover && isRelative(metaCover) && insideFolder(coverDir, target(metaCover)) !== null;
  if (opts.cover === undefined && metaCover && isRelative(metaCover) && !coverIn) io.stderr(`${shown(docs[0].file)}: meta.cover ${shown(metaCover)} is not a file in the doc's folder; no cover\n`);
  const cover =
    opts.cover !== undefined
      ? readCover(opts.cover, '--cover')
      : coverIn
        ? readCover(path.resolve(coverDir, target(metaCover)), `${shown(docs[0].file)}: meta.cover`, () => readInside(coverDir, target(metaCover), { max: MAX_ASSET_BYTES }))
        : undefined;
  const title = opts.title?.trim() || (folder ? path.basename(path.resolve(files[0])) : titleOf(docs[0].doc, files[0]));
  const made = await makeBook(docs, { title, authors: opts.authors, lang: opts.lang, date: opts.date, cover }, io);
  if (made.missing) return io.stderr(`portable-doc book: ${made.missing}\n`), 2;
  const { book } = made;
  try {
    writeFileGiven(opts.output, book);
  } catch (error) {
    return io.stderr(`${shown(opts.output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(`${shown(opts.output)}: ${made.chapters} chapter${made.chapters === 1 ? '' : 's'}, ${made.images} image${made.images === 1 ? '' : 's'} packed\n`);
  return opts.verify ? report(opts.output, book, io) : 0;
}

export const readme = `## Book

\`\`\`console
$ npx portable-doc book guide.json -o guide.epub
$ npx portable-doc book docs/ -o handbook.epub --title "Handbook"
$ npx portable-doc book docs/ -o handbook.epub --cover cover.png --author "Ada" --author "Grace"
\`\`\`

- Writes an EPUB 3 e-book that reads offline on a phone or an e-reader: one
  chapter per doc, made with the same renderer as \`render --format html
  --heading-ids\` and styled with \`paper-surface.css\`, and a contents list
  from the headings, each linked to its place in its chapter.
- A folder stands for every \`.json\` doc under it, in file-name order.
- The book's title is \`--title\`, else the doc's \`title\` (for a folder, the
  folder's name); each chapter's is its doc's \`title\`, else its file name. The
  language is \`--lang\`, else the first doc's \`meta.lang\`, else \`en\`; a
  chapter with no \`meta.lang\` takes the book's.
- \`--author\` (once per writer) gives each \`dc:creator\`, \`--date\` the
  \`dc:date\`; without them the first doc's \`meta.authors\` or
  \`meta.author\` and \`meta.date\` are used, so a folder of docs with front
  matter needs no flags. No author is fine.
- \`--cover cover.png\` (png or jpeg; else the first doc's \`meta.cover\`, a path
  from that doc's folder) is packed as the cover image, with a cover page first
  in the spine and a cover landmark. A cover that is not a readable png or jpeg
  is a usage error.
- A \`[[Target]]\` wikilink that names one of the book's docs, as \`links
  --check\` matches it (its title or file name, \`[[Target#heading]]\` a
  heading or block id in it), links to that doc's chapter, its words kept, so
  the notes read as linked pages. One that names none stays as written and is
  listed on stderr with the nearest real one.
- Local images (\`./img/map.png\`) and base64 \`data:\` images are packed into
  the book; web images stay links. A local image that is not there, or not
  png, jpeg, gif, svg or webp, is named on stderr and left as it was.
- An invalid doc writes no book: its errors go to stderr and the exit is 1;
  \`--force\` makes it anyway. It loads the built renderer, so run \`npm run
  react:build\` once first; without it the command exits 2 and says what to run.
- \`book --check book.epub\` checks an EPUB's structure: the mimetype first,
  stored and exact, every manifest file there, unique ids, the spine, one nav
  whose links and fragments are found, the metadata, and each XHTML page as
  XML. Each problem is named with its file inside the book and the exit is 1.
  \`--verify\` runs the same check on the book just written. It is a structural
  check, not epubcheck.`;
