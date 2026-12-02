// SPDX-License-Identifier: Apache-2.0
// The book MCP tool. tools.js lists this file as the tool book, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { coverImage, makeBook } from '../../cli/commands/book.js';
import { ISO } from '../../cli/epub.js';
import { checkEpub } from '../../cli/epub-check.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MIN_BOOK_DOCS = 1;
export const MAX_BOOK_DOCS = 50;
// A cover is one picture, not a payload: its decoded bytes stay under this.
export const MAX_COVER_BYTES = 2 * 1024 * 1024;
const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
const COVER = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]*={0,2})$/;

export const order = 350;
export const help = 'make an EPUB e-book of docs, one chapter each, as base64';
export const flow = 'cli book makeBook (no file read), then book --check ─► { epub, bytes, chapters }';
export const readme = `| \`book\` | \`docs\` (${MIN_BOOK_DOCS} to ${MAX_BOOK_DOCS} \`{ name, doc }\`, in reading order), optional \`title\`, \`author\` (a name or a list), \`lang\`, \`date\`, \`cover\` (a \`data:image/png\` or \`data:image/jpeg\` base64 URI, at most 2 MiB) | \`{ epub, bytes, chapters }\`: \`epub\` the base64 of the EPUB \`portable-doc book\` writes for those docs as files named \`name\`, the same chapters, contents list and metadata, checked as \`book --check\` checks it before it is returned; it renders locally and reads no file: a base64 \`data:\` image is packed into the book as \`book\` packs a local one, a web image stays a link and a local image path stays a link, named in \`notices\`; a broken doc is a tool error naming its index, and a reply over the reply limit is a tool error naming its size |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Make an EPUB 3 e-book of ${MIN_BOOK_DOCS} to ${MAX_BOOK_DOCS} PortableDocs, one chapter each in the order sent, as portable-doc book writes it for the same docs saved as files named by name: a contents list from the headings, each chapter titled by its doc's title, else its name without .json. ` +
    "title is the book's title, else the first doc's title, else its name; author (a name or a list of names), lang (a language tag such as nb) and date (2026-12-01) else come from the first doc's meta. " +
    'cover, a data:image/png or data:image/jpeg base64 URI of at most 2 MiB, is the cover image, with a cover page first. ' +
    'Gives { epub, bytes, chapters }: epub the base64 of the book, bytes its size, chapters how many; it passes the book --check structural check before it is returned. ' +
    'It renders locally and reads or fetches nothing: a base64 data: image is packed into the book, a web image stays a link, and a local image path stays a link with a line in notices. ' +
    'A doc that does not validate is a tool error naming its index; a book too big for one reply is a tool error naming its size.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: MIN_BOOK_DOCS,
        maxItems: MAX_BOOK_DOCS,
        items: { type: 'object', properties: { name: { type: 'string', description: 'its file name, such as 01-intro.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
        description: 'The chapters, in reading order: { name, doc }',
      },
      title: { type: 'string', description: "the book's title" },
      author: { type: ['string', 'array'], items: { type: 'string' }, description: 'the writer, or a list of writers' },
      lang: { type: 'string', description: 'a language tag, such as en or nb-NO' },
      date: { type: 'string', description: 'the book date, such as 2026-12-01' },
      cover: { type: 'string', description: 'a data:image/png;base64,... or data:image/jpeg;base64,... URI' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

// The cover as the book's cover item, from a data: URI; anything else is InvalidParams.
function coverOf(uri) {
  const m = typeof uri === 'string' ? COVER.exec(uri) : null;
  if (!m) throw bad('cover must be a data:image/png;base64,... or data:image/jpeg;base64,... URI');
  if ((m[2].length * 3) / 4 > MAX_COVER_BYTES + 3) throw bad(`cover is over ${MAX_COVER_BYTES} bytes; send a smaller image`);
  const data = Buffer.from(m[2], 'base64');
  if (data.length > MAX_COVER_BYTES) throw bad(`cover is ${data.length} bytes, over ${MAX_COVER_BYTES}; send a smaller image`);
  const cover = coverImage(data);
  if (!cover) throw bad('cover is not a png or jpeg image');
  return cover;
}

function authorsOf(author) {
  const list = typeof author === 'string' ? [author] : author;
  if (!Array.isArray(list) || !list.every((a) => typeof a === 'string' && a.trim() !== '')) throw bad('author must be a name, or a list of names, none of them blank');
  return list.map((a) => a.trim());
}

export async function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < MIN_BOOK_DOCS || docs.length > MAX_BOOK_DOCS) throw bad(`docs must hold ${MIN_BOOK_DOCS} to ${MAX_BOOK_DOCS} { name, doc } entries, in reading order`);
  const seen = new Set();
  for (const [i, entry] of docs.entries()) {
    if (!isMap(entry)) throw bad(`docs[${i}] must be { name, doc }`);
    const { name } = entry;
    if (typeof name !== 'string' || name.trim() === '' || name === '-' || /[/\\]/.test(name)) throw bad(`docs[${i}].name must be a file name, such as 01-intro.json, with no / or \\`);
    if (seen.has(name)) throw bad(`docs[${i}].name ${JSON.stringify(name.slice(0, 80))} is used twice; each chapter's name is its own`);
    seen.add(name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  }
  if (Object.hasOwn(args, 'title') && (typeof args.title !== 'string' || args.title.trim() === '')) throw bad('title must be some text');
  if (Object.hasOwn(args, 'lang') && (typeof args.lang !== 'string' || !LANG.test(args.lang))) throw bad('lang must be a language tag, such as en or nb-NO');
  if (Object.hasOwn(args, 'date') && (typeof args.date !== 'string' || !ISO.test(args.date))) throw bad('date must be a date, such as 2026-12-01');
  const authors = Object.hasOwn(args, 'author') ? authorsOf(args.author) : [];
  const cover = Object.hasOwn(args, 'cover') ? coverOf(args.cover) : undefined;
  for (const [i, { doc }] of docs.entries()) {
    const checked = validate(doc);
    if (!checked.ok) {
      const n = checked.errors.length + (checked.more ?? 0);
      return result({ error: `docs[${i}].doc does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) }, true, 'book');
    }
  }
  const files = docs.map(({ name, doc }) => ({ file: name, doc }));
  const fallback = isMap(docs[0].doc) && typeof docs[0].doc.title === 'string' ? docs[0].doc.title.trim() : '';
  const title = args.title?.trim() || fallback || docs[0].name.replace(/\.json$/i, '');
  const notices = [];
  const io = {
    stderr: (text) => {
      for (const line of String(text).split('\n')) if (line !== '') notices.push(line);
    },
  };
  const made = await makeBook(files, { title, authors, lang: args.lang, date: args.date, cover, read: false }, io);
  if (made.missing) return result({ error: made.missing }, true, 'book');
  const problems = checkEpub(made.book);
  if (problems.length) return result({ error: `the book failed its structural check (${problems.length} ${problems.length === 1 ? 'problem' : 'problems'})`, problems }, true, 'book');
  return result({ epub: made.book.toString('base64'), bytes: made.book.length, chapters: made.chapters, ...(notices.length ? { notices } : {}) }, false, 'book');
}
