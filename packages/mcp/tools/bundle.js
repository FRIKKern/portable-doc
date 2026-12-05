// SPDX-License-Identifier: Apache-2.0
// The bundle MCP tool. tools.js lists this file as the tool bundle, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import path from 'node:path';
import { safeName } from '../../cli/bundle-import.js';
import { bundleManifest, bundleZip, packEntries } from '../../cli/commands/bundle.js';
import { variantOf } from '../../cli/image-variants.js';
import { isName } from '../graph.js';
import { MAX_MESSAGE_BYTES } from '../stdio.js';
import { DOC, LOCAL, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const MAX_FILES = 1000;
const NOT_SENT = 'not in files';

export const order = 465;
export const help = 'pack a doc and the local files sent with it into one .pdoc.zip, as base64, as portable-doc bundle packs them';
export const flow = 'bundle.js (packEntries, bundleZip) on the files sent ─► { zip, manifest, missing, notices }';
export const readme =
  '| `bundle` | `doc`, `name` (the doc\'s relative file name, such as `guide/setup.json`; `doc.json` when left out) and `files` (`[{ path, data }]`: each local file the doc references, `path` as `assets` gives its `file`, `data` its bytes as base64; at most 1000 files and 16 MiB in all) | ' +
  '`{ zip, manifest, missing, notices }`: `zip` the base64 of the `.pdoc.zip` `portable-doc bundle` writes for the doc saved as `name` (pretty JSON, two-space indent) with those files beside it, byte for byte, the same input giving the same bytes; `manifest` its manifest.json; `missing` each referenced local file not in `files`, as `assets` gives its `file`; `notices` `[{ href, why }]` for each other address bundle leaves out (absolute, leaving the folder, a linked doc); a `path` with `..`, absolute or with a backslash, bad base64, a path sent twice or more than 16 MiB in all is `InvalidParams` |';

export const schema = {
  annotations: LOCAL,
  description:
    'Pack a PortableDoc and the local files it references into one .pdoc.zip, byte for byte the zip portable-doc bundle writes for the doc saved as name with those files beside it, ' +
    'so an agent can hand a complete doc to a person or another system. Send each file the assets tool lists inside the folder as { path, data }: path as assets gives its file, data its bytes as base64. ' +
    'Gives { zip, manifest, missing, notices }: zip the base64 bytes, the same input giving the same bytes; manifest the zip\'s manifest.json (each entry\'s name, bytes and sha256); ' +
    'missing each referenced local file not sent, as assets gives its file; notices [{ href, why }] for each other address bundle leaves out (absolute, leaving the doc\'s folder, a linked doc). ' +
    'A path with .., an absolute path, bad base64, a path sent twice or more than 16 MiB of files in all is InvalidParams. Nothing is read from disk.',
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      name: { type: 'string', minLength: 1, default: 'doc.json', description: "The doc's relative file name, such as guide/setup.json; each path is relative to the folder this name is relative to. doc.json when left out" },
      files: {
        type: 'array',
        maxItems: MAX_FILES,
        description: 'The local files the doc references, as { path, data }: path as the assets tool gives its file, data the bytes as base64',
        items: {
          type: 'object',
          properties: { path: { type: 'string', description: 'The file relative to the folder name is relative to, such as guide/img/chart.png' }, data: { type: 'string', description: "The file's bytes as base64" } },
          required: ['path', 'data'],
          additionalProperties: false,
        },
      },
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** The files sent as a Map of path to bytes; their size counted from the base64 lengths before any is decoded. */
function filesOf(files) {
  if (!Array.isArray(files)) throw bad('files must be a list of { path, data }');
  if (files.length > MAX_FILES) throw bad(`files holds ${files.length} entries; at most ${MAX_FILES}`, 'too_many');
  let total = 0;
  files.forEach((file, i) => {
    if (!isMap(file) || typeof file.path !== 'string' || typeof file.data !== 'string') throw bad(`files[${i}] must be { path, data }, both strings`);
    if (!safeName(file.path)) throw bad(`files[${i}].path ${JSON.stringify(file.path)} must be a relative path such as img/chart.png, with no .., no backslash and not absolute`);
    if (file.data.length % 4 !== 0 || !BASE64.test(file.data)) throw bad(`files[${i}].data is not base64: only A-Z, a-z, 0-9, + and /, padded with = to a length that is a multiple of 4`);
    total += (file.data.length / 4) * 3 - (file.data.endsWith('==') ? 2 : file.data.endsWith('=') ? 1 : 0);
  });
  if (total > MAX_MESSAGE_BYTES) throw bad(`files hold ${total} bytes once decoded, over the ${MAX_MESSAGE_BYTES} one MCP message carries`, 'too_large');
  const out = new Map();
  files.forEach((file, i) => {
    if (out.has(file.path)) throw bad(`files[${i}].path ${JSON.stringify(file.path)} is sent twice`);
    out.set(file.path, Buffer.from(file.data, 'base64'));
  });
  return out;
}

export function handler(args, size) {
  checkDoc(args.doc, size);
  const name = Object.hasOwn(args, 'name') ? args.name : 'doc.json';
  if (!isName(name)) throw bad('name must be a relative .json file name such as guide/setup.json, with no .. and no backslash');
  const sent = filesOf(Object.hasOwn(args, 'files') ? args.files : []);
  // The doc's folder, as the paths sent name it; bundle names each entry relative to it.
  const dir = path.posix.dirname(name);
  const full = (entry) => (dir === '.' ? entry : `${dir}/${entry}`);
  const missing = new Set();
  const read = (entry) => {
    if (sent.has(full(entry))) return { data: sent.get(full(entry)) };
    missing.add(full(entry));
    return { why: NOT_SENT };
  };
  // Each image's @2x and -800w variants among the files sent, by the image's path, as bundle finds them beside it.
  const byImage = new Map();
  for (const p of [...sent.keys()].sort()) {
    const image = variantOf(path.posix.basename(p));
    if (image === null) continue;
    const key = path.posix.join(path.posix.dirname(p), image);
    byImage.set(key, [...(byImage.get(key) ?? []), path.posix.basename(p)]);
  }
  const variants = (entry) => byImage.get(full(entry)) ?? [];
  const text = `${JSON.stringify(args.doc, null, 2)}\n`;
  const own = path.posix.basename(name);
  const { entries, notices } = packEntries(own, text, args.doc, { read, variants });
  const reply = { zip: bundleZip(entries, own).toString('base64'), manifest: bundleManifest(entries, own), missing: [...missing], notices: notices.filter((n) => n.why !== NOT_SENT) };
  return result(reply, false, 'bundle');
}
