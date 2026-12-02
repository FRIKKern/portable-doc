// SPDX-License-Identifier: Apache-2.0
// The import MCP tool: text in any format portable-doc import reads, as the doc and notices the CLI
// gives, through the CLI's own readers. tools.js lists this file as the tool import, at its order; the
// bin's --help and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { convert, convertHtml, convertOrg } from '../../cli/commands/import.js';
import { readCsv } from '../../cli/csv-import.js';
import { dataImages } from '../../cli/data-images.js';
import { addresses } from '../../cli/link-list.js';
import { readNotebook } from '../../cli/notebook-import.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { LOCAL, bad, isMap, result } from '../tool-kit.js';

// One row per format import reads from text: its file extension, and its read as the CLI does it.
// `name` is the file's name, `stem` that name without its extension (the -o doc's, which names images).
// A new importer on main is one row here.
const FORMATS = {
  markdown: { ext: 'md', read: (text, { ids }) => convert(text, ids) },
  mdx: { ext: 'mdx', read: (text, { ids }) => convert(text, ids, true) },
  html: { ext: 'html', read: (text, { ids }) => convertHtml(text, ids) },
  org: { ext: 'org', read: (text, { ids }) => convertOrg(text, ids) },
  csv: { ext: 'csv', read: (text, { ids, name }) => readCsv(text, name, ids) },
  tsv: { ext: 'tsv', read: (text, { ids, name }) => readCsv(text, name, ids) },
  notebook: { ext: 'ipynb', read: (text, { ids, stem }) => readNotebook(text, { ids, images: stem }) },
};
const NAMES = Object.keys(FORMATS);

// The most image bytes one reply carries, decoded (about 5.3 MiB as base64, under the reply cap).
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MIME = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };

export const order = 110;
export const help = 'turn Markdown, MDX, HTML, Org, CSV, TSV or notebook text into a doc, with notices; fetches nothing';
export const flow = `portable-doc import's readers (${NAMES.join(', ')}), never a fetch ─► { doc, notices, images }`;
export const readme = `| \`import\` | \`text\` (a string, at most 16 MiB; a notebook's JSON as text or an object), \`format\` (one of ${NAMES.map((f) => `\`${f}\``).join(', ')}), optional \`name\` (the file's name), \`ids\` (a boolean) and \`base_url\` (an absolute \`http\` or \`https\` address) | \`{ doc, notices, images }\`, what \`portable-doc import <name> -o <stem>.json\` writes for that file: the same doc and notices (a CSV's title its \`name\`), and each notebook output and \`data:\` image it would write beside the doc as \`{ name, mime, data }\` (base64), at most ${MAX_IMAGE_BYTES / 1024 / 1024} MiB in all, the rest left out with one \`images_left_out\` notice; with \`base_url\` each other relative link and image address made full against it, in the result only; nothing is fetched; an unknown \`format\`, a \`text\` that is not a string, or a notebook that is not one is \`InvalidParams\` |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Turn text you already hold in any format portable-doc import reads (${NAMES.join(', ')}) into a PortableDoc, with the same readers, giving the same doc and notices the CLI gives for that file. ` +
    'Gives { doc, notices, images }: images holds each notebook output and data: image the CLI would write beside the doc, as { name, mime, data } with data in base64, and the doc points at each by its name. ' +
    'This tool never fetches anything: no address in the text, and not base_url, is requested; base_url only makes the other relative link and image addresses in the result full. ' +
    'ids: true gives every block an id, as import --ids does. Then validate, apply_ops and render the doc.',
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: ['string', 'object'], description: "The file's text, at most 16 MiB; a notebook's JSON may be given as an object" },
      format: { type: 'string', enum: NAMES, description: 'What the text is' },
      name: { type: 'string', description: "The file's name, such as sales.csv: a CSV's title, and the start of each image's name; default doc.<ext>" },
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

function nameOf(args, ext) {
  if (!Object.hasOwn(args, 'name')) return `doc.${ext}`;
  const v = args.name;
  if (typeof v !== 'string' || !v || v.length > 255 || /[/\\\0]/.test(v)) throw bad("name must be a file's name, such as sales.csv, with no folder");
  return v;
}

// Each relative address in `doc` made full against `base`, as import-url's fullAddresses does, but for
// the images this reply carries (`own`), which stay as named so they match `images`.
function fullAddresses(doc, base, own) {
  for (const { href, sets } of addresses(doc.blocks)) {
    if (href === '' || href.startsWith('#') || own.has(href) || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
    let full;
    try {
      full = new URL(href, base).href;
    } catch {
      continue;
    }
    for (const set of sets) set(full);
  }
}

// The image files as { name, mime, data }, up to MAX_IMAGE_BYTES; the rest counted in one notice.
function imageList(files, notices) {
  const out = [];
  let bytes = 0;
  const left = [];
  for (const f of files) {
    if (bytes + f.data.length > MAX_IMAGE_BYTES) left.push(f);
    else {
      bytes += f.data.length;
      out.push({ name: f.name, mime: MIME[path.extname(f.name).slice(1).toLowerCase()] ?? 'application/octet-stream', data: f.data.toString('base64') });
    }
  }
  if (left.length) {
    const over = left.reduce((n, f) => n + f.data.length, 0);
    notices.push({ code: 'images_left_out', path: '/blocks', images: left.length, bytes: over, fix: `${left.length} image${left.length === 1 ? '' : 's'}, ${over} bytes, over the ${MAX_IMAGE_BYTES} a reply carries; import with the command line, which writes each image beside the doc` });
  }
  return out;
}

export function handler(args) {
  if (!Object.hasOwn(FORMATS, args.format)) throw bad(`format must be one of ${NAMES.join(', ')}, not ${JSON.stringify(String(args.format)).slice(0, 80)}`);
  const { ext, read } = FORMATS[args.format];
  const notebookObject = args.format === 'notebook' && isMap(args.text);
  if (typeof args.text !== 'string' && !notebookObject) throw bad(args.format === 'notebook' ? "text must be the notebook's JSON, as a string or an object" : 'text must be a string');
  const text = (notebookObject ? JSON.stringify(args.text) : args.text).replace(/^﻿/, '');
  if (Buffer.byteLength(text) > MAX_MESSAGE_BYTES) throw bad(`text is over ${MAX_MESSAGE_BYTES} bytes`);
  if (Object.hasOwn(args, 'ids') && typeof args.ids !== 'boolean') throw bad('ids must be true or false');
  const name = nameOf(args, ext);
  const stem = path.basename(name, path.extname(name));
  const base = baseOf(args);
  const out = read(text, { ids: args.ids === true, name, stem });
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  const files = [...(out.images ?? [])];
  if (base) fullAddresses(doc, base, new Set(files.flatMap((f) => [f.name, `./${f.name}`])));
  const all = files.concat(dataImages(doc, notices, { stem }));
  return result({ doc, notices, images: imageList(all, notices) }, false, 'import');
}
