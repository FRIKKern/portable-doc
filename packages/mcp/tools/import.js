// SPDX-License-Identifier: Apache-2.0
// The import MCP tool: text in any format portable-doc import reads as text, one tool for all of
// them. tools.js lists this file as the tool import, at its order; the bin's --help and the
// README's tool table are built from help, flow and readme. See tools.js.
//
// FORMATS is the one table of formats: each reads the text as portable-doc import reads a file of
// that kind, with the CLI's own functions, so the doc and notices are the ones the CLI gives. A new
// importer is one row. Nothing here fetches: base_url only rewrites addresses in the result.

import { fromConfluence, fromLatex } from '@portable-doc/text';
import { convert, convertHtml, convertOrg } from '../../cli/commands/import.js';
import { readCsv } from '../../cli/csv-import.js';
import { dataImages } from '../../cli/data-images.js';
import { dotRelative } from '../../cli/import-url.js';
import { addresses } from '../../cli/link-list.js';
import { readNotebook } from '../../cli/notebook-import.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { LOCAL, bad, isMap, result } from '../tool-kit.js';
import { MAX_IMAGE_BYTES } from './import_notebook.js';

/** Each format by name: read(text, { ids, name }) gives { doc, notices, images? } or { failure }; markdown says dotRelative applies with base_url. */
export const FORMATS = {
  markdown: { ext: 'md', markdown: true, read: (text, o) => convert(text, o.ids) },
  html: { ext: 'html', read: (text, o) => convertHtml(text, o.ids) },
  notebook: { ext: 'ipynb', json: true, read: (text, o) => readNotebook(text, { ids: o.ids, images: o.name }) },
  mdx: { ext: 'mdx', markdown: true, read: (text, o) => convert(text, o.ids, true) },
  csv: { ext: 'csv', read: (text, o) => readCsv(text, `${o.name}.csv`, o.ids) },
  tsv: { ext: 'tsv', read: (text, o) => readCsv(text, `${o.name}.tsv`, o.ids) },
  org: { ext: 'org', read: (text, o) => convertOrg(text, o.ids) },
  latex: { ext: 'tex', read: (text, o) => convertOrg(text, o.ids, fromLatex) },
  confluence: { ext: 'xml', read: (text, o) => convertOrg(text, o.ids, fromConfluence) },
};
const NAMES = Object.keys(FORMATS);

export const order = 258;
export const help = 'turn text in any format import reads (markdown, html, notebook, mdx, csv, …) into a doc; fetches nothing';
export const flow = `../cli import's readers, never a fetch ─► { doc, notices, images: [{ name, mime, data }] }`;
export const readme = `| \`import\` | \`text\` (the file's text, a notebook's JSON as text or an object, at most 16 MiB), \`format\` (${NAMES.map((n) => `\`${n}\``).join(', ')}), optional \`name\` (the file name start, default \`doc\`), \`ids\` (a boolean) and \`base_url\` (an absolute \`http\` or \`https\` address) | \`{ doc, notices, images: [{ name, mime, data }] }\`: the doc and notices \`portable-doc import name.<ext> -o name.json\` writes for that format, each notebook image output and each \`data:\` image as base64 \`data\` under the file name the import writes it to, images past 6 MiB of base64 in all named in an \`image_not_sent\` notice instead; with \`base_url\` each relative link and image address in the result made full against it; nothing is fetched; an unknown \`format\` is \`InvalidParams\` naming the formats |`;

export const schema = {
  annotations: LOCAL,
  description:
    `Turn text you already hold into a PortableDoc, in any format portable-doc import reads as text: ${NAMES.join(', ')}. ` +
    'Gives { doc, notices, images }: the doc and notices portable-doc import name.<ext> -o name.json writes for a file of that format, and each image the import would write beside the doc (a notebook\'s image outputs, a data: image) as { name, mime, data } with data base64, name the file the doc\'s image block points at; save each beside the doc. Images past 6 MiB of base64 in all are not sent, each named in an image_not_sent notice. ' +
    'ids: true gives every block an id as import --ids. base_url makes each relative link and image address in the result full against it. This tool never fetches anything: no address in the text, and not base_url, is requested. Then validate, apply_ops and render the doc.',
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: ['string', 'object'], description: "The file's text, at most 16 MiB; a notebook's JSON may be an object" },
      format: { type: 'string', enum: NAMES, description: `What the text is: ${NAMES.join(', ')}` },
      name: { type: 'string', default: 'doc', description: 'The doc file name without .json: image files are named for it (report gives report-cell-4.png), and a CSV table is titled with it' },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, nested ones too, as portable-doc import --ids' },
      base_url: { type: 'string', description: 'An absolute http or https address that relative links and images in the result are made full against; never fetched' },
    },
    required: ['text', 'format'],
    additionalProperties: false,
  },
};

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml' };
const mimeOf = (name) => MIME[name.split('.').pop().toLowerCase()] ?? 'application/octet-stream';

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

/** Each relative address in `doc` made full against `base`, except the image files the import names (`own`), which sit beside the doc. */
function fullAgainst(doc, base, own) {
  for (const { href, sets } of addresses(doc.blocks)) {
    if (href === '' || href.startsWith('#') || /^[a-z][a-z0-9+.-]*:/i.test(href) || own.has(href.replace(/^\.\//, ''))) continue;
    let full;
    try {
      full = new URL(href, base).href;
    } catch {
      continue;
    }
    for (const set of sets) set(full);
  }
}

export function handler(args) {
  if (!Object.hasOwn(FORMATS, args.format)) throw bad(`format must be one of ${NAMES.join(', ')}, not ${JSON.stringify(String(args.format)).slice(0, 80)}`);
  const format = FORMATS[args.format];
  const raw = args.text;
  if (typeof raw !== 'string' && !(format.json && isMap(raw))) throw bad(format.json ? 'text must be the notebook JSON as an object, or its text' : 'text must be a string');
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
  if (Buffer.byteLength(text) > MAX_MESSAGE_BYTES) throw bad(`text is over ${MAX_MESSAGE_BYTES} bytes`);
  if (Object.hasOwn(args, 'ids') && typeof args.ids !== 'boolean') throw bad('ids must be true or false');
  const name = nameOf(args);
  const base = baseOf(args);
  // A bare relative address (images/a.png) is written ./images/a.png first, as import of an address does, so it is kept and made full.
  const out = format.read(base && format.markdown ? dotRelative(text) : text, { ids: args.ids === true, name });
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  const files = out.images ?? [];
  if (base) fullAgainst(doc, base, new Set(files.map((f) => f.name)));
  // The doc's data: images as files named for the doc, as import -o name.json writes them.
  files.push(...dataImages(doc, notices, { stem: name }));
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
