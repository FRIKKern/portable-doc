// SPDX-License-Identifier: Apache-2.0
// The bundle MCP tool. tools.js lists this file as the tool bundle, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { safeName } from '../../cli/bundle-import.js';
import { bundleManifest, bundleZip, pickEntries } from '../../cli/commands/bundle.js';
import { variantsAmong } from '../../cli/image-variants.js';
import { isName } from '../graph.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const order = 465;
export const MAX_BUNDLE_FILES = 1000;
export const help = 'pack a doc and the local files sent with it into the .pdoc.zip portable-doc bundle writes, as base64';
export const flow = 'packages/cli/commands/bundle.js pickEntries + bundleZip, files from the call ─► { zip, bytes, manifest, missing, left_out }';
export const readme = `| \`bundle\` | \`doc\`, \`name\` (the doc's relative file name, such as \`guide/setup.json\`; \`doc.json\` when left out) and \`files\` (at most ${MAX_BUNDLE_FILES} \`{ path, data }\`: each local file the doc references, \`path\` as the \`assets\` tool gives its \`file\`, \`data\` its bytes in base64) | \`{ zip, bytes, manifest, missing, left_out }\`: \`zip\` the base64 of the \`.pdoc.zip\` \`portable-doc bundle\` writes for the doc saved as \`name\` (JSON, two-space indent) with those files beside it, the same bytes, entries and \`manifest.json\`, the same for the same call; \`manifest\` that manifest; \`missing\` each referenced local file \`files\` does not hold, left out of the zip; \`left_out\` every other reference left out, \`{ ref, why }\` (an absolute address, one that leaves the doc's folder, a linked doc); a sent file the doc does not reference is not packed; a \`path\` with \`..\`, a leading \`/\` or a backslash, a path sent twice, \`data\` that is not base64 or a call over ${MAX_MESSAGE_BYTES} bytes in all is \`InvalidParams\` |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Pack a PortableDoc and the local files it references into one .pdoc.zip, the bundle portable-doc bundle writes, for an agent handing a complete doc to a person or another system. ' +
    'name is the doc\'s relative file name; files are its local files, each { path, data }: path as the assets tool gives its file (relative to the folder name is in), data the bytes in base64. ' +
    'Gives { zip, bytes, manifest, missing, left_out }: zip the base64 of the zip, doc.json holding the doc (JSON, two-space indent) and each referenced file at its path relative to the doc, with manifest.json listing each entry\'s bytes and sha256; ' +
    'the bytes equal portable-doc bundle on the doc saved that way with the same files beside it, and the same call gives the same bytes. ' +
    'missing lists each referenced local file files does not hold; left_out each other reference left out, { ref, why }. A sent file the doc does not reference is not packed. ' +
    'A path with .., a leading / or a backslash, a path sent twice, data that is not base64, or a call over the bytes one MCP message carries is InvalidParams. Nothing is read from disk.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      name: { type: 'string', minLength: 1, default: 'doc.json', description: "The doc's relative file name, such as guide/setup.json; each file's path is relative to the folder this name is in. doc.json when left out" },
      files: {
        type: 'array',
        maxItems: MAX_BUNDLE_FILES,
        items: { type: 'object', properties: { path: { type: 'string', description: 'where the file is, as the assets tool gives it, such as guide/chart.png' }, data: { type: 'string', description: 'its bytes in base64' } }, required: ['path', 'data'], additionalProperties: false },
        description: 'The local files the doc references: { path, data }',
      },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const quoted = (s) => JSON.stringify(s.length > 80 ? `${s.slice(0, 80)}…` : s);

export function handler(args, size) {
  checkDoc(args.doc, size);
  const name = Object.hasOwn(args, 'name') ? args.name : 'doc.json';
  if (typeof name !== 'string' || !isName(name)) throw bad('name must be a relative .json file name such as guide/setup.json, with no .. and no backslash');
  const files = Object.hasOwn(args, 'files') ? args.files : [];
  if (!Array.isArray(files) || files.length > MAX_BUNDLE_FILES) throw bad(`files must be a list of at most ${MAX_BUNDLE_FILES} { path, data }`, files?.length > MAX_BUNDLE_FILES ? 'too_many' : 'bad_argument');
  const text = `${JSON.stringify(args.doc, null, 2)}\n`;
  let total = Buffer.byteLength(text);
  const sent = new Map();
  for (const [i, file] of files.entries()) {
    if (!isMap(file) || typeof file.path !== 'string' || typeof file.data !== 'string') throw bad(`files[${i}] must be { path, data }, both strings`);
    if (!safeName(file.path)) throw bad(`files[${i}].path ${quoted(file.path)} must be a relative path such as guide/chart.png, with no .., no leading / and no backslash`);
    if (sent.has(file.path)) throw bad(`files[${i}].path ${quoted(file.path)} is sent twice; send each file once`);
    if (!BASE64.test(file.data)) throw bad(`files[${i}].data must be the file's bytes in base64`);
    total += file.data.length;
    if (total > MAX_MESSAGE_BYTES) throw bad(`the doc and files are over ${MAX_MESSAGE_BYTES} bytes in all, more than one MCP message carries; send fewer or smaller files`, 'too_large');
    sent.set(file.path, file.data);
  }
  // Entry names are relative to the doc's folder; paths are relative to the folder name is in.
  const dir = path.posix.dirname(name);
  const at = (entry) => (dir === '.' ? entry : `${dir}/${entry}`);
  const missing = new Set();
  const get = (entry) => {
    if (!sent.has(at(entry))) return missing.add(at(entry)), { why: 'not in files' };
    return { data: Buffer.from(sent.get(at(entry)), 'base64') };
  };
  const variants = (entry) => {
    const folder = path.posix.dirname(at(entry));
    const beside = [...sent.keys()].filter((p) => path.posix.dirname(p) === folder).map((p) => path.posix.basename(p));
    const { density, widths } = variantsAmong(beside, path.posix.basename(entry));
    return [...density, ...widths].map((v) => v.name);
  };
  const { entries, notices } = pickEntries(path.posix.basename(name), text, args.doc, get, { variants });
  const own = path.posix.basename(name);
  const zip = bundleZip(entries, own);
  const left = notices.filter((n) => n.why !== 'not in files').map((n) => ({ ref: n.href, why: n.why.startsWith('a linked doc') ? 'a linked doc; bundle packs only this doc' : n.why }));
  return result({ zip: zip.toString('base64'), bytes: zip.length, manifest: bundleManifest(entries, own), missing: [...missing], left_out: left }, false, 'bundle');
}
