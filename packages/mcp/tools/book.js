// SPDX-License-Identifier: Apache-2.0
// The book MCP tool: an EPUB 3 e-book from docs sent in reading order, the archive portable-doc book
// writes for them as files, checked as book --check checks it. tools.js lists this file as the tool book.

import { validate } from '@portable-doc/validate';
import { makeBook } from '../../cli/commands/book.js';
import { checkEpub } from '../../cli/epub-check.js';
import { stylesheet } from '../../cli/shared.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_DOCS = 50;
// A cover is one picture, not a payload: 2 MiB once decoded.
export const MAX_COVER_BYTES = 2 * 1024 * 1024;
const COVER = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]*={0,2})$/;
const MAGIC = { png: [0x89, 0x50, 0x4e, 0x47], jpeg: [0xff, 0xd8, 0xff] };
const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;

export const order = 65;
export const help = 'make an EPUB e-book from docs, one chapter each';
export const flow = 'validate each, then portable-doc book\'s archive ─► book --check ─► { epub, bytes, chapters }';
export const readme = `| \`book\` | \`docs\`, 1 to ${MAX_DOCS} \`{ name, doc }\` in reading order; optional \`title\`, \`author\`, \`lang\`, \`cover\` (a \`data:image/png\` or \`data:image/jpeg\` base64 URI, at most 2 MiB decoded) | \`{ epub, bytes, chapters }\`: \`epub\` the base64 of the EPUB \`portable-doc book\` writes for those docs as files \`name\`, one chapter each in the order sent, a contents list from the headings, \`data:\` images kept inline, checked as \`book --check\` checks it; rendered locally, nothing fetched; an invalid doc is a tool error naming it, and a reply over the size one reply may carry is a tool error naming its size |`;

export const schema = {
  annotations: LOCAL,
  description: `Make an EPUB 3 e-book from docs, locally, fetching nothing: one chapter per doc in the order sent, made with the renderer portable-doc render --format html --heading-ids uses, a contents list from the headings, and data: images kept inline. It is the archive portable-doc book writes for the docs as files named name, checked with book --check's structural check before it is returned. Gives { epub, bytes, chapters }, epub the book in base64. title is the book's title, else the first doc's title, else its name; lang else the first doc's meta.lang, else en; author a dc:creator; cover a data:image/png or data:image/jpeg base64 URI of at most ${MAX_COVER_BYTES} bytes decoded, the book's cover image. An invalid doc is a tool error with the validator's errors; a reply over the size one reply may carry is a tool error naming its size.`,
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOCS,
        description: 'the chapters in reading order: { name, doc }, name its file name such as intro.json',
        items: { type: 'object', properties: { name: { type: 'string' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      title: { type: 'string', description: "the book's title; else the first doc's title, else its name" },
      author: { type: 'string', description: "the book's author" },
      lang: { type: 'string', description: "the book's language tag, such as en or nb; else the first doc's meta.lang, else en" },
      cover: { type: 'string', description: `a data:image/png or data:image/jpeg base64 URI, at most ${MAX_COVER_BYTES} bytes decoded` },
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

function coverOf(uri) {
  if (uri === undefined) return undefined;
  const m = COVER.exec(uri);
  if (!m) throw bad('cover must be a data:image/png;base64,… or data:image/jpeg;base64,… URI');
  const data = Buffer.from(m[2], 'base64');
  if (data.length > MAX_COVER_BYTES) throw bad(`cover is ${data.length} bytes decoded, over the ${MAX_COVER_BYTES} a cover may be`);
  if (!MAGIC[m[1]].every((b, i) => data[i] === b)) throw bad(`cover says image/${m[1]} but its bytes are not a ${m[1]} image`);
  return { name: `images/cover.${m[1] === 'png' ? 'png' : 'jpg'}`, data, media: `image/${m[1]}` };
}

export async function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < 1 || docs.length > MAX_DOCS) throw bad(`docs must be 1 to ${MAX_DOCS} entries { name, doc }`);
  const names = new Set();
  for (const [i, entry] of docs.entries()) {
    if (!isMap(entry) || typeof entry.name !== 'string' || !Object.hasOwn(entry, 'doc')) throw bad(`docs[${i}] must be { name, doc }`);
    if (entry.name.trim() === '' || /[/\\]/.test(entry.name)) throw bad(`docs[${i}].name must be a file name, such as intro.json, with no / or \\`);
    if (names.has(entry.name)) throw bad(`docs[${i}].name ${JSON.stringify(entry.name)} is given twice; each chapter has its own name`);
    names.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  }
  const title = text(args, 'title');
  const author = text(args, 'author');
  const lang = text(args, 'lang');
  if (lang !== undefined && !LANG.test(lang)) throw bad('lang must be a language tag, such as en or pt-BR');
  const cover = coverOf(args.cover);
  for (const { name, doc } of docs) {
    const checked = validate(doc);
    if (!checked.ok) return result({ error: `${name} does not validate; explain turns its errors into words`, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) }, true, 'book');
  }
  const css = stylesheet();
  if (css === null) return result({ error: 'a book needs the built @portable-doc/react stylesheet; run npm run react:build' }, true, 'book');
  const made = await makeBook(docs.map(({ name, doc }) => ({ file: name, doc })), { title, lang, author, cover, css });
  if (made.missing) return result({ error: made.missing }, true, 'book');
  const problems = checkEpub(made.book);
  if (problems.length) return result({ error: 'the book fails book --check', problems }, true, 'book');
  return result({ epub: made.book.toString('base64'), bytes: made.book.length, chapters: made.chapters }, false, 'book');
}
