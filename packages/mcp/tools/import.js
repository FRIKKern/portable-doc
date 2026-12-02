// SPDX-License-Identifier: Apache-2.0
// The import MCP tool. tools.js lists this file as the tool import, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.
// One tool for every text format portable-doc import reads: FORMATS below is the one table, so a
// format whose importer lands later is one row. Nothing is fetched; base_url only rewrites addresses.

import { fromLatex } from '@portable-doc/text';
import { convert, convertHtml, convertOrg } from '../../cli/commands/import.js';
import { readCsv } from '../../cli/csv-import.js';
import { dataImages } from '../../cli/data-images.js';
import { fullAddresses } from '../../cli/import-url.js';
import { readNotebook } from '../../cli/notebook-import.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { LOCAL, bad, isMap, result } from '../tool-kit.js';

// Each format: the file extension portable-doc import knows it by, and its read(text, ids, name),
// as the command reads `<name><ext>`: { doc, notices, images? } or { failure }.
export const FORMATS = {
  markdown: { ext: '.md', read: (text, ids) => convert(text, ids) },
  mdx: { ext: '.mdx', read: (text, ids) => convert(text, ids, true) },
  html: { ext: '.html', read: (text, ids) => convertHtml(text, ids) },
  notebook: { ext: '.ipynb', read: (text, ids, name) => readNotebook(text, { ids, images: name }) },
  csv: { ext: '.csv', read: (text, ids, name) => readCsv(text, `${name}.csv`, ids) },
  tsv: { ext: '.tsv', read: (text, ids, name) => readCsv(text, `${name}.tsv`, ids) },
  org: { ext: '.org', read: (text, ids) => convertOrg(text, ids) },
  latex: { ext: '.tex', read: (text, ids) => convertOrg(text, ids, fromLatex) },
};
const NAMES = Object.keys(FORMATS);

// The images given back, their base64 counted together; past it each is named in images_left_out.
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
const NAME = /^[A-Za-z0-9_][\w.-]{0,99}$/;
// A scheme fullAddresses leaves alone, held by an image written beside the doc while base_url applies.
const KEEP = 'portable-doc-image:';

export const order = 240;
export const help = `turn ${NAMES.join(', ')} text already held into a doc, as import does; fetches nothing`;
export const flow = 'packages/cli import (convert, convertHtml, readNotebook, readCsv, convertOrg), never a fetch ─► { doc, notices, images? }';
export const readme = `| \`import\` | \`text\` (a string, at most 16 MiB; a notebook's JSON may be an object), \`format\` (one of ${NAMES.map((n) => `\`${n}\``).join(', ')}), optional \`ids\` (a boolean), \`name\` (the file's name without its extension, default \`doc\`) and \`base_url\` (an absolute \`http\` or \`https\` address) | \`{ doc, notices }\`, what \`portable-doc import <name>.<ext> -o <name>.json --json\` writes and prints for that text, plus \`images: [{ name, mime, data }]\` (base64) for a notebook's image outputs and data: images, the files that import writes beside the doc, at most ${MAX_IMAGE_BYTES / 1024 / 1024} MiB of them, the rest named in \`images_left_out\`; \`base_url\` makes each other relative link and image address full, in the result only; nothing is fetched, not any address in the text nor \`base_url\`; an unknown \`format\` is \`InvalidParams\` naming the formats |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Turn text you already hold in any format portable-doc import reads (${NAMES.join(', ')}) into a PortableDoc, as portable-doc import <name>.<ext> -o <name>.json does. ` +
    'Gives { doc, notices }: the doc import writes, which validate accepts, and the notices it prints for what it kept or changed. ' +
    "A notebook's image outputs and attachments, and data: images in any format, come back as images: [{ name, mime, data }] (data base64), the files import writes beside the doc, which the doc's image blocks name; past the byte cap the rest are named in images_left_out. " +
    'ids: true gives every block an id as import --ids does. This tool never fetches anything: no address in the text, and not base_url, is requested; base_url only makes relative link and image addresses in the result full. ' +
    'A notebook may be given as its JSON text or as the object. Then validate, apply_ops and render the doc.',
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: ['string', 'object'], description: "The file's text, at most 16 MiB; a notebook's JSON may be given as an object" },
      format: { type: 'string', enum: NAMES, description: `The format of text: ${NAMES.join(', ')}` },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, nested ones too, as portable-doc import --ids' },
      name: { type: 'string', description: "The file's name without its extension (a CSV's title, the start of each image's name); default doc" },
      base_url: { type: 'string', description: 'An absolute http or https address that relative links and images in the result are made full against; never fetched' },
    },
    required: ['text', 'format'],
    additionalProperties: false,
  },
};

function baseOf(args) {
  if (!Object.hasOwn(args, 'base_url')) return null;
  const v = args.base_url;
  const url = typeof v === 'string' && URL.canParse(v) ? new URL(v) : null;
  if (url === null || (url.protocol !== 'http:' && url.protocol !== 'https:')) throw bad('base_url must be an absolute http or https address');
  return url.href;
}

// Every src and href string in `doc`, nested anywhere, mapped through `change` (iterative, so a deep doc is fine).
function eachAddress(doc, change) {
  const stack = [doc];
  while (stack.length) {
    const v = stack.pop();
    if (Array.isArray(v)) stack.push(...v);
    else if (isMap(v)) {
      for (const [k, x] of Object.entries(v)) {
        if ((k === 'src' || k === 'href') && typeof x === 'string') v[k] = change(x);
        else if (typeof x === 'object' && x !== null) stack.push(x);
      }
    }
  }
}

/** Each relative address in `doc` made full against `base`, but those naming `files` written beside the doc. */
function withBase(doc, base, files) {
  const beside = new Set(files.flatMap((f) => [f.name, `./${f.name}`]));
  if (beside.size) eachAddress(doc, (a) => (beside.has(a) ? KEEP + a : a));
  fullAddresses(doc, base);
  if (beside.size) eachAddress(doc, (a) => (a.startsWith(KEEP) ? a.slice(KEEP.length) : a));
}

/** The files as { name, mime, data } up to MAX_IMAGE_BYTES of base64, and the names of the rest. */
function imagesOf(files) {
  const images = [];
  const left = [];
  let bytes = 0;
  for (const { name, data } of files) {
    const base64 = Buffer.from(data).toString('base64');
    if (bytes + base64.length > MAX_IMAGE_BYTES) left.push(name);
    else {
      bytes += base64.length;
      images.push({ name, mime: MIME[name.slice(name.lastIndexOf('.') + 1).toLowerCase()] ?? 'application/octet-stream', data: base64 });
    }
  }
  return { ...(images.length ? { images } : {}), ...(left.length ? { images_left_out: left } : {}) };
}

export function handler(args) {
  if (!Object.hasOwn(FORMATS, args.format)) throw bad(`format must be one of ${NAMES.join(', ')}, not ${JSON.stringify(String(args.format).slice(0, 40))}`);
  let text = args.text;
  if (args.format === 'notebook' && isMap(text)) text = JSON.stringify(text);
  if (typeof text !== 'string') throw bad(args.format === 'notebook' ? "text must be the notebook's JSON, as a string or an object" : 'text must be a string');
  if (Buffer.byteLength(text) > MAX_MESSAGE_BYTES) throw bad(`text is over ${MAX_MESSAGE_BYTES} bytes`);
  if (Object.hasOwn(args, 'ids') && typeof args.ids !== 'boolean') throw bad('ids must be true or false');
  if (Object.hasOwn(args, 'name') && !(typeof args.name === 'string' && NAME.test(args.name))) throw bad('name must be a file name without folders, letters, digits, dots, dashes and underscores, at most 100');
  const base = baseOf(args);
  const name = args.name ?? 'doc';
  const out = FORMATS[args.format].read(text, args.ids === true, name);
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  // As import -o <name>.json: data: images become files beside the doc, after the format's own.
  const files = [...(out.images ?? []), ...dataImages(doc, notices, { stem: name })];
  if (base) withBase(doc, base, files);
  return result({ doc, notices, ...imagesOf(files) }, false, 'import');
}
