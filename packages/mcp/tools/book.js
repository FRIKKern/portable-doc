// SPDX-License-Identifier: Apache-2.0
// The book MCP tool: an EPUB 3 e-book of the docs sent, the archive `portable-doc book` writes for
// them as files, base64. tools.js lists this file as the tool book, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { makeBook, titleOf } from '../../cli/commands/book.js';
import { checkEpub } from '../../cli/epub-check.js';
import { images } from '../../cli/commands/images.js';
import { stylesheet } from '../../cli/shared.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MIN_DOCS = 1;
export const MAX_DOCS = 50;
// The cover image's size once decoded; an e-reader shows it small.
export const MAX_COVER_BYTES = 2 * 1024 * 1024;
const COVER = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]*={0,2})$/;
const MAGIC = { png: [0x89, 0x50, 0x4e, 0x47], jpeg: [0xff, 0xd8, 0xff] };
const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
// An image sent inside a doc: a base64 data URI of a type an EPUB holds, packed in as a file, as the CLI packs a local one.
const DATA_IMAGE = /^data:(image\/(?:png|jpeg|gif|svg\+xml|webp));base64,([A-Za-z0-9+/]*={0,2})$/;
const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/svg+xml': '.svg', 'image/webp': '.webp' };

export const order = 250;
export const help = 'make an EPUB e-book of docs, one chapter each, as portable-doc book does';
export const flow = 'validate each doc, then cli book: one chapter per doc, contents from the headings, book --check ─► { epub, bytes, chapters }';
export const readme = `| \`book\` | \`docs\` (${MIN_DOCS} to ${MAX_DOCS} entries \`{ name, doc }\`, in reading order, \`name\` its file name such as \`intro.json\`); optional \`title\`, \`author\`, \`lang\` (such as \`en\` or \`nb-NO\`), \`cover\` (a \`data:image/png;base64,\` or \`data:image/jpeg;base64,\` URI, at most 2 MiB decoded) | \`{ epub, bytes, chapters }\`: \`epub\` the base64 of the EPUB \`portable-doc book\` writes for those docs as files, one chapter per doc in the order sent, each titled by its doc's \`title\` else its \`name\` without \`.json\`, a contents list from the headings, \`[[Target]]\` wikilinks between them linked; \`title\` else the first doc's title; \`lang\` else the first doc's \`meta.lang\`, else \`en\`; \`author\` is the book's \`dc:creator\`; \`cover\` its cover image; images given as base64 \`data:\` URIs (png, jpeg, gif, svg, webp) are packed into the book as \`portable-doc book\` packs a local image, nothing is read or fetched; the book passes \`portable-doc book --check\` before it is returned; \`bytes\` its size, \`chapters\` how many; an invalid doc is a tool error \`{ error, errors, more }\` naming its index; a reply over \`MAX_REPLY_BYTES\` is a tool error naming its size |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Make an EPUB 3 e-book of ${MIN_DOCS} to ${MAX_DOCS} PortableDocs, locally, fetching nothing: the archive portable-doc book writes for those docs as files, base64. ` +
    'docs is [{ name, doc }] in reading order, name the doc\'s file name such as intro.json; each doc is one chapter, titled by its title else its name without .json, with a contents list from its headings, and a [[Target]] wikilink naming another doc links to its chapter. ' +
    'title is the book\'s (else the first doc\'s title), author its dc:creator, lang its language (else the first doc\'s meta.lang, else en). ' +
    `cover, a data:image/png;base64, or data:image/jpeg;base64, URI of at most ${MAX_COVER_BYTES} bytes decoded, is the cover image. Images in the docs given as base64 data: URIs (png, jpeg, gif, svg, webp) are packed into the book, as portable-doc book packs a local image file; relative ones are not read, so send them as data: URIs. ` +
    'Gives { epub, bytes, chapters }: the base64 EPUB, its size and its chapter count, checked as portable-doc book --check checks it. An invalid doc is a tool error with the validator\'s errors.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: MIN_DOCS,
        maxItems: MAX_DOCS,
        description: 'The chapters, in reading order: { name, doc }',
        items: { type: 'object', properties: { name: { type: 'string', description: 'its file name, such as intro.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      title: { type: 'string', description: "the book's title; else the first doc's title" },
      author: { type: 'string', description: "the book's author" },
      lang: { type: 'string', description: "the book's language, such as en or nb-NO; else the first doc's meta.lang, else en" },
      cover: { type: 'string', description: 'the cover image: a data:image/png;base64, or data:image/jpeg;base64, URI' },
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

/** The cover as epubEntries takes it, { name, data, media }, or undefined; InvalidParams for anything but a small png or jpeg data URI. */
function coverOf(uri) {
  if (uri === undefined) return undefined;
  const m = COVER.exec(uri);
  if (!m) throw bad('cover must be a data:image/png;base64, or data:image/jpeg;base64, URI');
  const data = Buffer.from(m[2], 'base64');
  if (data.length > MAX_COVER_BYTES) throw bad(`cover is ${data.length} bytes decoded, over the ${MAX_COVER_BYTES} a cover may be`);
  if (!MAGIC[m[1]].every((b, i) => data[i] === b)) throw bad(`cover says image/${m[1]} but its bytes are not a ${m[1]} image`);
  return { name: `images/cover.${m[1] === 'png' ? 'png' : 'jpg'}`, data, media: `image/${m[1]}` };
}

// The doc, copied, with each base64 data: image put in the book as images/image-N.ext and its src pointed there;
// the same URI twice is one file. The renderer writes no data: src, so unpacked it would be left out.
function packData(doc, packed) {
  const copy = structuredClone(doc);
  for (const img of images(Array.isArray(copy) ? copy : copy.blocks)) {
    const m = img.type === 'field-image' ? null : DATA_IMAGE.exec(img.src);
    if (!m) continue;
    let entry = packed.get(img.src);
    if (!entry) packed.set(img.src, (entry = { name: `images/image-${packed.size + 1}${EXT[m[1]]}`, data: Buffer.from(m[2], 'base64'), media: m[1] }));
    img.block.src = `./${entry.name}`;
  }
  return copy;
}

export async function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < MIN_DOCS || docs.length > MAX_DOCS) throw bad(`docs must hold ${MIN_DOCS} to ${MAX_DOCS} entries { name, doc }`);
  docs.forEach((entry, i) => {
    if (!isMap(entry) || typeof entry.name !== 'string' || entry.name.trim() === '' || !Object.hasOwn(entry, 'doc')) throw bad(`docs[${i}] must be { name, doc }, name its file name such as intro.json`);
    const extra = Object.keys(entry).find((k) => k !== 'name' && k !== 'doc');
    if (extra !== undefined) throw bad(`docs[${i}] takes only name and doc, not ${JSON.stringify(extra)}`);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  const [title, author, lang] = ['title', 'author', 'lang'].map((key) => text(args, key));
  if (lang !== undefined && !LANG.test(lang)) throw bad('lang must be a language tag, such as en or nb-NO');
  const cover = coverOf(Object.hasOwn(args, 'cover') ? args.cover : undefined);
  for (const [i, { doc }] of docs.entries()) {
    const checked = validate(doc);
    if (checked.ok) continue;
    const n = checked.errors.length + (checked.more ?? 0);
    return result({ error: `docs[${i}].doc does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) }, true, 'book');
  }
  const css = stylesheet();
  if (css === null) return result({ error: 'book needs the built @portable-doc/react stylesheet; run npm run react:build' }, true, 'book');
  const files = docs.map(({ name, doc }) => ({ file: name.trim(), doc }));
  const packed = new Map();
  const made = await makeBook(files, { title: title ?? titleOf(files[0].doc, files[0].file), css, author, cover, ...(lang ? { lang } : {}), prepare: (doc) => packData(doc, packed), images: () => [...packed.values()] });
  if (made.missing) return result({ error: `book needs the built @portable-doc/react: ${made.missing}` }, true, 'book');
  const problems = checkEpub(made.book);
  if (problems.length) return result({ error: `the book fails the book --check structural check (${problems.length} problem${problems.length === 1 ? '' : 's'})`, problems }, true, 'book');
  return result({ epub: made.book.toString('base64'), bytes: made.book.length, chapters: made.pages.length }, false, 'book');
}
