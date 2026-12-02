// SPDX-License-Identifier: Apache-2.0
// The book MCP tool: the EPUB portable-doc book writes for the docs sent, as base64, made by the
// same bookBytes and checked by the same structural check as book --check. tools.js lists this file
// as the tool book, at its order; the bin's --help and the README's tool table are built from help,
// flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { LANG, bookBytes, coverEntry, titleOf } from '../../cli/commands/book.js';
import { checkEpub } from '../../cli/epub-check.js';
import { DOC, LOCAL, MAX_REPLY_BYTES, bad, checkDoc, isMap, result } from '../tool-kit.js';
import { clip } from '../section.js';

export const MAX_DOCS = 50;
export const MAX_COVER_BYTES = 2 * 1024 * 1024;
// The reply around the base64 is a few hundred bytes; the envelope result() counts is 1024.
const REPLY_ROOM = 2048;

export const order = 350;
export const help = 'make an EPUB e-book from docs, one chapter each, as base64';
export const flow = 'validate each doc, then portable-doc book\'s bookBytes, then book --check ─► { epub, bytes, chapters }';
export const readme = '| `book` | `docs`, 1 to 50 `{ name, doc }` in reading order; optional `title`, `author` (a name or a list), `lang`, `cover` (a `data:image/png` or `data:image/jpeg` base64 URI, at most 2 MiB) | `{ epub, bytes, chapters }`: `epub` the base64 of the EPUB `portable-doc book` writes for those docs as files named `name`, checked as `book --check` checks it; data: images stay inline and nothing is read or fetched; a broken doc or a reply over the limit is a tool error naming it |';

export const schema = {
  annotations: LOCAL,
  description: `Make an EPUB 3 e-book from docs, one chapter each in the order sent, with a contents list from the headings, as portable-doc book writes it for the same docs as files. docs holds 1 to ${MAX_DOCS} entries { name, doc }: name stands for the doc's file name (a chapter with no title is named by it, and [[wikilinks]] match it as book matches them), doc the PortableDoc. title is the book's, else the first doc's title, else its name; author, a name or a list of names, else the first doc's meta.authors or meta.author; lang a language tag such as nb, else the first doc's meta.lang, else en; cover a data:image/png or data:image/jpeg base64 URI of at most ${MAX_COVER_BYTES} bytes, shown as the cover. Gives { epub, bytes, chapters }: epub the base64 of the book, bytes its size and chapters their count, and notices for each wikilink that names no chapter. It renders locally and fetches nothing: data: images stay inline in their chapter, web images stay links and a local image path is left as written, since no file is read. The book passes the structural check portable-doc book --check runs before it is returned. A doc that does not validate is a tool error naming it with its errors; a reply over ${MAX_REPLY_BYTES} bytes is a tool error naming its size.`,
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOCS,
        description: 'the chapters in reading order, each { name, doc }',
        items: { type: 'object', properties: { name: { type: 'string', description: "the doc's file name, such as intro.json" }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      title: { type: 'string', description: "the book's title; else the first doc's title, else its name" },
      author: { type: ['string', 'array'], items: { type: 'string' }, description: "the book's writer, or a list of them; else the first doc's meta.authors or meta.author" },
      lang: { type: 'string', description: "the book's language tag, such as en or nb-NO; else the first doc's meta.lang, else en" },
      cover: { type: 'string', description: `a png or jpeg as a data:image/png;base64,… or data:image/jpeg;base64,… URI, at most ${MAX_COVER_BYTES} bytes` },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const COVER = /^data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/]*={0,2})$/;

// The cover URI as the book packs it; anything else is InvalidParams.
function coverOf(uri) {
  if (typeof uri !== 'string') throw bad('cover must be a data:image/png or data:image/jpeg base64 URI');
  const m = COVER.exec(uri.trim());
  if (!m) throw bad('cover must be a data:image/png;base64,… or data:image/jpeg;base64,… URI; a path or web address is not read');
  if (Math.floor((m[1].length * 3) / 4) > MAX_COVER_BYTES + 2) throw bad(`cover is over ${MAX_COVER_BYTES} bytes`);
  const data = Buffer.from(m[1], 'base64');
  if (data.length > MAX_COVER_BYTES) throw bad(`cover is ${data.length} bytes, over ${MAX_COVER_BYTES}`);
  const cover = coverEntry(data);
  if (!cover) throw bad('cover is not a png or jpeg image');
  return cover;
}

function authorsOf(author) {
  const list = typeof author === 'string' ? [author] : author;
  if (!Array.isArray(list) || !list.every((a) => typeof a === 'string' && a.trim() !== '')) throw bad('author must be a name or a list of names');
  return list.map((a) => a.trim());
}

/** The book reply for `book` (a Buffer) and its `chapters`: { epub, bytes, chapters, notices? }, or a tool error naming its size when it is over `limit` bytes. */
export function epubReply(book, chapters, notices = [], limit = MAX_REPLY_BYTES) {
  const value = { epub: book.toString('base64'), bytes: book.length, chapters, ...(notices.length ? { notices } : {}) };
  const size = Buffer.byteLength(JSON.stringify(value)) + REPLY_ROOM;
  if (size > limit) return result({ error: `the book is ${book.length} bytes, ${size} as a reply, over the ${limit} one reply may carry; send fewer docs or smaller images` }, true, 'book');
  return result(value, false, 'book');
}

export async function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_DOCS) throw bad(`docs must be a list of 1 to ${MAX_DOCS} { name, doc }`);
  const names = new Set();
  for (const [i, entry] of docs.entries()) {
    if (!isMap(entry) || typeof entry.name !== 'string' || entry.name.trim() === '' || !Object.hasOwn(entry, 'doc')) throw bad(`docs[${i}] must be { name, doc }, name a file name such as intro.json`);
    const extra = Object.keys(entry).find((k) => k !== 'name' && k !== 'doc');
    if (extra !== undefined) throw bad(`docs[${i}] takes name and doc, not ${JSON.stringify(clip(extra))}`);
    if (/[/\\]/.test(entry.name) || entry.name === '-') throw bad(`docs[${i}].name is a file name, not a path: ${JSON.stringify(clip(entry.name))}`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${JSON.stringify(clip(entry.name))} is sent twice; each chapter's name is its own`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  }
  if (Object.hasOwn(args, 'title') && (typeof args.title !== 'string' || args.title.trim() === '')) throw bad('title takes some text');
  if (Object.hasOwn(args, 'lang') && (typeof args.lang !== 'string' || !LANG.test(args.lang))) throw bad(`lang takes a language tag, such as en or nb-NO, not ${JSON.stringify(clip(String(args.lang)))}`);
  const authors = Object.hasOwn(args, 'author') ? authorsOf(args.author) : [];
  const cover = Object.hasOwn(args, 'cover') ? coverOf(args.cover) : undefined;
  for (const [i, { name, doc }] of docs.entries()) {
    const checked = validate(doc);
    if (checked.ok) continue;
    const n = checked.errors.length + (checked.more ?? 0);
    const more = checked.more ? { more: checked.more } : {};
    return result({ error: `docs[${i}] ${JSON.stringify(clip(name))} does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words; no book made`, errors: checked.errors, ...more }, true, 'book');
  }
  const files = docs.map(({ name, doc }) => ({ file: name, doc }));
  const title = args.title?.trim() || titleOf(files[0].doc, files[0].file);
  const notices = [];
  const made = await bookBytes({ docs: files, title, lang: args.lang, authors, cover, warn: (line) => notices.push(line.trimEnd()) });
  if (made.missing) return result({ error: made.missing }, true, 'book');
  const problems = checkEpub(made.book);
  if (problems.length) return result({ error: `the book failed the structural check book --check runs (${problems.length} ${problems.length === 1 ? 'problem' : 'problems'})`, problems }, true, 'book');
  return epubReply(made.book, made.chapters, notices);
}
