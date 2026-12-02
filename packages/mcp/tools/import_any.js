// SPDX-License-Identifier: Apache-2.0
// The import_any MCP tool: text in any format `portable-doc import` reads, as the doc, notices and
// image files `portable-doc import <name>.<ext> -o <name>.json` writes. tools.js lists this file as
// the tool import_any, at its order; the bin's --help and the README's tool table are built from
// help, flow and readme. See tools.js. Nothing is fetched: base_url only rewrites the result.

import { fromAsciiDoc, fromConfluence, fromLatex } from '@portable-doc/text';
import { eachBlock } from '../../cli/block-walk.js';
import { convert, convertHtml, convertOrg } from '../../cli/commands/import.js';
import { readCsv } from '../../cli/csv-import.js';
import { dataImages } from '../../cli/data-images.js';
import { fullAddresses } from '../../cli/import-url.js';
import { readNotebook } from '../../cli/notebook-import.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { LOCAL, bad, isMap, result } from '../tool-kit.js';

// The base64 text of all images one reply sends; an image past it is named in a notice instead.
export const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

// Each format: the file extension the CLI reads it by, and its read as commands/import.js does it.
// A format whose importer lands is one more row here.
export const FORMATS = {
  markdown: { ext: 'md', read: (text, o) => convert(text, o.ids) },
  mdx: { ext: 'mdx', read: (text, o) => convert(text, o.ids, true) },
  html: { ext: 'html', read: (text, o) => convertHtml(text, o.ids) },
  notebook: { ext: 'ipynb', read: (text, o) => readNotebook(text, { ids: o.ids, images: o.name }) },
  asciidoc: { ext: 'adoc', read: (text, o) => convertOrg(text, o.ids, fromAsciiDoc) },
  org: { ext: 'org', read: (text, o) => convertOrg(text, o.ids) },
  latex: { ext: 'tex', read: (text, o) => convertOrg(text, o.ids, fromLatex) },
  confluence: { ext: 'confluence', read: (text, o) => convertOrg(text, o.ids, fromConfluence) },
  csv: { ext: 'csv', read: (text, o) => readCsv(text, `${o.name}.csv`, o.ids) },
  tsv: { ext: 'tsv', read: (text, o) => readCsv(text, `${o.name}.tsv`, o.ids) },
};
const NAMES = Object.keys(FORMATS);

export const order = 256;
export const help = 'turn text in any format import reads into a doc, with notices and images; fetches nothing';
export const flow = `commands/import.js reads (${NAMES.join(', ')}), never a fetch ─► { doc, notices, images: [{ name, mime, data }] }`;
export const readme = `| \`import_any\` | \`text\` (a string, or a notebook's JSON as an object, at most 16 MiB), \`format\` (${NAMES.map((n) => `\`${n}\``).join(', ')}), optional \`name\` (the file name start, default \`doc\`), \`ids\` (a boolean) and \`base_url\` (an absolute \`http\` or \`https\` address) | \`{ doc, notices, images: [{ name, mime, data }] }\`: the doc and notices \`portable-doc import name.<ext> -o name.json\` writes for that format, and each image file it writes beside the doc (notebook outputs, \`data:\` images) as base64 \`data\`; images past 6 MiB of base64 in all are left out, each named in an \`image_not_sent\` notice; with \`base_url\` each relative link and image address made full against it, in the result only; nothing is fetched; an unknown \`format\` is \`InvalidParams\` naming the formats |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Turn text you already hold, in any format portable-doc import reads (${NAMES.join(', ')}), into a PortableDoc, as portable-doc import name.<ext> -o name.json does. ` +
    'Gives { doc, notices, images }: the doc and notices that import writes, and each image file it writes beside the doc (a notebook\'s image outputs, data: images) as { name, mime, data } with data base64; save each beside the doc. ' +
    'Images past 6 MiB of base64 in all are not sent, each named in an image_not_sent notice. ids: true gives every block an id as import --ids. ' +
    'This tool never fetches anything: no address in the text, and not base_url, is requested; base_url only makes relative link and image addresses in the result full.',
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: ['string', 'object'], description: "The file's text, or for a notebook its JSON as an object; at most 16 MiB" },
      format: { type: 'string', enum: NAMES, description: 'The format the text is in' },
      name: { type: 'string', default: 'doc', description: 'The file name start: a CSV\'s title, and the start of each image file name (report gives report-cell-4.png, report-images/…)' },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, nested ones too, as portable-doc import --ids' },
      base_url: { type: 'string', description: 'An absolute http or https address that relative links and images in the result are made full against; never fetched' },
    },
    required: ['text', 'format'],
    additionalProperties: false,
  },
};

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
const mimeOf = (name) => MIME[name.split('.').pop().toLowerCase()] ?? 'application/octet-stream';

function textOf(args) {
  const v = args.text;
  if (isMap(v) && args.format === 'notebook') return JSON.stringify(v);
  if (typeof v !== 'string') throw bad(args.format === 'notebook' ? 'text must be the notebook\'s JSON as an object, or its text' : 'text must be a string');
  return v.replace(/^\uFEFF/, '');
}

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

/** Make the doc's relative addresses full under `base`, but not the image files the import names itself. */
function withBase(doc, base, files) {
  const own = new Set(files.map((f) => f.name));
  const kept = [];
  eachBlock(doc.blocks, (b) => {
    const src = typeof b.src === 'string' ? b.src.replace(/^\.\//, '') : null;
    if (b.type !== 'image' || !own.has(src)) return;
    kept.push([b, b.src]);
    b.src = '';
  });
  fullAddresses(doc, base);
  for (const [b, src] of kept) b.src = src;
}

export function handler(args) {
  if (typeof args.format !== 'string' || !Object.hasOwn(FORMATS, args.format)) throw bad(`format must be one of ${NAMES.join(', ')}`);
  const format = FORMATS[args.format];
  const text = textOf(args);
  if (Buffer.byteLength(text) > MAX_MESSAGE_BYTES) throw bad(`text is over ${MAX_MESSAGE_BYTES} bytes`);
  if (Object.hasOwn(args, 'ids') && typeof args.ids !== 'boolean') throw bad('ids must be true or false');
  const name = nameOf(args);
  const base = baseOf(args);
  const out = format.read(text, { ids: args.ids === true, name });
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  // As import -o name.json: the doc's data: images moved to files beside it.
  const files = [...(out.images ?? []), ...dataImages(doc, notices, { stem: name })];
  if (base) withBase(doc, base, files);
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
  return result({ doc, notices, images }, false, 'import_any');
}
