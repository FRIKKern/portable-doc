// SPDX-License-Identifier: Apache-2.0
// The book MCP tool. tools.js lists this file as the tool book, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { bookEntries, titleOf } from '../../cli/commands/book.js';
import { checkEpub } from '../../cli/epub-check.js';
import { stylesheet } from '../../cli/shared.js';
import { zip } from '../../cli/zip.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MIN_DOCS = 1;
export const MAX_DOCS = 50;
// The cover image, decoded: a phone-sized cover is well under it.
export const MAX_COVER_BYTES = 2 * 1024 * 1024;
const COVER = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=\s]*)$/;
const MAGIC = { png: [0x89, 0x50, 0x4e, 0x47], jpeg: [0xff, 0xd8, 0xff] };
const LANG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;
const NAME = /^[^/\\]{1,200}$/;

export const order = 290;
export const help = 'make an EPUB e-book from docs, one chapter each, as portable-doc book writes it';
export const flow = 'cli/commands/book.js bookEntries, zip.js, then book --check ─► { epub, bytes, chapters }';
export const readme = `| \`book\` | \`docs\` (${MIN_DOCS} to ${MAX_DOCS} \`{ name, doc }\`, in reading order), optional \`title\`, \`author\`, \`lang\`, \`cover\` (a \`data:image/png\` or \`data:image/jpeg\` base64 URI, at most ${MAX_COVER_BYTES} bytes decoded) | \`{ epub, bytes, chapters }\`: \`epub\` the base64 of the EPUB 3 that \`portable-doc book\` writes for those docs saved as files of those names (one chapter each, in the order sent, a contents list from the headings, \`[[wikilinks]]\` between them linked), checked as \`book --check\` checks it before it is returned; \`bytes\` its size and \`chapters\` how many; the title is \`title\`, else the first doc's \`title\`, else its name; a doc that does not validate is a tool error \`{ error, errors, more }\` naming its index; a reply over the size one reply may carry is a tool error naming its size |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Make an EPUB 3 e-book from ${MIN_DOCS} to ${MAX_DOCS} PortableDocs, one chapter each in the order sent, as portable-doc book writes it for those docs saved as files of those names: ` +
    'the same renderer and stylesheet, a contents list from the headings, [[wikilinks]] between the docs linked to their chapter; web images stay links and other images are as book leaves them, since nothing is read from disk. ' +
    'Gives { epub, bytes, chapters }: epub the base64 of the .epub file, checked with the book --check structural check before it is returned. ' +
    "title is else the first doc's title, else its name; lang else the first doc's meta.lang, else en; author goes in as dc:creator; cover, a data:image/png or data:image/jpeg base64 URI, becomes the book's cover image. " +
    'Renders locally and fetches nothing. A doc that does not validate is a tool error with the validator\'s errors, and so is a book too big for one reply.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: MIN_DOCS,
        maxItems: MAX_DOCS,
        description: 'The chapters in reading order: each a name (as its file name, such as intro.json) and its doc',
        items: { type: 'object', properties: { name: { type: 'string' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      title: { type: 'string', description: "The book's title; else the first doc's title, else its name" },
      author: { type: 'string', description: "The book's author" },
      lang: { type: 'string', description: "The book's language, such as en or nb-NO; else the first doc's meta.lang, else en" },
      cover: { type: 'string', description: `A data:image/png or data:image/jpeg base64 URI, at most ${MAX_COVER_BYTES} bytes decoded` },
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

/** The cover from its data: URI: { name, data, media }; InvalidParams when it is not a png or jpeg under the cap. */
function coverOf(uri) {
  const m = COVER.exec(uri);
  if (!m) throw bad('cover must be a data:image/png;base64,… or data:image/jpeg;base64,… URI');
  const data = Buffer.from(m[2].replace(/\s/g, ''), 'base64');
  if (data.length > MAX_COVER_BYTES) throw bad(`cover is ${data.length} bytes decoded, over the ${MAX_COVER_BYTES} a cover may be`);
  if (!MAGIC[m[1]].every((b, i) => data[i] === b)) throw bad(`cover does not hold a ${m[1]} image`);
  return { name: `images/cover.${m[1] === 'png' ? 'png' : 'jpg'}`, data, media: `image/${m[1]}` };
}

export async function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < MIN_DOCS || docs.length > MAX_DOCS) throw bad(`docs must hold ${MIN_DOCS} to ${MAX_DOCS} { name, doc } entries`);
  const seen = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry) || typeof entry.name !== 'string' || !NAME.test(entry.name)) throw bad(`docs[${i}] must be { name, doc }, name a file name of 1 to 200 characters without / or \\`);
    if (seen.has(entry.name)) throw bad(`docs[${i}] repeats the name ${JSON.stringify(entry.name)}; each chapter's name is its own`);
    seen.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  const title = text(args, 'title') ?? titleOf(docs[0].doc, docs[0].name);
  const author = text(args, 'author');
  const lang = text(args, 'lang');
  if (lang !== undefined && !LANG.test(lang)) throw bad('lang must be a language tag, such as en or nb-NO');
  const cover = Object.hasOwn(args, 'cover') ? coverOf(typeof args.cover === 'string' ? args.cover : '') : undefined;
  for (const [i, { name, doc }] of docs.entries()) {
    const checked = validate(doc);
    if (checked.ok) continue;
    const n = checked.errors.length + (checked.more ?? 0);
    return result({ error: `docs[${i}] (${name}) does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) }, true, 'book');
  }
  const css = stylesheet();
  if (css === null) return result({ error: 'a book needs the built @portable-doc/react stylesheet; run npm run react:build' }, true, 'book');
  const made = await bookEntries(docs.map(({ name, doc }) => ({ file: name, doc })), { title, css, lang, author, cover });
  if (made.missing) return result({ error: made.missing }, true, 'book');
  const epub = zip(made.entries);
  const problems = checkEpub(epub);
  if (problems.length) return result({ error: `the book fails its structural check: ${problems.map((p) => `${p.file ? `${p.file}: ` : ''}${p.message}`).join('; ')}` }, true, 'book');
  return result({ epub: epub.toString('base64'), bytes: epub.length, chapters: made.pages.length }, false, 'book');
}
