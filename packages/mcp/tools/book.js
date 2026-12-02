// SPDX-License-Identifier: Apache-2.0
// The book MCP tool. tools.js lists this file as the tool book, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { LANG, bookBytes, bookMeta } from '../../cli/commands/book.js';
import { ISO } from '../../cli/epub.js';
import { checkEpub } from '../../cli/epub-check.js';
import { imageSize } from '../../cli/image-size.js';
import { stylesheet } from '../../cli/shared.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_BOOK_DOCS = 50;
export const MAX_COVER_BYTES = 2 * 1024 * 1024;

export const order = 325;
export const help = 'make an EPUB e-book of the docs sent, one chapter each, as base64';
export const flow = 'packages/cli/commands/book.js bookBytes, then book --check ─► { epub, bytes, chapters }';
export const readme = `| \`book\` | \`docs\` (1 to ${MAX_BOOK_DOCS} \`{ name, doc }\`, in reading order, \`name\` the doc's file name), optional \`title\`, \`author\` (a name or a list), \`lang\`, \`date\` and \`cover\` (a \`data:image/png\` or \`data:image/jpeg\` base64 URI, at most ${MAX_COVER_BYTES} bytes) | \`{ epub, bytes, chapters }\`: \`epub\` the base64 of the EPUB \`portable-doc book\` writes for the same docs saved as files under those names, \`bytes\` its size, \`chapters\` how many; checked as \`book --check\` checks it before it is returned; it renders locally and fetches nothing: data: images stay inline, local and web images stay links; an invalid doc, a bad cover or a book over the reply limit is a tool error naming it |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Make an EPUB 3 e-book of docs, exactly as portable-doc book writes it for the same docs saved as files under their names: one chapter per doc in the order sent, a contents list from the headings, footnotes as pop-up notes. docs is 1 to ${MAX_BOOK_DOCS} { name, doc }, name the doc's file name (intro.json), a chapter's title when its doc has none. ` +
    "title is the book's title, else the first doc's title, else its name. author (a name or a list of names), lang (a language tag such as nb) and date (yyyy-mm-dd) default to the first doc's meta.authors or meta.author, meta.lang (else en) and meta.date. " +
    `cover is a data:image/png or data:image/jpeg base64 URI of at most ${MAX_COVER_BYTES} bytes, packed as the cover image with a cover page first; a meta.cover path is not read. ` +
    'It renders locally and fetches nothing: a data: image stays inline, a local path or web address stays a link. The book is checked as portable-doc book --check checks it before it is returned. ' +
    'Gives { epub, bytes, chapters }: epub the base64 of the .epub file, bytes its size, chapters the number of chapters, and notices for wikilinks that name no doc. An invalid doc is a tool error with the validator errors; a book whose reply would be over the reply limit is a tool error naming its size.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_BOOK_DOCS,
        description: 'The chapters in reading order: each its file name and its doc',
        items: { type: 'object', properties: { name: { type: 'string', description: 'The file name, such as intro.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      title: { type: 'string', description: "The book's title; else the first doc's title, else its name" },
      author: { type: ['string', 'array'], items: { type: 'string' }, description: "The book's writer, or a list of writers; else the first doc's meta.authors or meta.author" },
      lang: { type: 'string', description: "The book's language tag, such as nb; else the first doc's meta.lang, else en" },
      date: { type: 'string', description: "The book's date, such as 2026-12-01; else the first doc's meta.date" },
      cover: { type: 'string', description: `A data:image/png or data:image/jpeg base64 URI, at most ${MAX_COVER_BYTES} bytes, shown as the cover` },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const quoted = (v) => JSON.stringify(String(v).slice(0, 80));
const COVER = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=\s]*)$/;

// The cover from its data: URI as book's readCover gives it: { name, data, media, width, height }.
function coverOf(uri) {
  if (typeof uri !== 'string') throw bad('cover must be a data:image/png or data:image/jpeg base64 URI');
  const m = COVER.exec(uri.trim());
  if (!m) throw bad(`cover must be a data:image/png or data:image/jpeg base64 URI, not ${quoted(uri)}`);
  if (m[2].length > Math.ceil((MAX_COVER_BYTES * 4) / 3) + 8) throw bad(`cover is over ${MAX_COVER_BYTES} bytes`);
  const data = Buffer.from(m[2], 'base64');
  if (data.length > MAX_COVER_BYTES) throw bad(`cover is ${data.length} bytes, over ${MAX_COVER_BYTES}`);
  const size = imageSize(data);
  if (!size || (size.type !== 'png' && size.type !== 'jpeg')) throw bad('cover is not a readable png or jpeg image');
  return { name: `images/cover.${size.type === 'png' ? 'png' : 'jpg'}`, data, media: `image/${size.type}`, width: size.width, height: size.height };
}

function authorsOf(author) {
  const list = typeof author === 'string' ? [author] : author;
  if (!Array.isArray(list) || !list.every((a) => typeof a === 'string' && a.trim())) throw bad('author must be a name or a list of names');
  return list.map((a) => a.trim());
}

export async function handler(args, size) {
  if (!Array.isArray(args.docs) || args.docs.length < 1 || args.docs.length > MAX_BOOK_DOCS) throw bad(`docs must hold 1 to ${MAX_BOOK_DOCS} { name, doc } entries`);
  const docs = args.docs.map((item, i) => {
    if (!isMap(item)) throw bad(`docs[${i}] must be { name, doc }`);
    if (typeof item.name !== 'string' || !item.name.trim() || /[\\/\0]/.test(item.name)) throw bad(`docs[${i}].name must be a file name such as intro.json, not ${quoted(item.name)}`);
    checkDoc(item.doc, size, `docs[${i}].doc`);
    return { file: item.name, doc: item.doc };
  });
  if (args.title !== undefined && (typeof args.title !== 'string' || !args.title.trim())) throw bad('title must be some text');
  if (args.lang !== undefined && (typeof args.lang !== 'string' || !LANG.test(args.lang))) throw bad(`lang must be a language tag, such as en or nb-NO, not ${quoted(args.lang)}`);
  if (args.date !== undefined && (typeof args.date !== 'string' || !ISO.test(args.date))) throw bad(`date must be a date, such as 2026-12-01, not ${quoted(args.date)}`);
  const authors = args.author === undefined ? undefined : authorsOf(args.author);
  const cover = args.cover === undefined ? undefined : coverOf(args.cover);

  for (const [i, { file, doc }] of docs.entries()) {
    const checked = validate(doc);
    if (checked.ok) continue;
    const n = checked.errors.length + (checked.more ?? 0);
    return result({ error: `docs[${i}] ${quoted(file)} does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) }, true, 'book');
  }
  const css = stylesheet();
  if (css === null) return result({ error: 'book needs @portable-doc/react built; run "npm run react:build" in the repo' }, true, 'book');
  const meta = bookMeta(docs[0].doc);
  const notices = [];
  const made = await bookBytes(docs, { title: args.title?.trim(), authors: authors ?? meta.authors, lang: args.lang, date: args.date ?? meta.date, cover, css, warn: (line) => notices.push(line.trimEnd()) });
  if (made.missing) return result({ error: made.missing }, true, 'book');
  const problems = checkEpub(made.book);
  if (problems.length) return result({ error: `the book fails book --check (${problems.length} ${problems.length === 1 ? 'problem' : 'problems'})`, problems }, true, 'book');
  return result({ epub: made.book.toString('base64'), bytes: made.book.length, chapters: made.pages.length, ...(notices.length ? { notices } : {}) }, false, 'book');
}
