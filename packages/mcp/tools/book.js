// SPDX-License-Identifier: Apache-2.0
// The book MCP tool: the EPUB that portable-doc book writes for the docs sent, as base64. tools.js lists this
// file as the tool book, at its order; the bin's --help and the README's tool table are built from help, flow
// and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { makeBook, titleOf } from '../../cli/commands/book.js';
import { checkEpub } from '../../cli/epub-check.js';
import { LOCAL, MAX_REPLY_BYTES, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_DOCS = 50;
export const MAX_COVER_BYTES = 2 * 1024 * 1024;
const COVER = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/;
const MAGIC = { png: [0x89, 0x50, 0x4e, 0x47], jpeg: [0xff, 0xd8, 0xff] };
const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;

export const order = 65;
export const help = 'make an EPUB e-book from docs, as portable-doc book does';
export const flow = 'validate each, then packages/cli/commands/book.js makeBook ─► book --check ─► { epub, bytes, chapters }';
export const readme = '| `book` | `docs`, 1 to 50 `{ name, doc }` in reading order; optional `title`, `author`, `lang`, `cover` (a `data:image/png` or `data:image/jpeg` base64 URI, at most 2 MiB) | `{ epub, bytes, chapters }`: `epub` the base64 of the EPUB 3 `portable-doc book` writes for those docs as files named `name`, one chapter each in that order, the contents list from the headings, images as `render` html writes them; checked as `book --check` checks it before it is sent; `title` else the first doc\'s `title`, else its `name`; `lang` else the first doc\'s `meta.lang`, else `en`; `author` a `dc:creator`; `cover` the cover image; local, fetches nothing; an invalid doc is a tool error `{ error, errors, more }` naming it; a reply over `MAX_REPLY_BYTES` is a tool error naming its size |';

export const schema = {
  annotations: LOCAL,
  description: `Make an EPUB 3 e-book from docs, as portable-doc book does for files: one chapter per doc in the order sent, each rendered as render --format html with heading ids, and a contents list from the headings. docs is 1 to ${MAX_DOCS} entries { name, doc }; name stands for the doc's file name (a chapter's title is the doc's title, else its name, and [[name]] wikilinks between the docs link chapters). title is the book's, else the first doc's title, else its name; lang else the first doc's meta.lang, else en; author goes in as dc:creator; cover is a data:image/png or data:image/jpeg base64 URI of at most ${MAX_COVER_BYTES} bytes. Images are written as render --format html writes them, never packed: nothing is fetched or read from disk. Gives { epub, bytes, chapters }: epub the book's base64, checked with the book --check structural check first. An invalid doc is a tool error naming it with the validator's errors; a book too big for one reply (MAX_REPLY_BYTES, ${MAX_REPLY_BYTES} bytes) is a tool error naming its size.`,
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOCS,
        description: 'the chapters in reading order, each { name, doc }',
        items: {
          type: 'object',
          properties: { name: { type: 'string', description: 'the file name it stands for, such as intro.json' }, doc: { description: 'A PortableDoc: an object with a blocks array, or a blocks array', type: ['object', 'array'] } },
          required: ['name', 'doc'],
          additionalProperties: false,
        },
      },
      title: { type: 'string', description: "the book's title; else the first doc's title, else its name" },
      author: { type: 'string', description: "the book's author, as dc:creator" },
      lang: { type: 'string', description: "the book's language, such as en or nb-NO; else the first doc's meta.lang, else en" },
      cover: { type: 'string', description: `a data:image/png or data:image/jpeg base64 URI, at most ${MAX_COVER_BYTES} bytes` },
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

/** The cover from its data URI: { data, media }; a wrong one is InvalidParams. */
function coverOf(uri) {
  const m = COVER.exec(uri);
  if (!m) throw bad('cover must be a data:image/png;base64,… or data:image/jpeg;base64,… URI');
  const data = Buffer.from(m[2], 'base64');
  if (data.length > MAX_COVER_BYTES) throw bad(`cover is ${data.length} bytes, over the ${MAX_COVER_BYTES} a cover may be`);
  if (!MAGIC[m[1]].every((b, i) => data[i] === b)) throw bad(`cover says image/${m[1]} but its bytes are not a ${m[1]} image`);
  return { data, media: `image/${m[1]}` };
}

export async function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_DOCS) throw bad(`docs must be 1 to ${MAX_DOCS} entries { name, doc }`);
  const names = new Set();
  for (const [i, entry] of docs.entries()) {
    if (!isMap(entry) || Object.keys(entry).some((k) => k !== 'name' && k !== 'doc')) throw bad(`docs[${i}] must be { name, doc }`);
    if (typeof entry.name !== 'string' || entry.name.trim() === '' || entry.name === '-') throw bad(`docs[${i}].name must be a file name, such as intro.json`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${JSON.stringify(entry.name)} is given twice; each doc needs its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  }
  const title = text(args, 'title');
  const author = text(args, 'author');
  const lang = text(args, 'lang');
  if (lang !== undefined && !LANG.test(lang)) throw bad('lang must be a language tag, such as en or nb-NO');
  const cover = Object.hasOwn(args, 'cover') ? coverOf(args.cover) : undefined;
  for (const [i, { name, doc }] of docs.entries()) {
    const checked = validate(doc);
    if (checked.ok) continue;
    const n = checked.errors.length + (checked.more ?? 0);
    const more = checked.more ? { more: checked.more } : {};
    return result({ error: `docs[${i}] (${name}) does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: checked.errors, ...more }, true, 'book');
  }
  const files = docs.map(({ name, doc }) => ({ file: name, doc }));
  const made = await makeBook(files, { title: title ?? titleOf(files[0].doc, files[0].file), lang, author, cover });
  if (made.missing) return result({ error: made.missing }, true, 'book');
  const bytes = made.book.length;
  const reply = 4 * Math.ceil(bytes / 3);
  if (reply > MAX_REPLY_BYTES) return result({ error: `the book is ${bytes} bytes, ${reply} as base64, over the ${MAX_REPLY_BYTES} one reply may carry; send fewer or smaller docs` }, true, 'book');
  const problems = checkEpub(made.book);
  if (problems.length) return result({ error: `the book fails the book --check structural check (${problems.length} ${problems.length === 1 ? 'problem' : 'problems'})`, problems }, true, 'book');
  return result({ epub: made.book.toString('base64'), bytes, chapters: made.pages.length }, false, 'book');
}
