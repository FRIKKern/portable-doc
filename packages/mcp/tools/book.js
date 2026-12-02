// SPDX-License-Identifier: Apache-2.0
// The book MCP tool. tools.js lists this file as the tool book, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { makeBook, packImages, titleOf } from '../../cli/commands/book.js';
import { checkEpub } from '../../cli/epub-check.js';
import { stylesheet } from '../../cli/shared.js';
import { DOC, LOCAL, MAX_REPLY_BYTES, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_BOOK_DOCS = 50;
export const MAX_COVER_BYTES = 2 * 1024 * 1024;
const COVER = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]*={0,2})$/i;
const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;

export const order = 340;
export const help = 'make an EPUB e-book from docs, one chapter each, as portable-doc book does';
export const flow = 'validate each, then portable-doc book\'s chapters, contents and package, book --check ─► { epub, bytes, chapters }';
export const readme = `| \`book\` | \`docs\` (1 to ${MAX_BOOK_DOCS} entries \`{ name, doc }\`, in reading order), optional \`title\`, \`author\`, \`lang\` and \`cover\` (a \`data:image/png\` or \`data:image/jpeg\` base64 URI, at most ${MAX_COVER_BYTES} bytes) | \`{ epub, bytes, chapters }\`: \`epub\` the base64 of the EPUB 3 that \`portable-doc book\` writes for those docs saved as files named \`name\` (one chapter each in the order sent, a contents list from the headings, \`[[wikilinks]]\` between them linked), \`bytes\` its size and \`chapters\` their count; the book's title is \`title\`, else the first doc's \`title\`, else its \`name\`; \`data:\` images are packed in, a local path is left as a link and named in \`notices\`, nothing is read or fetched; the book passes \`book --check\` before it is returned; a broken doc is a tool error naming its entry, and a book whose reply would be over ${MAX_REPLY_BYTES} bytes is a tool error naming its size |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Make an EPUB 3 e-book from 1 to ${MAX_BOOK_DOCS} PortableDocs, one chapter each in the order sent, as portable-doc book writes it for the same docs saved as files: chapters rendered with the html renderer, a contents list from the headings, [[wikilinks]] between the docs linked to their chapter, footnotes as pop-up notes. ` +
    "Gives { epub, bytes, chapters }: epub the book's bytes as base64, bytes its size, chapters their count. Each docs entry is { name, doc }, name the doc's file name (such as intro.json), which titles a chapter whose doc has no title. " +
    "title is the book's, else the first doc's title, else its name; author is its dc:creator; lang its language, else the first doc's meta.lang, else en; cover a data:image/png or data:image/jpeg base64 URI, a cover page first in the book. " +
    'data: images in the docs are packed into the book; a local image path is not read and stays a link, named in notices. Nothing is fetched. The book passes the book --check structural check before it is returned. ' +
    'A broken doc is a tool error naming its entry; a book over the reply limit is a tool error naming its size.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_BOOK_DOCS,
        description: 'The chapters, in reading order: { name, doc }, name a file name such as intro.json',
        items: { type: 'object', properties: { name: { type: 'string' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      title: { type: 'string', description: "the book's title; else the first doc's title, else its name" },
      author: { type: 'string', description: "the book's author, its dc:creator" },
      lang: { type: 'string', description: "the book's language, such as en or nb-NO; else the first doc's meta.lang, else en" },
      cover: { type: 'string', description: `a data:image/png or data:image/jpeg base64 URI, at most ${MAX_COVER_BYTES} bytes, shown as the cover` },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const text = (args, key) => {
  if (!Object.hasOwn(args, key)) return undefined;
  if (typeof args[key] !== 'string' || args[key].trim() === '') throw bad(`${key} must be some text`);
  return args[key].trim();
};

function coverOf(args) {
  if (!Object.hasOwn(args, 'cover')) return undefined;
  const m = typeof args.cover === 'string' ? COVER.exec(args.cover) : null;
  if (!m) throw bad('cover must be a data:image/png or data:image/jpeg URI in base64, such as data:image/png;base64,iVBOR...');
  const data = Buffer.from(m[2], 'base64');
  if (data.length > MAX_COVER_BYTES) throw bad(`cover is ${data.length} bytes, over the ${MAX_COVER_BYTES} a cover may be`);
  const media = m[1].toLowerCase();
  const png = data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpeg = data[0] === 0xff && data[1] === 0xd8;
  if (media === 'image/png' ? !png : !jpeg) throw bad(`cover is not a ${media === 'image/png' ? 'png' : 'jpeg'} image`);
  return { data, media };
}

export async function handler(args, size) {
  if (!Array.isArray(args.docs)) throw bad('docs must be an array of { name, doc }');
  if (args.docs.length < 1 || args.docs.length > MAX_BOOK_DOCS) throw bad(`docs must hold 1 to ${MAX_BOOK_DOCS} entries, got ${args.docs.length}`);
  args.docs.forEach((entry, i) => {
    if (!isMap(entry) || typeof entry.name !== 'string' || entry.name.trim() === '') throw bad(`docs[${i}] must be { name, doc }, name a file name such as intro.json`);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  const title = text(args, 'title');
  const author = text(args, 'author');
  const lang = text(args, 'lang');
  if (lang !== undefined && !LANG.test(lang)) throw bad(`lang must be a language tag such as en or nb-NO, not ${JSON.stringify(lang.slice(0, 40))}`);
  const cover = coverOf(args);
  for (const [i, { doc }] of args.docs.entries()) {
    const checked = validate(doc);
    if (!checked.ok) {
      const n = checked.errors.length + (checked.more ?? 0);
      return result({ error: `docs[${i}] does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) }, true, 'book');
    }
  }
  const css = stylesheet();
  if (css === null) return result({ error: 'book needs the built @portable-doc/react stylesheet; run npm run react:build' }, true, 'book');
  const docs = args.docs.map(({ name, doc }) => ({ file: name, doc }));
  const packed = new Map();
  const notices = [];
  const io = { stderr: (line) => notices.push(line.replace(/\n$/, '')) };
  const made = await makeBook(docs, {
    title: title ?? titleOf(docs[0].doc, docs[0].file),
    css,
    lang,
    author,
    cover,
    pack: (doc, file) => packImages(doc, file, packed, io, false),
    packed: () => [...packed.values()],
  });
  if (made.missing) return result({ error: made.missing }, true, 'book');
  const problems = checkEpub(made.book);
  if (problems.length) return result({ error: 'the book failed its structural check', problems }, true, 'book');
  const encoded = Math.ceil(made.book.length / 3) * 4;
  if (encoded > MAX_REPLY_BYTES) return result({ error: `the book is ${made.book.length} bytes, ${encoded} as base64, over the ${MAX_REPLY_BYTES} one reply may carry; send fewer or smaller docs or images` }, true, 'book');
  return result({ epub: made.book.toString('base64'), bytes: made.book.length, chapters: made.chapters, ...(notices.length ? { notices } : {}) }, false, 'book');
}
