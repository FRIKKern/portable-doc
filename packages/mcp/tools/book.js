// SPDX-License-Identifier: Apache-2.0
// The book MCP tool. tools.js lists this file as the tool book, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { makeBook, packImages, titleOf } from '../../cli/commands/book.js';
import { checkEpub } from '../../cli/epub-check.js';
import { imageSize } from '../../cli/image-size.js';
import { clip } from '../section.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MIN_CHAPTERS = 1;
export const MAX_CHAPTERS = 50;
// The largest cover, decoded.
export const MAX_COVER_BYTES = 2 * 1024 * 1024;
const COVER = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]*={0,2})$/;
const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
const NAME = /^[^/\\\0]{1,200}$/;

export const order = 255;
export const help = 'make an EPUB e-book from docs, one chapter each, as portable-doc book writes it';
export const flow = 'packages/cli/commands/book.js makeBook, then book --check ─► { epub, bytes, chapters }';
export const readme = `| \`book\` | \`docs\` (${MIN_CHAPTERS} to ${MAX_CHAPTERS} entries \`{ name, doc }\`, in reading order), optional \`title\`, \`author\`, \`lang\`, \`cover\` (a \`data:image/png\` or \`data:image/jpeg\` base64 URI, at most 2 MiB decoded) | \`{ epub, bytes, chapters }\`: \`epub\` the base64 of the EPUB 3 \`portable-doc book\` writes for those docs saved as files named \`name\`, in the order sent: one chapter each, titled by its doc's \`title\`, else its name, a contents list from the headings, \`[[wikilinks]]\` between them linked, base64 \`data:\` png, jpeg, gif and webp images packed into the book as \`book\` packs them (no file is read, nothing is fetched); the title is \`title\`, else the first doc's; the language \`lang\`, else the first doc's \`meta.lang\`, else \`en\`; \`author\` is the book's \`dc:creator\` and \`cover\` its cover image; the book passes \`book --check\` before it is sent; \`bytes\` its size and \`chapters\` how many; a doc that does not validate is a tool error \`{ error, errors, more }\` naming its index, and a reply over the size one reply may carry is a tool error naming its size |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Make an EPUB 3 e-book from ${MIN_CHAPTERS} to ${MAX_CHAPTERS} PortableDocs, one chapter each in the order sent, exactly as portable-doc book writes it for those docs saved as files: a contents list from the headings, wikilinks between chapters linked, base64 data: png, jpeg, gif and webp images packed into the book as portable-doc book packs them. ` +
    "title defaults to the first doc's title, else its name; lang to the first doc's meta.lang, else en; author becomes dc:creator; cover, a data:image/png or data:image/jpeg base64 URI of at most 2 MiB, becomes the cover image. " +
    'Gives { epub, bytes, chapters }: epub the base64 of the book, checked with portable-doc book --check first. Renders locally, reads no file and fetches nothing. A doc that does not validate is a tool error naming its index.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: MIN_CHAPTERS,
        maxItems: MAX_CHAPTERS,
        items: { type: 'object', properties: { name: { type: 'string', description: 'its file name, such as intro.json' }, doc: DOC }, required: ['name', 'doc'] },
        description: 'The chapters in reading order, each { name, doc }',
      },
      title: { type: 'string', description: "the book's title; else the first doc's title, else its name" },
      author: { type: 'string', description: "the book's author" },
      lang: { type: 'string', description: "the book's language tag, such as en or nb; else the first doc's meta.lang, else en" },
      cover: { type: 'string', description: 'a data:image/png or data:image/jpeg base64 URI, at most 2 MiB decoded' },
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
  const m = COVER.exec(uri);
  if (!m) throw bad('cover must be a data:image/png;base64,… or data:image/jpeg;base64,… URI');
  if (Math.floor((m[2].length * 3) / 4) > MAX_COVER_BYTES) throw bad(`cover is over ${MAX_COVER_BYTES} bytes decoded`);
  const data = Buffer.from(m[2], 'base64');
  const type = m[1];
  if (imageSize(data)?.type !== type) throw bad(`cover does not decode as a ${type} image`);
  return { name: type === 'png' ? 'cover.png' : 'cover.jpg', data, media: `image/${type}` };
}

export async function handler(args, size) {
  const { docs } = args;
  if (!Array.isArray(docs) || docs.length < MIN_CHAPTERS || docs.length > MAX_CHAPTERS) throw bad(`docs must hold ${MIN_CHAPTERS} to ${MAX_CHAPTERS} entries { name, doc }`);
  const seen = new Set();
  docs.forEach((entry, i) => {
    if (!isMap(entry) || Object.keys(entry).some((k) => k !== 'name' && k !== 'doc')) throw bad(`docs[${i}] must be { name, doc }`);
    if (typeof entry.name !== 'string' || !NAME.test(entry.name)) throw bad(`docs[${i}].name must be a file name, such as intro.json`);
    if (seen.has(entry.name)) throw bad(`docs[${i}].name ${JSON.stringify(clip(entry.name))} is used twice`);
    seen.add(entry.name);
    checkDoc(entry.doc, size, `docs[${i}].doc`);
  });
  const lang = text(args, 'lang');
  if (lang !== undefined && !LANG.test(lang)) throw bad(`lang must be a language tag such as en or pt-BR, not ${JSON.stringify(clip(lang))}`);
  const author = text(args, 'author');
  const title = text(args, 'title') ?? titleOf(docs[0].doc, docs[0].name);
  const cover = Object.hasOwn(args, 'cover') ? coverOf(typeof args.cover === 'string' ? args.cover : '') : undefined;
  for (const [i, { doc }] of docs.entries()) {
    const checked = validate(doc);
    if (checked.ok) continue;
    const n = checked.errors.length + (checked.more ?? 0);
    return result({ error: `docs[${i}] does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: checked.errors, ...(checked.more ? { more: checked.more } : {}) }, true, 'book');
  }
  // As book packs them, but reading no file: data: images go into the book, every other src stays as written.
  const packed = new Map();
  const quiet = { stderr: () => {} };
  const pack = (doc, file) => packImages(doc, file, packed, quiet, false);
  const made = await makeBook(docs.map(({ name, doc }) => ({ file: name, doc })), { title, lang, author, cover, pack, images: () => [...packed.values()] });
  if (made.missing) return result({ error: made.missing }, true, 'book');
  const problems = checkEpub(made.book);
  if (problems.length) return result({ error: `the book fails book --check: ${problems.map((p) => `${p.file ? `${p.file}: ` : ''}${p.message}`).join('; ')}` }, true, 'book');
  return result({ epub: made.book.toString('base64'), bytes: made.book.length, chapters: made.pages.length }, false, 'book');
}
