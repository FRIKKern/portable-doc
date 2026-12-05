// SPDX-License-Identifier: Apache-2.0
// The bundle MCP tool. tools.js lists this file as the tool bundle, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { safeName } from '../../cli/bundle-import.js';
import { bundleEntries, bundleManifest, bundleZip } from '../../cli/commands/bundle.js';
import { variantsAmong } from '../../cli/image-variants.js';
import { jsonText } from '../../cli/shared.js';
import { ENTRY_CAP_MB } from '../../cli/zip.js';
import { isName } from '../graph.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const MB = 1024 * 1024;

export const order = 465;
export const help = 'pack a doc and the local files it uses, sent as base64, into the .pdoc.zip bundle writes';
export const flow = 'cli bundle bundleEntries over the files sent (no file read), bundleZip ─► { zip, bytes, manifest, missing, notices }';
export const readme = `| \`bundle\` | \`doc\`, \`name\` (the doc's relative file name, \`doc.json\` when left out), \`files\` (\`[{ path, data }]\`, each file the doc references at its path as \`assets\` gives it and its bytes in base64), optional \`with_linked\` | \`{ zip, bytes, manifest, missing, notices }\`: \`zip\` the base64 of the \`.pdoc.zip\` \`portable-doc bundle\` writes for the doc saved as \`name\` beside those files, the same bytes for the same files, \`manifest\` its manifest.json, \`missing\` each referenced local file not in \`files\` (left out, not an error), \`notices\` each other address left out and why; a \`path\` with a \`..\` part, a backslash or a leading \`/\`, a path sent twice, data that is not base64, or files over ${MAX_MESSAGE_BYTES} bytes in all is \`InvalidParams\` |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Pack a PortableDoc and the local files it references into one .pdoc.zip, the bytes portable-doc bundle writes for the doc saved as name beside the same files: the doc at doc.json, each file at its path relative to the doc, and manifest.json listing each entry with its sha256; fixed times and sorted entries, so the same call gives the same bytes. ' +
    "files are the doc's local files as { path, data }: path as the assets tool gives it (relative to the folder name is relative to), data the file's bytes in base64. " +
    'Gives { zip, bytes, manifest, missing, notices }: zip the base64 of the bundle, bytes its size, manifest its manifest.json, missing each referenced local file not in files (left out of the zip, not an error), ' +
    "notices each other address left out and why (an absolute address, one that leaves the doc's folder, a linked doc without with_linked). " +
    "with_linked also packs each linked doc sent in files, and the files it references. Nothing is read from disk; import unpacks the zip into a folder. " +
    `A path with a .. part, a backslash or a leading /, a path sent twice, data that is not base64, or files over ${MAX_MESSAGE_BYTES} bytes in all is InvalidParams.`,
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      name: { type: 'string', minLength: 1, default: 'doc.json', description: "The doc's relative file name, such as guide/setup.json; each file's path is relative to the folder this name is in. doc.json when left out" },
      files: {
        type: 'array',
        items: { type: 'object', properties: { path: { type: 'string', description: 'its relative path, such as guide/tide.png' }, data: { type: 'string', description: 'its bytes in base64' } }, required: ['path', 'data'], additionalProperties: false },
        description: 'The local files the doc references: { path, data }',
      },
      with_linked: { type: 'boolean', default: false, description: 'also pack each doc the doc links to that is in files, and the files it references, as bundle --with-linked does' },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

// The files sent, as a Map of path to bytes; anything bundle could not take as a file inside a folder is InvalidParams.
function filesOf(files) {
  if (files === undefined) return new Map();
  if (!Array.isArray(files)) throw bad('files must be a list of { path, data }');
  const out = new Map();
  let total = 0;
  files.forEach((f, i) => {
    if (!isMap(f) || typeof f.path !== 'string' || typeof f.data !== 'string') throw bad(`files[${i}] must be { path, data }, both strings`);
    if (!safeName(f.path)) throw bad(`files[${i}].path ${JSON.stringify(f.path)} must be a relative path with no .. part, no backslash and no leading /`);
    if (out.has(f.path)) throw bad(`files[${i}].path ${JSON.stringify(f.path)} is sent twice; send each file once`);
    if (!BASE64.test(f.data)) throw bad(`files[${i}].data is not base64`);
    total += (f.data.length / 4) * 3;
    if (total > MAX_MESSAGE_BYTES) throw bad(`the files are over ${MAX_MESSAGE_BYTES} bytes in all, more than one MCP message carries; send fewer or smaller files`, 'too_large');
    out.set(f.path, Buffer.from(f.data, 'base64'));
  });
  return out;
}

export function handler(args, size) {
  checkDoc(args.doc, size);
  const name = Object.hasOwn(args, 'name') ? args.name : 'doc.json';
  if (typeof name !== 'string' || !isName(name)) throw bad('name must be a relative .json file name such as guide/setup.json, with no .. and no backslash');
  if (Object.hasOwn(args, 'with_linked') && typeof args.with_linked !== 'boolean') throw bad('with_linked must be true or false');
  const files = filesOf(args.files);
  const dir = path.posix.dirname(name);
  // A name bundle reads is relative to the doc's folder; the files sent are relative to the folder name is in.
  const sent = (entry) => path.posix.join(dir, entry);
  const missing = [];
  const source = {
    read(entry) {
      const data = files.get(sent(entry));
      if (data === undefined) {
        if (!missing.includes(sent(entry))) missing.push(sent(entry));
        return { why: 'no such file' };
      }
      return data.length > ENTRY_CAP_MB * MB ? { why: `over the ${ENTRY_CAP_MB} MB import reads` } : { data };
    },
    variants(entry) {
      const folder = path.posix.dirname(sent(entry));
      return variantsAmong(path.posix.basename(entry), [...files.keys()].filter((p) => path.posix.dirname(p) === folder).map((p) => path.posix.basename(p)));
    },
  };
  const { entries, notices } = bundleEntries(name, jsonText(args.doc), args.doc, { withLinked: args.with_linked === true, source });
  const zip = bundleZip(entries, path.posix.basename(name));
  return result({ zip: zip.toString('base64'), bytes: zip.length, manifest: bundleManifest(entries, path.posix.basename(name)), missing, notices: notices.filter((n) => n.why !== 'no such file') }, false, 'bundle');
}
