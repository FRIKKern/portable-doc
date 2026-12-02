// SPDX-License-Identifier: Apache-2.0
// The book MCP tool. tools.js lists this file as the tool book, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { bookArchive, titleOf } from '../../cli/commands/book.js';
import { checkEpub } from '../../cli/epub-check.js';
import { DOC, LOCAL, MAX_REPLY_BYTES, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_BOOK_DOCS = 50;
// The cover image's size, decoded; a bigger one is InvalidParams naming its size.
export const MAX_COVER_BYTES = 2 * 1024 * 1024;

export const order = 325;
export const help = 'make the EPUB e-book of the docs sent, one chapter each, as portable-doc book writes it';
export const flow = 'packages/cli/commands/book.js bookArchive + epub-check.js checkEpub ─► { epub, bytes, chapters }';
export const readme = `| \`book\` | \`docs\` (1 to ${MAX_BOOK_DOCS} \`{ name, doc }\`, in reading order, \`name\` the doc's file name), optional \`title\`, \`author\`, \`lang\` and \`cover\` (a \`data:image/png\` or \`data:image/jpeg\` base64 URI, at most ${MAX_COVER_BYTES} bytes decoded) | \`{ epub, bytes, chapters }\`: \`epub\` the base64 of the EPUB 3 \`portable-doc book\` writes for the same docs saved as files under those names, one chapter each in the order sent, the contents list from the headings, checked as \`book --check\` checks it before it is sent; \`title\` is else the first doc's \`title\`, else its name; \`lang\` else the first doc's \`meta.lang\`, else \`en\`; \`author\` is the book's \`dc:creator\` and \`cover\` its cover image; \`data:\` images stay inline and nothing is read or fetched; an invalid doc is a tool error \`{ error, errors }\` naming it; a book over the reply limit is a tool error naming its size |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Make an EPUB 3 e-book of docs, exactly as portable-doc book writes it for the same docs saved as files under their names: one chapter per doc in the order sent, rendered as render --format html --heading-ids renders them, and a contents list from the headings. ' +
    `docs is 1 to ${MAX_BOOK_DOCS} { name, doc }, name the doc's file name (guide.json), each chapter titled by its doc's title, else that name; a [[Target]] wikilink naming another doc sent links to its chapter. ` +
    "title is the book's title, else the first doc's title, else its name; lang its language, else the first doc's meta.lang, else en; author its dc:creator; " +
    `cover a data:image/png or data:image/jpeg base64 URI, at most ${MAX_COVER_BYTES} bytes decoded, packed in as the cover image. ` +
    'Images given as data: URIs stay inline; nothing is read from disk or fetched. ' +
    'The book is checked as portable-doc book --check checks it before it is sent. Gives { epub, bytes, chapters }: epub the base64 of the .epub file, bytes its size. ' +
    'An invalid doc is a tool error { error, errors } naming it; a book too big for one reply is a tool error naming its size.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_BOOK_DOCS,
        description: 'The chapters in reading order: each its file name and its doc',
        items: { type: 'object', properties: { name: { type: 'string', description: 'The file name, such as guide.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      title: { type: 'string', description: "The book's title (the first doc's title when not given)" },
      author: { type: 'string', description: "The book's author" },
      lang: { type: 'string', description: "The book's language, such as en or nb (the first doc's meta.lang, else en)" },
      cover: { type: 'string', description: `The cover: a data:image/png or data:image/jpeg base64 URI, at most ${MAX_COVER_BYTES} bytes decoded` },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const quoted = (v) => JSON.stringify(String(v).slice(0, 200));
const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
const COVER = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/\s]*={0,2})$/;

/** The cover entry for a data: URI, { name, data, media }; InvalidParams for anything else or one too big. */
function coverOf(uri) {
  const m = typeof uri === 'string' ? COVER.exec(uri) : null;
  if (!m) throw bad(`cover must be a data:image/png or data:image/jpeg base64 URI, not ${quoted(typeof uri === 'string' ? `${uri.slice(0, 40)}…` : uri)}`);
  const data = Buffer.from(m[2], 'base64');
  if (data.length === 0) throw bad('cover holds no image data');
  if (data.length > MAX_COVER_BYTES) throw bad(`cover is ${data.length} bytes, over the ${MAX_COVER_BYTES} a cover may be`);
  return { name: `images/cover.${m[1] === 'png' ? 'png' : 'jpg'}`, data, media: `image/${m[1]}` };
}

export async function handler(args, size) {
  if (!Array.isArray(args.docs) || args.docs.length < 1 || args.docs.length > MAX_BOOK_DOCS) throw bad(`docs must hold 1 to ${MAX_BOOK_DOCS} { name, doc } entries`);
  for (const key of ['title', 'author', 'lang']) {
    if (args[key] !== undefined && (typeof args[key] !== 'string' || args[key].trim() === '')) throw bad(`${key} must be some text`);
  }
  if (args.lang !== undefined && !LANG.test(args.lang)) throw bad(`lang must be a language tag such as en or nb-NO, not ${quoted(args.lang)}`);
  const cover = args.cover === undefined ? undefined : coverOf(args.cover);

  const seen = new Set();
  const docs = [];
  for (const [i, item] of args.docs.entries()) {
    if (!isMap(item)) throw bad(`docs[${i}] must be { name, doc }`);
    if (typeof item.name !== 'string' || item.name.trim() === '' || /[/\\\0]/.test(item.name)) throw bad(`docs[${i}].name must be a file name such as guide.json, not ${quoted(item.name)}`);
    if (seen.has(item.name)) throw bad(`docs[${i}].name ${quoted(item.name)} is a duplicate; each doc has its own name`);
    seen.add(item.name);
    checkDoc(item.doc, size, `docs[${i}].doc`);
    const checked = validate(item.doc);
    if (!checked.ok) {
      const n = checked.errors.length + (checked.more ?? 0);
      return result({ error: `docs[${i}] (${item.name}) does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words; no book made`, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) }, true, 'book');
    }
    docs.push({ file: item.name, doc: item.doc });
  }

  const title = args.title?.trim() || titleOf(docs[0].doc, docs[0].file);
  const made = await bookArchive(docs, { title, lang: args.lang, author: args.author?.trim(), cover });
  if (made.missing) return result({ error: made.missing }, true, 'book');
  const problems = checkEpub(made.book);
  if (problems.length) return result({ error: `the book fails the book --check structural check (${problems.length} problem${problems.length === 1 ? '' : 's'})`, problems }, true, 'book');
  const encoded = Math.ceil(made.book.length / 3) * 4;
  if (encoded > MAX_REPLY_BYTES) return result({ error: `the book is ${made.book.length} bytes, ${encoded} as base64, over the ${MAX_REPLY_BYTES} one reply may carry; send fewer or smaller docs` }, true, 'book');
  return result({ epub: made.book.toString('base64'), bytes: made.book.length, chapters: made.chapters }, false, 'book');
}
