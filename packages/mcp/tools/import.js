// SPDX-License-Identifier: Apache-2.0
// The import MCP tool: text in any format portable-doc import reads, as the doc and notices
// `portable-doc import <name>.<ext> -o <name>.json --json` gives, plus the images that import writes
// beside the doc. FORMATS is the one list: a format the CLI learns to import is one row here.
// tools.js lists this file as the tool import; see tools.js. Nothing is fetched.

import { fromAsciiDoc, fromConfluence, fromLatex, fromRst } from '@portable-doc/text';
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

/** Each format by name: its file extension for the CLI, and the CLI's read of its text as { doc, notices, images?, failure? }. */
export const FORMATS = {
  markdown: { ext: 'md', read: (text, o) => convert(text, o.ids) },
  html: { ext: 'html', read: (text, o) => convertHtml(text, o.ids) },
  notebook: { ext: 'ipynb', read: (text, o) => readNotebook(text, { ids: o.ids, images: o.name }) },
  asciidoc: { ext: 'adoc', read: (text, o) => convertOrg(text, o.ids, fromAsciiDoc) },
  rst: { ext: 'rst', read: (text, o) => convertOrg(text, o.ids, fromRst) },
  mdx: { ext: 'mdx', read: (text, o) => convert(text, o.ids, true) },
  csv: { ext: 'csv', read: (text, o) => readCsv(text, `${o.name}.csv`, o.ids) },
  tsv: { ext: 'tsv', read: (text, o) => readCsv(text, `${o.name}.tsv`, o.ids) },
  org: { ext: 'org', read: (text, o) => convertOrg(text, o.ids) },
  latex: { ext: 'tex', read: (text, o) => convertOrg(text, o.ids, fromLatex) },
  confluence: { ext: 'confluence', read: (text, o) => convertOrg(text, o.ids, fromConfluence) },
};
const NAMES = Object.keys(FORMATS).join(', ');

export const order = 257;
export const help = 'turn text in any format import reads (Markdown, HTML, notebook, AsciiDoc, …) into a doc; fetches nothing';
export const flow = '../cli import\'s readers, by format, never a fetch ─► { doc, notices, images: [{ name, mime, data }] }';
export const readme =
  `| \`import\` | \`text\` (the file's text, or a notebook's JSON as an object, at most 16 MiB), \`format\` (one of ${NAMES}), optional \`name\` (the file name without its extension, default \`doc\`), optional \`ids\` (a boolean) and \`base_url\` (an absolute \`http\` or \`https\` address) | ` +
  "`{ doc, notices, images: [{ name, mime, data }] }`: the doc and notices `portable-doc import name.<ext> -o name.json --json` gives, and each image it writes beside the doc (a notebook's outputs, a `data:` image) as base64 `data` under that file name; images past 6 MiB of base64 in all are left out, each named in an `image_not_sent` notice; with `base_url` each relative link and image address made full, in the result only; nothing is fetched; another `format` is `InvalidParams` naming the formats |";

export const schema = {
  annotations: LOCAL,
  description:
    `Turn text in any format portable-doc import reads (${NAMES}) into a PortableDoc, as portable-doc import name.<ext> -o name.json does. ` +
    'Gives { doc, notices, images }: the doc and notices the import gives, and each image the import writes beside the doc (a notebook\'s image outputs, a data: image) as { name, mime, data } with data base64, name the file the doc\'s image block points at; save each beside the doc. Images past 6 MiB of base64 in all are not sent, each named in an image_not_sent notice. ' +
    'This tool never fetches anything: no address in the text, and not base_url, is requested; base_url only makes relative link and image addresses in the result full. ids: true gives every block an id as import --ids. For a notebook, text may be its JSON as an object.',
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: ['string', 'object'], description: "The file's text, at most 16 MiB; for a notebook its JSON as text or as an object" },
      format: { type: 'string', enum: Object.keys(FORMATS), description: `What the text is: ${NAMES}` },
      name: { type: 'string', default: 'doc', description: "The file name without its extension: a CSV table's title, and the start of each image file name (report gives report-cell-4.png)" },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, nested ones too, as portable-doc import --ids' },
      base_url: { type: 'string', description: 'An absolute http or https address that relative links and images in the result are made full against; never fetched' },
    },
    required: ['text', 'format'],
    additionalProperties: false,
  },
};

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

function baseOf(args) {
  if (!Object.hasOwn(args, 'base_url')) return null;
  const v = args.base_url;
  const url = typeof v === 'string' && URL.canParse(v) ? new URL(v) : null;
  if (url === null || (url.protocol !== 'http:' && url.protocol !== 'https:')) throw bad('base_url must be an absolute http or https address');
  return url.href;
}

function nameOf(args) {
  if (!Object.hasOwn(args, 'name')) return 'doc';
  const v = args.name;
  if (typeof v !== 'string' || !v || v === '.' || v === '..' || /[/\\\0]/.test(v)) throw bad('name must be a file name start such as report, with no / or \\');
  return v;
}

export function handler(args) {
  if (typeof args.format !== 'string' || !Object.hasOwn(FORMATS, args.format)) throw bad(`format must be one of ${NAMES}; got ${JSON.stringify(String(args.format).slice(0, 40))}`);
  const format = FORMATS[args.format];
  const t = args.text;
  if (typeof t !== 'string' && !(args.format === 'notebook' && isMap(t))) throw bad(args.format === 'notebook' ? 'text must be the notebook JSON as an object, or its text' : 'text must be a string');
  const text = typeof t === 'string' ? t : JSON.stringify(t);
  if (Buffer.byteLength(text) > MAX_MESSAGE_BYTES) throw bad(`text is over ${MAX_MESSAGE_BYTES} bytes`);
  if (Object.hasOwn(args, 'ids') && typeof args.ids !== 'boolean') throw bad('ids must be true or false');
  const name = nameOf(args);
  const base = baseOf(args);
  const out = format.read(text, { ids: args.ids === true, name });
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  // base_url before the data: images move, as the CLI does for an address; the images it writes stay beside the doc.
  if (base) {
    const own = new Set((out.images ?? []).map((i) => i.name));
    const kept = [];
    eachBlock(doc.blocks, (b) => {
      if (b.type === 'image' && own.has(b.src)) kept.push([b, b.src]);
    });
    fullAddresses(doc, base);
    for (const [b, src] of kept) b.src = src;
  }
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
    images.push({ name: file, mime: MIME[file.split('.').pop().toLowerCase()] ?? 'application/octet-stream', data: base64 });
  }
  return result({ doc, notices, images }, false, 'import');
}
