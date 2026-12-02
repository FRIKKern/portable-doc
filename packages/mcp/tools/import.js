// SPDX-License-Identifier: Apache-2.0
// The import MCP tool: text in any format `portable-doc import` reads, as the doc and notices it gives.
// tools.js lists this file as the tool import, at its order; the bin's --help and the README's tool
// table are built from help, flow and readme. See tools.js. One row of FORMATS per format: a new
// importer is one row here. Nothing is fetched: base_url only makes relative addresses full.

import path from 'node:path';
import { fromLatex } from '@portable-doc/text';
import { convert, convertHtml, convertOrg } from '../../cli/commands/import.js';
import { readCsv } from '../../cli/csv-import.js';
import { dataImages } from '../../cli/data-images.js';
import { fullAddresses } from '../../cli/import-url.js';
import { readNotebook } from '../../cli/notebook-import.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { LOCAL, bad, isMap, result } from '../tool-kit.js';

/** Each format: the extension its file has and how `portable-doc import <stem>.<ext> -o <stem>.json` reads it. */
export const FORMATS = {
  markdown: { ext: 'md', read: (text, { ids }) => convert(text, ids) },
  mdx: { ext: 'mdx', read: (text, { ids }) => convert(text, ids, true) },
  html: { ext: 'html', read: (text, { ids }) => convertHtml(text, ids) },
  notebook: { ext: 'ipynb', read: (text, { ids, stem }) => readNotebook(text, { ids, images: stem }) },
  org: { ext: 'org', read: (text, { ids }) => convertOrg(text, ids) },
  latex: { ext: 'tex', read: (text, { ids }) => convertOrg(text, ids, fromLatex) },
  csv: { ext: 'csv', read: (text, { ids, stem }) => readCsv(text, `${stem}.csv`, ids) },
  tsv: { ext: 'tsv', read: (text, { ids, stem }) => readCsv(text, `${stem}.tsv`, ids) },
};
const NAMES = Object.keys(FORMATS);

/** The most bytes of images (as base64) one reply carries; past it the rest are left out with a notice. */
export const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
const NAME = /^[^/\\\0]{1,200}$/;

export const order = 90;
export const help = 'turn text in any format import reads (Markdown, HTML, a notebook, Org, LaTeX, MDX, CSV) into a doc; fetches nothing';
export const flow = 'packages/cli/commands/import.js, one row per format, never a fetch ─► { doc: { title?, meta?, blocks }, notices, images }';
export const readme = `| \`import\` | \`text\` (the file's text, at most 16 MiB; a notebook's JSON as text or an object), \`format\` (${NAMES.map((f) => `\`${f}\``).join(', ')}), optional \`name\` (the file's name, default \`doc\`), \`ids\` (a boolean) and \`base_url\` (an absolute \`http\` or \`https\` address) | \`{ doc: { title?, meta?, blocks }, notices, images: [{ name, mime, data }] }\`: the doc and notices \`portable-doc import <name> -o <stem>.json --json\` gives for that file, a notebook's image outputs and each \`data:\` image written as the files it names (\`data\` base64, at most ${MAX_IMAGE_BYTES / 1024 / 1024} MiB in all, the rest left out with one \`images_left_out\` notice); with \`base_url\` each relative link and image address made full against it, in the result only; nothing is fetched; an unknown \`format\` is \`InvalidParams\` naming the formats, as is a \`text\` that is not a string or a notebook that is not one |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Turn the text of a file you already hold into a PortableDoc, as portable-doc import does for that file, in any format it reads: ${NAMES.join(', ')}. ` +
    "Gives { doc: { title?, meta?, blocks }, notices, images }: the doc and notices import -o <stem>.json gives (a CSV's title is name's stem), and images [{ name, mime, data }], data base64, for a notebook's image outputs and each data: image the import writes out as a file the doc points to. " +
    `Images past ${MAX_IMAGE_BYTES / 1024 / 1024} MiB in all are left out with one images_left_out notice. ids: true gives every block an id as import --ids does. ` +
    'This tool never fetches anything: no address in the text, and not base_url, is requested. base_url only makes relative link and image addresses in the result full. Then validate, apply_ops and render the doc.',
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: ['string', 'object'], description: "The file's text, at most 16 MiB; a notebook's JSON may be an object" },
      format: { type: 'string', enum: NAMES, description: `The file's format: ${NAMES.join(', ')}` },
      name: { type: 'string', description: "The file's name, such as report.ipynb: a CSV's title and the start of image file names; default doc" },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, nested ones too, as portable-doc import --ids' },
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

function stemOf(args) {
  if (!Object.hasOwn(args, 'name')) return 'doc';
  const v = args.name;
  if (typeof v !== 'string' || !NAME.test(v) || v.startsWith('.')) throw bad('name must be a file name such as report.ipynb, without a folder');
  return path.basename(v, path.extname(v)) || 'doc';
}

function textOf(args, format) {
  const v = args.text;
  const text = format === 'notebook' && isMap(v) ? JSON.stringify(v) : v;
  if (typeof text !== 'string') throw bad(`text must be a string${format === 'notebook' ? ', or a notebook as an object' : ''}`);
  if (Buffer.byteLength(text) > MAX_MESSAGE_BYTES) throw bad(`text is over ${MAX_MESSAGE_BYTES} bytes`);
  return text.replace(/^﻿/, '');
}

export function handler(args) {
  if (!Object.hasOwn(FORMATS, args.format)) throw bad(`format must be one of ${NAMES.join(', ')}, not ${JSON.stringify(String(args.format).slice(0, 60))}`);
  const text = textOf(args, args.format);
  if (Object.hasOwn(args, 'ids') && typeof args.ids !== 'boolean') throw bad('ids must be true or false');
  const stem = stemOf(args);
  const base = baseOf(args);
  const read = FORMATS[args.format].read(text, { ids: args.ids === true, stem });
  if (read.failure) throw bad(`text is ${read.failure.message}`);
  const { doc, notices } = read;
  // As import -o <stem>.json: the notebook's outputs and each data: image become files beside the doc.
  const files = [...(read.images ?? []), ...dataImages(doc, notices, { stem })];
  const images = [];
  let left = 0;
  let total = 0;
  for (const { name, data } of files) {
    const b64 = Buffer.from(data).toString('base64');
    if (total + b64.length > MAX_IMAGE_BYTES) left++;
    else (total += b64.length), images.push({ name, mime: MIME[path.extname(name).slice(1).toLowerCase()] ?? 'application/octet-stream', data: b64 });
  }
  if (left) notices.push({ code: 'images_left_out', path: '/blocks', count: left, fix: `${left} image${left === 1 ? '' : 's'} past the ${MAX_IMAGE_BYTES} bytes one reply carries; import the file with the command line to write them` });
  if (base) fullAddresses(doc, base);
  return result({ doc, notices, images }, false, 'import');
}
