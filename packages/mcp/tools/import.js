// SPDX-License-Identifier: Apache-2.0
// The import MCP tool: text an agent already holds, in any format portable-doc import reads, as the
// doc and notices that `portable-doc import <file> -o doc.json` gives, plus the pictures that import
// would write beside doc.json. tools.js lists this file as the tool import, at its order; the bin's
// --help and the README's tool table are built from help, flow and readme. See tools.js.
// A format is one row of FORMATS: its name, how its text reads, and whether it may come as JSON.

import { convert, convertHtml } from '../../cli/commands/import.js';
import { eachBlock } from '../../cli/block-walk.js';
import { dataImages } from '../../cli/data-images.js';
import { fullAddresses } from '../../cli/import-url.js';
import { readNotebook } from '../../cli/notebook-import.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { LOCAL, bad, isMap, result } from '../tool-kit.js';

// The -o doc the import names its pictures for: doc-cell-3.png, doc-images/<hash>.png.
const STEM = 'doc';

// Each format portable-doc import reads: (text, ids) => { doc, notices, images? } or { failure }.
export const FORMATS = {
  markdown: { read: (text, ids) => convert(text, ids) },
  html: { read: (text, ids) => convertHtml(text, ids) },
  notebook: { read: (text, ids) => readNotebook(text, { ids, images: STEM }), json: true },
};
const NAMES = Object.keys(FORMATS);

// The most picture bytes (base64) one reply carries; past it a picture is named in a notice instead.
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MIME = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

export const order = 290;
export const help = `turn ${NAMES.join(', ')} text already held into a doc, with notices and pictures; fetches nothing`;
export const flow = `FORMATS row (${NAMES.join(', ')}) ─► the portable-doc import reader, never a fetch ─► { doc, notices, images? }`;
export const readme =
  `| \`import\` | \`text\` (a string, at most 16 MiB; a notebook's JSON as text or an object), \`format\` (one of ${NAMES.map((n) => `\`${n}\``).join(', ')}), optional \`ids\` (a boolean) and \`base_url\` (an absolute \`http\` or \`https\` address) | ` +
  "`{ doc, notices, images? }`: the doc and notices `portable-doc import <file> -o doc.json` gives for that file, with `ids` as `--ids`, and with `base_url` each relative link and image address made full against it; `images` `[{ name, mime, data }]` (base64) are the notebook outputs and data: pictures that import writes beside doc.json, at most 8 MiB in all, one more `image_not_returned` notice each past it; nothing is fetched; an unknown `format` is `InvalidParams` naming the formats |";

export const schema = {
  annotations: LOCAL,
  description:
    `Turn text you already hold, in any format portable-doc import reads (${NAMES.join(', ')}), into a PortableDoc. ` +
    'Gives { doc, notices, images? }: the doc and notices portable-doc import <file> -o doc.json gives for that file, a doc that validate accepts. ' +
    'images [{ name, mime, data }] (data in base64) are the pictures that import writes beside doc.json: notebook outputs and data: images, which the doc names by those names. ' +
    'This tool never fetches anything: no address in the text, and not base_url, is requested; base_url only makes relative link and image addresses in the result full. ' +
    'Then validate, apply_ops and render the doc.',
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: ['string', 'object'], description: "The file's text, at most 16 MiB; a notebook's JSON may be given as an object" },
      format: { type: 'string', enum: NAMES, description: `The format of text: ${NAMES.join(', ')}` },
      ids: { type: 'boolean', description: 'Give every block an id, as portable-doc import --ids does (default false)' },
      base_url: { type: 'string', description: 'An absolute http or https address that relative links and images in the result are made full against; never fetched' },
    },
    required: ['text', 'format'],
    additionalProperties: false,
  },
};

const shown = (v) => (typeof v === 'string' ? JSON.stringify(v.slice(0, 40)) : JSON.stringify(v) ?? String(v));

function baseOf(args) {
  if (!Object.hasOwn(args, 'base_url')) return null;
  const v = args.base_url;
  const url = typeof v === 'string' && URL.canParse(v) ? new URL(v) : null;
  if (url === null || (url.protocol !== 'http:' && url.protocol !== 'https:')) throw bad('base_url must be an absolute http or https address');
  return url.href;
}

/** Each written picture as { name, mime, data }, in the cap; one image_not_returned notice per picture past it. */
function returned(files, notices) {
  const images = [];
  let bytes = 0;
  for (const { name, data } of files) {
    const base64 = data.toString('base64');
    if (bytes + base64.length > MAX_IMAGE_BYTES) {
      notices.push({ code: 'image_not_returned', path: '/blocks', name, bytes: data.length, fix: `the pictures of one reply stop at ${MAX_IMAGE_BYTES} base64 bytes; import the file with portable-doc import -o to write it` });
      continue;
    }
    bytes += base64.length;
    images.push({ name, mime: MIME[name.slice(name.lastIndexOf('.') + 1)] ?? 'application/octet-stream', data: base64 });
  }
  return images;
}

export function handler(args) {
  if (!Object.hasOwn(FORMATS, args.format)) throw bad(`format must be one of ${NAMES.join(', ')}, not ${shown(args.format)}`);
  const format = FORMATS[args.format];
  const given = format.json && isMap(args.text) ? JSON.stringify(args.text) : args.text;
  if (typeof given !== 'string') throw bad(`text must be a string${format.json ? ' or an object' : ''}`);
  if (Buffer.byteLength(given) > MAX_MESSAGE_BYTES) throw bad(`text is over ${MAX_MESSAGE_BYTES} bytes`);
  if (Object.hasOwn(args, 'ids') && typeof args.ids !== 'boolean') throw bad('ids must be true or false');
  const base = baseOf(args);
  // As read() gives a file to portable-doc import: a leading byte order mark dropped.
  const out = format.read(given.replace(/^\uFEFF/, ''), args.ids === true);
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  const files = out.images ?? [];
  if (base) {
    // The notebook's pictures keep the names they come back under.
    const named = new Set(files.map((f) => f.name));
    const kept = [];
    eachBlock(doc.blocks, (b) => {
      if (b.type === 'image' && named.has(b.src)) kept.push([b, b.src]);
    });
    fullAddresses(doc, base);
    for (const [b, src] of kept) b.src = src;
  }
  // The data: pictures as import -o doc.json moves them out, after the notebook's own.
  files.push(...dataImages(doc, notices, { stem: STEM }));
  const images = returned(files, notices);
  return result({ doc, notices, ...(images.length ? { images } : {}) }, false, 'import');
}
