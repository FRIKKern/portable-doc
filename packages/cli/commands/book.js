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
import { fileImageSize } from '../image-size.js';
import { shown } from '../words.js';
import { zip } from '../zip.js';
import { bookModified, chapterPages, epubEntries } from '../epub.js';
import { checkEpub } from '../epub-check.js';
import { images } from './images.js';
import { isRelative, target } from './links.js';
import { outline } from './outline.js';
import { wikiPages } from '../wikilinks.js';
import { htmlWikilink, unmatchedLines, wikiResolver } from '../wikilink-links.js';

export const order = 3.2;
export const synopsis = '<file or folder> -o <out.epub>';
export const summary = 'make an EPUB e-book from a doc or a folder of docs, with a contents list from the headings';
export const usage = `Usage: portable-doc book <file | folder> -o <out.epub> [--title <text>] [--author <name>]... [--lang <tag>]
                      [--date <yyyy-mm-dd>] [--cover <image>] [--force] [--verify]
       portable-doc book --check <book.epub>

A folder stands for every .json doc under it, in file-name order, one chapter each.
  -o, --output <file>   the EPUB to write; never the input file
  --title <text>        the book's title; else the doc's title, or for a folder its name
  --author <name>       a writer of the book, one dc:creator each; give it again for more; else the
                        first doc's meta.author or meta.authors; none is fine
  --lang <tag>          the book's language, as nb or pt-BR; else the first doc's meta.lang, else en
  --date <yyyy-mm-dd>   the book's dc:date; else the first doc's meta.date
  --cover <image>       a png or jpeg, the book's cover image and its first page; else the first doc's
                        meta.cover, read from beside that doc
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

const flags = { '--output': 'output=', '-o': 'output=', '--title': 'title=', '--author': 'author=', '--lang': 'lang=', '--date': 'date=', '--cover': 'cover=', '--force': 'force', '--verify': 'verify', '--check': 'check' };

// --author may be given more than once, so it is taken out before parseArgs, which refuses a repeated value flag;
// it stays in flags so a mistyped --autor is pointed at it.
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
    if (arg === '--author' && value.startsWith('-')) throw new UsageError(`--author needs a name; for a name that starts with -, write --author=${shown(value)}`);
    authors.push(value.trim());
  }
  return { rest, authors };
}

const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
const DATE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2}))?$/;
const COVER_MEDIA = { png: 'image/png', jpeg: 'image/jpeg' };

// The cover at `file` as { name, data, media, width, height }; a file that is not a readable png or jpeg is a usage error.
function coverOf(file, given) {
  let size;
  try {
    size = fileImageSize(file);
  } catch (error) {
    throw new UsageError(`${given} ${shown(file)}: cannot read: ${readWords(error)}`);
  }
  if (!size || !COVER_MEDIA[size.type]) throw new UsageError(`${given} ${shown(file)} is not a png or jpeg image`);
  return { name: `images/cover.${size.type === 'png' ? 'png' : 'jpg'}`, data: fs.readFileSync(file), media: COVER_MEDIA[size.type], width: size.width, height: size.height };
}

const metaOf = (doc) => (isMap(doc) && isMap(doc.meta) ? doc.meta : {});
const names = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((n) => typeof n === 'string') : []).map((n) => n.trim()).filter(Boolean);

// The check's problems on stderr, each as "book.epub: file-in-book: what"; 1 when there is one, else 0.
function report(name, bytes, io) {
  const problems = checkEpub(bytes);
  for (const p of problems) io.stderr(`${shown(name)}: ${p.file ? `${shown(p.file)}: ` : ''}${shown(p.message)}\n`);
  io.stderr(problems.length ? `${shown(name)}: ${problems.length} problem${problems.length === 1 ? '' : 's'} found\n` : `${shown(name)}: sound (a structural check, not epubcheck)\n`);
  return problems.length ? 1 : 0;
}

function check(files, opts, io) {
  if (opts.output !== undefined || opts.title !== undefined || opts.lang !== undefined || opts.date !== undefined || opts.cover !== undefined || opts.authors.length || opts.force || opts.verify) {
    throw new UsageError('--check reads a book; it takes no -o, --title, --author, --lang, --date, --cover, --force or --verify');
  }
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
  if (opts.lang !== undefined && !LANG.test(opts.lang)) throw new UsageError(`--lang takes a language tag, as nb or pt-BR, not ${shown(opts.lang)}`);
  if (opts.date !== undefined && !DATE.test(opts.date)) throw new UsageError(`--date takes a date as 2026-12-01, not ${shown(opts.date)}`);
  const givenCover = opts.cover === undefined ? undefined : coverOf(opts.cover, '--cover');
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
    const { lang = opts.lang ?? 'en', dir } = pageLang(doc);
    chapters.push({ title: titleOf(doc, file), html: r.html, heads: heads.map((h, j) => ({ level: h.level, text: h.text, id: ids[j] })), lang, dir, notes: notesOf(doc) });
  }
  const pages = chapterPages(chapters);
  const title = opts.title?.trim() || (folder ? path.basename(path.resolve(files[0])) : titleOf(docs[0].doc, files[0]));
  // What no flag gives comes from the first doc's meta, so a folder of docs with front matter needs no flags.
  const meta = metaOf(docs[0].doc);
  const first = pageLang(docs[0].doc);
  const lang = opts.lang ?? first.lang ?? 'en';
  const authors = opts.authors.length ? opts.authors : names(meta.authors).length ? names(meta.authors) : names(meta.author);
  const metaDate = typeof meta.date === 'string' && DATE.test(meta.date.trim()) ? meta.date.trim() : undefined;
  const date = opts.date ?? metaDate;
  const metaCover = typeof meta.cover === 'string' && meta.cover.trim() && isRelative(meta.cover.trim()) ? path.resolve(path.dirname(list[0]), target(meta.cover.trim())) : undefined;
  const cover = givenCover ?? (metaCover === undefined ? undefined : coverOf(metaCover, 'meta.cover'));
  const hash = crypto.createHash('sha256').update(title).update(pages.map((c) => c.data).join('\0')).digest('hex');
  const uuid = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const book = zip(epubEntries({ title, lang, uuid, modified: bookModified(docs.map((d) => d.doc), process.env.SOURCE_DATE_EPOCH), css, pages, images: [...packed.values()], authors, date, dir: first.dir, cover }));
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
$ npx portable-doc book docs/ -o handbook.epub --cover cover.png --author "Ada" --author "Ole" --lang nb
\`\`\`

- Writes an EPUB 3 e-book that reads offline on a phone or an e-reader: one
  chapter per doc, made with the same renderer as \`render --format html
  --heading-ids\` and styled with \`paper-surface.css\`, and a contents list
  from the headings, each linked to its place in its chapter.
- A folder stands for every \`.json\` doc under it, in file-name order.
- The book's title is \`--title\`, else the doc's \`title\` (for a folder, the
  folder's name); each chapter's is its doc's \`title\`, else its file name. The
  language is \`--lang\`, else the first doc's \`meta.lang\`, else \`en\`; the
  first doc's \`meta.dir\` sets the direction, \`rtl\` also the spine's.
- \`--author\` (give it again for more writers) puts a \`dc:creator\` for each in
  the package, else the first doc's \`meta.authors\` or \`meta.author\`; a book
  with none is fine. \`--date\` is its \`dc:date\`, else the first doc's
  \`meta.date\`. \`--cover\` takes a png or jpeg: the cover-image item and a
  cover page first in the spine, so a reader app shows it on the shelf; else the
  first doc's \`meta.cover\`, read from beside that doc. A cover that is not a
  readable png or jpeg is a usage error, exit 2. A folder of docs with front
  matter needs none of these flags.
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
