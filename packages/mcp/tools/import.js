// SPDX-License-Identifier: Apache-2.0
// The import MCP tool: text in any format portable-doc import reads, or a binary file's bytes as base64,
// as the doc and notices `portable-doc import <name>.<ext> -o <name>.json --json` gives, plus the images
// that import writes beside the doc. FORMATS and BINARY come from import's one table
// (packages/cli/import-formats.js): each row it reads from text, and each zipped row read from bytes.
// tools.js lists this file as the tool import; see tools.js. Nothing is fetched and nothing is written.

import { eachBlock } from '../../cli/block-walk.js';
import { importText } from '../../cli/commands/import.js';
import { dataImages } from '../../cli/data-images.js';
import { withIds } from '../../cli/import-ids.js';
import { INPUT_FORMATS, TEXT_READS } from '../../cli/import-formats.js';
import { fullAddresses } from '../../cli/import-url.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { LOCAL, argumentText, bad, isMap, result } from '../tool-kit.js';

// The base64 text of all images one reply sends; an image past it is named in a notice instead.
export const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

/** Each format by name: the row's own file ending, which portable-doc import tells it by (importText reads the text as that file). */
export const formatsOf = (rows = TEXT_READS) => Object.fromEntries(rows.filter((row) => row.read).map((row) => [row.id, { ext: row.ends[0] }]));
export const FORMATS = formatsOf();
const NAMES = Object.keys(FORMATS).join(', ');

// The zipped rows import reads from a file's bytes (zip.js and its inflate caps), each by its module's
// read<Name>(bytes, { stem }), as import reads the file: Word, OpenDocument, PowerPoint, Excel and EPUB.
const ZIPPED = new Set(['docx', 'odt', 'pptx', 'xlsx', 'epub']);
/** Each binary format by name: its row in the table, which names the module that reads it. */
export const BINARY = Object.fromEntries(INPUT_FORMATS.filter((row) => ZIPPED.has(row.id)).map((row) => [row.id, row]));
const BINARY_NAMES = Object.keys(BINARY).join(', ');
const MODULES = Object.fromEntries(await Promise.all(Object.values(BINARY).map(async (row) => [row.id, await import(`../../cli/${row.module}`)])));

export const order = 257;
export const help = 'turn text in any format import reads (Markdown, HTML, notebook, …), or a binary file (Word, Excel, …) as base64, into a doc; fetches nothing';
export const flow = '../cli import\'s importText, or the format\'s byte reader, by format, never a fetch ─► { doc, notices, images: [{ name, mime, data }] }';
export const readme =
  `| \`import\` | \`text\` (the file's text, or a notebook's JSON as an object, at most 16 MiB) or \`data\` (the base64 of a binary file's bytes, at most 16 MiB once decoded, for ${BINARY_NAMES}), \`format\` (one of ${NAMES}, ${BINARY_NAMES}), optional \`name\` (the file name without its extension, default \`doc\`), optional \`ids\` (a boolean) and \`base_url\` (an absolute \`http\` or \`https\` address) | ` +
  "`{ doc, notices, images: [{ name, mime, data }] }`: the doc and notices `portable-doc import name.<ext> -o name.json --json` gives, and each image it writes beside the doc (a notebook's outputs, a `data:` image) as base64 `data` under that file name; images past 6 MiB of base64 in all are left out, each named in an `image_not_sent` notice; with `base_url` each relative link and image address made full, in the result only; nothing is fetched; another `format`, bad base64, `data` with a text format, `text` with a binary one, and both or neither of `text` and `data` are `InvalidParams` naming the cause |";

export const schema = {
  annotations: LOCAL,
  description:
    `Turn text in any format portable-doc import reads (${NAMES}), or a binary file's bytes (${BINARY_NAMES}) sent as base64 data, into a PortableDoc, as portable-doc import name.<ext> -o name.json does. ` +
    "Gives { doc, notices, images }: the doc and notices the import gives, and each image the import writes beside the doc (a notebook's image outputs, a data: image) as { name, mime, data } with data base64 and name the file the doc's image block points at; save each beside the doc. Images past 6 MiB of base64 in all are not sent, each named in an image_not_sent notice. " +
    'This tool never fetches anything: no address in the text, and not base_url, is requested; base_url only makes relative link and image addresses in the result full. ids: true gives every block an id as import --ids. For a notebook, text may be its JSON as an object.',
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: ['string', 'object'], description: "The file's text, at most 16 MiB; for a notebook its JSON as text or as an object. Not with data" },
      data: { type: 'string', description: `The base64 of a binary file's bytes, at most 16 MiB once decoded, for a binary format: ${BINARY_NAMES}. Not with text` },
      format: { type: 'string', enum: [...Object.keys(FORMATS), ...Object.keys(BINARY)], description: `What the text is: ${NAMES}; or what the data is: ${BINARY_NAMES}` },
      name: { type: 'string', default: 'doc', description: "The file name without its extension: a CSV table's title, and the start of each image file name (report gives report-cell-4.png)" },
      ids: { type: 'boolean', default: false, description: 'true gives every block an id, nested ones too, as portable-doc import --ids' },
      base_url: { type: 'string', description: 'An absolute http or https address that relative links and images in the result are made full against; never fetched' },
    },
    required: ['format'],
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

// The base64 `data` as bytes: its size checked from its length before it is decoded, then every character.
function bytesOf(data) {
  if (typeof data !== 'string') throw bad('data must be a base64 string');
  const size = Math.floor(data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0);
  if (size > MAX_MESSAGE_BYTES) throw bad(`data is over ${MAX_MESSAGE_BYTES} bytes once decoded`, 'too_large');
  if (data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw bad('data is not base64: only A-Z, a-z, 0-9, + and /, padded with = to a length that is a multiple of 4');
  return Buffer.from(data, 'base64');
}

// A binary file as { doc, notices, files }, read as import reads the file `<name>.<ext>` to -o `<name>.json`.
function readBinary(row, bytes, name) {
  const loaded = MODULES[row.id];
  let got;
  try {
    got = loaded[`read${row.run.slice(3)}`](bytes, { stem: name });
  } catch (error) {
    throw bad(`the ${row.name} in data does not read: ${error.message}`);
  }
  if (got.error) throw bad(`the ${row.name} in data does not read: ${got.error}`);
  // An EPUB is its chapters; import -o <name>.json joins them into one doc.
  const one = got.chapters ? loaded.bookDocs(got, { stem: name })[0] : got;
  return { doc: one.doc, notices: one.notices, files: one.pictures ?? [] };
}

// Text as { doc, notices, files }, read as import reads the file `<name>.<ext>` with --from, so the name never chooses another format; its data: images move to files as import -o moves them.
function readText(args, name) {
  const t = args.text;
  if (typeof t !== 'string' && !(args.format === 'notebook' && isMap(t))) throw bad(args.format === 'notebook' ? 'text must be the notebook JSON as an object, or its text' : 'text must be a string');
  const text = typeof t === 'string' ? t : JSON.stringify(t);
  if (Buffer.byteLength(text) > MAX_MESSAGE_BYTES) throw bad(`text is over ${MAX_MESSAGE_BYTES} bytes`, 'too_large');
  const out = importText(`${name}.${FORMATS[args.format].ext}`, text, { ids: args.ids === true, images: name, row: TEXT_READS.find((row) => row.id === args.format) });
  if (out.failure) throw bad(out.failure.message);
  const { doc, notices } = out;
  return { doc, notices, files: [...(out.images ?? []), ...dataImages(doc, notices, { stem: name })] };
}

export function handler(args) {
  if (typeof args.format !== 'string' || !(Object.hasOwn(FORMATS, args.format) || Object.hasOwn(BINARY, args.format))) throw bad(`format must be one of ${NAMES}, ${BINARY_NAMES}; got ${JSON.stringify(argumentText(args.format).slice(0, 40))}`, 'unknown_format');
  const [hasText, hasData] = [Object.hasOwn(args, 'text'), Object.hasOwn(args, 'data')];
  if (hasText && hasData) throw bad('give text or data, not both: text for a text format, data for a binary one');
  const row = BINARY[args.format];
  if (row && !hasData) throw bad(`${args.format} is a binary format: send the file's bytes as base64 data${hasText ? ', not text' : ''}; text goes with ${NAMES}`);
  if (!row && !hasText) throw bad(`${args.format} is a text format: send the file's text as text${hasData ? ', not data' : ''}; data goes with ${BINARY_NAMES}`);
  if (Object.hasOwn(args, 'ids') && typeof args.ids !== 'boolean') throw bad('ids must be true or false');
  const name = nameOf(args);
  const base = baseOf(args);
  const { doc, notices, files } = row ? readBinary(row, bytesOf(args.data), name) : readText(args, name);
  if (row && args.ids === true) withIds(doc, notices);
  // base_url leaves the image files the import names as they are.
  if (base) {
    const own = new Set(files.flatMap((f) => [f.name, `./${f.name}`]));
    const kept = [];
    eachBlock(doc.blocks, (b) => {
      if (b.type === 'image' && own.has(b.src)) kept.push([b, b.src]);
    });
    fullAddresses(doc, base);
    for (const [b, src] of kept) b.src = src;
  }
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
