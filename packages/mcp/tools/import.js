// SPDX-License-Identifier: Apache-2.0
// The import MCP tool: text an agent already holds, in any format portable-doc import reads from
// text, as the doc and notices `portable-doc import name.<ext> -o name.json` writes, with the images
// it would write beside the doc. One row of FORMATS per format, so a new importer is one row.
// tools.js lists this file as the tool import, at its order; see tools.js.

import { fromAsciiDoc, fromConfluence, fromLatex, fromRst } from '@portable-doc/text';
import { convert, convertHtml, convertOrg } from '../../cli/commands/import.js';
import { readCsv } from '../../cli/csv-import.js';
import { dataImages } from '../../cli/data-images.js';
import { dotRelative, fullAddresses } from '../../cli/import-url.js';
import { readNotebook } from '../../cli/notebook-import.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { LOCAL, bad, isMap, result } from '../tool-kit.js';
import { MAX_IMAGE_BYTES } from './import_notebook.js';

// Each format the import reads from text: the file extension it reads it by, and how. `name` is the
// doc's file name without .json: the start of each image file name, and a CSV table's title.
export const FORMATS = {
  markdown: { ext: 'md', read: (text, { ids }) => convert(text, ids), relative: true },
  mdx: { ext: 'mdx', read: (text, { ids }) => convert(text, ids, true), relative: true },
  html: { ext: 'html', read: (text, { ids }) => convertHtml(text, ids) },
  notebook: { ext: 'ipynb', read: (text, { ids, name }) => readNotebook(text, { ids, images: name }) },
  asciidoc: { ext: 'adoc', read: (text, { ids }) => convertOrg(text, ids, fromAsciiDoc) },
  rst: { ext: 'rst', read: (text, { ids }) => convertOrg(text, ids, fromRst) },
  org: { ext: 'org', read: (text, { ids }) => convertOrg(text, ids) },
  latex: { ext: 'tex', read: (text, { ids }) => convertOrg(text, ids, fromLatex) },
  confluence: { ext: 'confluence', read: (text, { ids }) => convertOrg(text, ids, fromConfluence) },
  csv: { ext: 'csv', read: (text, { ids, name }) => readCsv(text, `${name}.csv`, ids) },
  tsv: { ext: 'tsv', read: (text, { ids, name }) => readCsv(text, `${name}.tsv`, ids) },
};

const NAMES = Object.keys(FORMATS).join(', ');
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

export const order = 99;
export const help = 'turn text in any format import reads into a doc, with notices and images; fetches nothing';
export const flow = `../cli import's readers (${NAMES}), never a fetch ─► { doc, notices, images: [{ name, mime, data }] }`;
export const readme = `| \`import\` | \`text\` (the file's text, a notebook's JSON as text or an object, at most 16 MiB), \`format\` (one of ${Object.keys(FORMATS).map((f) => `\`${f}\``).join(', ')}), optional \`name\` (the doc's file name without \`.json\`, default \`doc\`), optional \`ids\` (a boolean), optional \`base_url\` (an absolute \`http\` or \`https\` address) | \`{ doc, notices, images: [{ name, mime, data }] }\`: the doc and notices \`portable-doc import name.<ext> -o name.json\` writes (\`--ids\` with \`ids: true\`), and each image it would write beside the doc (a notebook's outputs, a \`data:\` picture) as base64 under that file name; images past 6 MiB of base64 in all are left out, each named in an \`image_not_sent\` notice; with \`base_url\` each relative link and image address made full against it, in the result only; nothing is fetched; an unknown \`format\` is \`InvalidParams\` naming the formats |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Turn text you already hold into a PortableDoc, in any format portable-doc import reads: ${NAMES}. ` +
    'Gives { doc, notices, images }: the doc and notices portable-doc import name.<ext> -o name.json writes for that file, and each image the import would write beside the doc (a notebook\'s image outputs, a pasted data: picture) as { name, mime, data }, data base64 and name the file the doc points at; save each beside the doc. ' +
    'Images past 6 MiB of base64 in all are not sent, each named in an image_not_sent notice. ids: true gives every block an id as import --ids. ' +
    'This tool never fetches anything: no address in the text, and not base_url, is requested; base_url only makes relative link and image addresses in the result full. Then validate, apply_ops and render the doc.',
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: ['string', 'object'], description: "The file's text, at most 16 MiB; for a notebook its JSON as text or as an object" },
      format: { type: 'string', enum: Object.keys(FORMATS), description: `What the text is, read as import reads a file of that extension: ${Object.entries(FORMATS).map(([f, r]) => `${f} (.${r.ext})`).join(', ')}` },
      name: { type: 'string', default: 'doc', description: "The doc's file name without .json: images are named for it (report-cell-4.png, report-images/…), and a CSV table is titled with it" },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, nested ones too, as portable-doc import --ids' },
      base_url: { type: 'string', description: 'An absolute http or https address that relative links and images in the result are made full against; never fetched' },
    },
    required: ['text', 'format'],
    additionalProperties: false,
  },
};

function nameOf(args) {
  if (!Object.hasOwn(args, 'name')) return 'doc';
  const v = args.name;
  if (typeof v !== 'string' || !v || v === '.' || v === '..' || /[/\\\0]/.test(v)) throw bad('name must be a file name start such as report, with no / or \\');
  return v;
}

function baseOf(args) {
  if (!Object.hasOwn(args, 'base_url')) return null;
  const v = args.base_url;
  const url = typeof v === 'string' && URL.canParse(v) ? new URL(v) : null;
  if (url === null || (url.protocol !== 'http:' && url.protocol !== 'https:')) throw bad('base_url must be an absolute http or https address');
  return url.href;
}

/** An image's type by its file name's extension, as the import named it for its bytes. */
const mimeOf = (name) => MIME[name.split('.').pop().toLowerCase()] ?? 'application/octet-stream';

export function handler(args) {
  const row = Object.hasOwn(FORMATS, args.format) ? FORMATS[args.format] : null;
  if (!row) throw bad(`format must be one of ${NAMES}; got ${JSON.stringify(String(args.format)).slice(0, 80)}`);
  const v = args.text;
  if (typeof v !== 'string' && !(args.format === 'notebook' && isMap(v))) throw bad(args.format === 'notebook' ? "text must be the notebook's JSON, as text or an object" : 'text must be a string');
  // As import reads a file: a leading byte order mark dropped.
  const text = (typeof v === 'string' ? v : JSON.stringify(v)).replace(/^﻿/, '');
  if (Buffer.byteLength(text) > MAX_MESSAGE_BYTES) throw bad(`text is over ${MAX_MESSAGE_BYTES} bytes`);
  if (Object.hasOwn(args, 'ids') && typeof args.ids !== 'boolean') throw bad('ids must be true or false');
  const name = nameOf(args);
  const base = baseOf(args);
  // As import <address> does: a bare relative address kept as one, then made full.
  const out = row.read(base && row.relative ? dotRelative(text) : text, { ids: args.ids === true, name });
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  if (base) fullAddresses(doc, base);
  const files = [...(out.images ?? []), ...dataImages(doc, notices, { stem: name })];
  const images = [];
  let sent = 0;
  for (const { name: file, data } of files) {
    const base64 = data.toString('base64');
    if (sent + base64.length > MAX_IMAGE_BYTES) {
      notices.push({ code: 'image_not_sent', path: '/blocks', name: file, bytes: data.length, max: MAX_IMAGE_BYTES, fix: 'import with the command line, which writes each image beside the doc' });
      continue;
    }
    sent += base64.length;
    images.push({ name: file, mime: mimeOf(file), data: base64 });
  }
  return result({ doc, notices, images }, false, 'import');
}
