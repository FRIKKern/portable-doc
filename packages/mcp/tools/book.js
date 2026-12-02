// SPDX-License-Identifier: Apache-2.0
// The book MCP tool. tools.js lists this file as the tool book, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { makeBook, packImages } from '../../cli/commands/book.js';
import { checkEpub } from '../../cli/epub-check.js';
import { DOC, LOCAL, MAX_REPLY_BYTES, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_BOOK_DOCS = 50;
export const MAX_COVER_BYTES = 2 * 1024 * 1024;
const COVER = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;
const MAGIC = { png: [0x89, 0x50, 0x4e, 0x47], jpeg: [0xff, 0xd8, 0xff] };
const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;
// What the reply holds around the base64: its keys, numbers and the JSON envelope.
const AROUND = 4096;

export const order = 65;
export const help = 'make an EPUB e-book from docs, one chapter each, as portable-doc book writes it';
export const flow = 'validate each, then portable-doc book\'s makeBook, then book --check ─► { epub, bytes, chapters }';
export const readme = `| \`book\` | \`docs\` (1 to ${MAX_BOOK_DOCS} entries \`{ name, doc }\`, in reading order), optional \`title\`, \`author\`, \`lang\`, \`cover\` (a \`data:image/png\` or \`data:image/jpeg\` base64 URI, at most ${MAX_COVER_BYTES} bytes) | \`{ epub, bytes, chapters }\`: \`epub\` the base64 of the EPUB 3 book \`portable-doc book\` writes for those docs saved as files under their names, one chapter each in the order sent, the contents list from the headings, images given as \`data:image/...;base64,\` URIs packed into the book as \`portable-doc book\` packs them, other addresses left as written and no file read, checked by \`book --check\`'s structural check before it is returned; \`title\` else the first doc's \`title\`, else its name; \`lang\` else the first doc's \`meta.lang\`, else \`en\`; \`author\` the book's \`dc:creator\`; \`cover\` the cover image; renders locally and fetches nothing; an invalid doc is a tool error \`{ error, errors, more }\` naming its entry, and a book whose reply would pass \`MAX_REPLY_BYTES\` is a tool error naming its size |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Make an EPUB 3 e-book from 1 to ${MAX_BOOK_DOCS} PortableDocs, one chapter each in the order given, with a contents list from the headings: the book portable-doc book writes for the same docs saved as files named by name. ` +
    'Gives { epub, bytes, chapters }, epub the book as base64. Images given as data:image base64 URIs are packed into the book; other addresses stay as written; nothing is fetched or read. ' +
    `title else the first doc's title, else its name; lang else the first doc's meta.lang, else en; author the dc:creator; cover a data:image/png or data:image/jpeg base64 URI of at most ${MAX_COVER_BYTES} bytes, the cover image. ` +
    "The book passes book --check's structural check before it is returned. An invalid doc is a tool error { error, errors, more } naming its entry; a book too big for one reply is a tool error naming its size.",
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_BOOK_DOCS,
        description: 'The chapters in reading order: each a file name, such as intro.json, and its doc',
        items: { type: 'object', properties: { name: { type: 'string' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      title: { type: 'string', description: "the book's title; else the first doc's title, else its name" },
      author: { type: 'string', description: "the book's author, its dc:creator" },
      lang: { type: 'string', description: "the book's language, such as en or nb; else the first doc's meta.lang, else en" },
      cover: { type: 'string', description: `the cover image: a data:image/png or data:image/jpeg base64 URI, at most ${MAX_COVER_BYTES} bytes` },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const text = (args, key) => {
  if (!Object.hasOwn(args, key)) return undefined;
  const v = args[key];
  if (typeof v !== 'string' || v.trim() === '') throw bad(`${key} must be some text`);
  return v.trim();
};

function coverOf(uri) {
  if (uri === undefined) return undefined;
  const m = COVER.exec(uri);
  if (!m) throw bad('cover must be a data:image/png;base64,… or data:image/jpeg;base64,… URI');
  const data = Buffer.from(m[2], 'base64');
  if (data.length > MAX_COVER_BYTES) throw bad(`cover is ${data.length} bytes, over the ${MAX_COVER_BYTES} a cover may be`);
  if (!MAGIC[m[1]].every((b, i) => data[i] === b)) throw bad(`cover is not a ${m[1]} image: its bytes do not start as one does`);
  return { data, media: `image/${m[1]}` };
}

export async function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_BOOK_DOCS) throw bad(`docs must hold 1 to ${MAX_BOOK_DOCS} entries { name, doc }`);
  docs.forEach((entry, i) => {
    if (!isMap(entry) || typeof entry.name !== 'string' || entry.name.trim() === '' || !Object.hasOwn(entry, 'doc')) throw bad(`docs[${i}] must be { name, doc }, name a file name such as intro.json`);
    const extra = Object.keys(entry).find((k) => k !== 'name' && k !== 'doc');
    if (extra !== undefined) throw bad(`docs[${i}] takes only name and doc, not ${JSON.stringify(extra.slice(0, 40))}`);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  const lang = text(args, 'lang');
  if (lang !== undefined && !LANG.test(lang)) throw bad(`lang must be a language tag such as en or nb-NO, not ${JSON.stringify(lang.slice(0, 40))}`);
  const author = text(args, 'author');
  const cover = coverOf(Object.hasOwn(args, 'cover') ? args.cover : undefined);
  for (const [i, { name, doc }] of docs.entries()) {
    const checked = validate(doc);
    if (checked.ok) continue;
    const n = checked.errors.length + (checked.more ?? 0);
    const more = checked.more ? { more: checked.more } : {};
    return result({ error: `docs[${i}] (${JSON.stringify(name.slice(0, 80))}) does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: checked.errors, ...more }, true, 'book');
  }
  const first = docs[0];
  const title = text(args, 'title') ?? ((isMap(first.doc) && typeof first.doc.title === 'string' ? first.doc.title.trim() : '') || path.basename(first.name).replace(/\.json$/i, ''));
  const made = await makeBook(
    docs.map(({ name, doc }) => ({ file: name, doc })),
    { title, lang, author, cover, pack: (doc, file, packed) => packImages(doc, file, packed, undefined, { files: false }) },
  );
  if (made.missing) return result({ error: made.missing }, true, 'book');
  const encoded = 4 * Math.ceil(made.book.length / 3);
  if (encoded + AROUND > MAX_REPLY_BYTES) return result({ error: `the book is ${made.book.length} bytes, ${encoded} as base64, over the ${MAX_REPLY_BYTES} one reply may carry; send fewer docs or smaller images` }, true, 'book');
  const problems = checkEpub(made.book);
  if (problems.length) return result({ error: `the book failed book --check: ${problems.map((p) => `${p.file ? `${p.file}: ` : ''}${p.message}`).join('; ')}` }, true, 'book');
  return result({ epub: made.book.toString('base64'), bytes: made.book.length, chapters: made.pages }, false, 'book');
}
