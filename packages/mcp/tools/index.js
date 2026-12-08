// SPDX-License-Identifier: Apache-2.0
// The index MCP tool. tools.js lists this file as the tool index, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import crypto from 'node:crypto';
import { canonical } from '../../cli/canonical.js';
import { EXT, feedRoot } from '../../cli/commands/feed.js';
import { laidWith } from '../../cli/format-indent.js';
import { MAX_DOCS, indexBuilder, tooBig } from '../../cli/index-file.js';
import { DOC, LOCAL, argumentText, bad, checkDoc, isMap, result } from '../tool-kit.js';

export const order = 225;
export const help = 'write the search index portable-doc index writes for the docs sent, the JSON a static site loads';
export const flow = 'packages/cli/index-file.js indexBuilder ─► { index }';
export const readme = `| \`index\` | \`docs\` (1 to ${MAX_DOCS.toLocaleString('en')} \`{ name, doc }\`, \`name\` the relative \`.json\`, \`.md\` or \`.markdown\` path the doc would have in the folder), optional \`base_url\` (http or https) and \`ext\` (default \`.html\`, another \`.ext\`, or \`/\`) | \`{ index }\`: the search index \`portable-doc index -o\` writes for a folder holding those docs under those names, in the folder walk's order, \`file\` each name and \`url\` with \`base_url\`; each stamp is \`[name, size, null, sha256]\`, size and sha256 of the doc's canonical JSON (\`format --canonical\`), no file time; \`base_url\` is only written into addresses, never fetched; a duplicate \`name\`, one with \`..\`, an absolute one or one the folder walk would not read is \`InvalidParams\`; an index over 20 MB is a tool error naming its size |`;

export const schema = {
  annotations: LOCAL,
  description:
    'Write the search index portable-doc index -o writes for a folder holding the docs sent under their names: one JSON value a static site loads, so the browser reader @portable-doc/cli/search-reader ranks its sections as search does. ' +
    `docs is 1 to ${MAX_DOCS.toLocaleString('en')} { name, doc }, name the relative path the doc has in that folder, ending .json, .md or .markdown (guides/install.json); the index takes them in the folder walk's order and names each by its name. ` +
    'base_url gives each doc a url: base_url plus its name with .json, .md or .markdown replaced by ext (.html by default, another .ext, or / for folder-style addresses). base_url is only written into addresses, never fetched: this tool reads no file and asks no network. ' +
    "Gives { index }: format, version, docs ([{ file, url? }]), sections, words and stamps, each stamp [name, size, null, sha256] with the size and sha256 of the doc's canonical JSON (as format --canonical writes it) and no file time. " +
    'A duplicate name, one with .., an absolute one or one the folder walk would not read, a base_url that is not http or https and an ext that is not an extension or / are InvalidParams naming it; an index over 20 MB is a tool error naming its size.',
  inputSchema: {
    type: 'object',
    properties: {
      docs: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOCS,
        description: 'The docs: each its relative .json, .md or .markdown path in the folder and its doc',
        items: { type: 'object', properties: { name: { type: 'string', description: 'The relative path, such as guides/install.json' }, doc: DOC }, required: ['name', 'doc'], additionalProperties: false },
      },
      base_url: { type: 'string', description: 'The http or https address the pages live under; written into each url, never fetched' },
      ext: { type: 'string', default: '.html', description: 'What replaces .json, .md or .markdown in each url: .html, another .ext, or /' },
    },
    required: ['docs'],
    additionalProperties: false,
  },
};

const quoted = (v) => JSON.stringify(argumentText(v).slice(0, 200));

/** Why `name` is not a path the folder walk of portable-doc index would give, or null. */
function nameProblem(name) {
  if (typeof name !== 'string' || !/\.(json|md|markdown)$/.test(name)) return 'is not a .json, .md or .markdown path';
  if (name.startsWith('/') || /^[a-z]:/i.test(name)) return 'is an absolute path; give the path under the folder, such as guides/install.json';
  const parts = name.split('/');
  if (parts.includes('..')) return 'climbs out of the folder with ..; give the path under the folder, such as guides/install.json';
  if (name.includes('\\') || name.includes('\0') || parts.some((p) => p === '' || p === '.')) return 'is not a relative path such as guides/install.json';
  if (parts.slice(0, -1).some((p) => p.startsWith('.') || p === 'node_modules')) return 'is under a folder portable-doc index does not read';
  if (parts.at(-1) === 'portable-doc.json') return 'is the config file portable-doc index does not read as a doc';
  return null;
}

/** The doc's stamp as the index holds it: its name, the size and sha256 of its canonical JSON, and no file time. */
function stampOf(name, doc) {
  // canonical() reorders in place, so it works on a copy.
  const text = laidWith(canonical(JSON.parse(JSON.stringify(doc))), '  ');
  return [name, Buffer.byteLength(text), null, crypto.createHash('sha256').update(text).digest('hex')];
}

export function handler(args, size) {
  if (!Array.isArray(args.docs) || args.docs.length < 1 || args.docs.length > MAX_DOCS) throw bad(`docs must hold 1 to ${MAX_DOCS} { name, doc } entries`);
  const root = args.base_url === undefined ? null : typeof args.base_url === 'string' ? feedRoot(args.base_url) : null;
  if (args.base_url !== undefined && root === null) throw bad(`base_url must be an http or https address, not ${quoted(args.base_url)}`);
  const ext = args.ext ?? '.html';
  if (typeof ext !== 'string' || !EXT.test(ext)) throw bad(`ext is an extension such as .html, or /, not ${quoted(ext)}`);

  const seen = new Set();
  args.docs.forEach((item, i) => {
    if (!isMap(item)) throw bad(`docs[${i}] must be { name, doc }`);
    const why = nameProblem(item.name);
    if (why) throw bad(`docs[${i}].name ${quoted(item.name)} ${why}`);
    if (seen.has(item.name)) throw bad(`docs[${i}].name ${quoted(item.name)} is a duplicate; each doc has its own name`);
    seen.add(item.name);
    checkDoc(item.doc, size, `docs[${i}].doc`);
  });

  // In the order the folder walk sorts the files it finds.
  const builder = indexBuilder({ root, ext });
  for (const { name, doc } of args.docs.slice().sort((a, b) => (a.name < b.name ? -1 : 1))) builder.add(name, name, doc, stampOf(name, doc));
  const { value, bytes } = builder.done();
  const big = tooBig(bytes);
  if (big) return result({ error: `${big} (${bytes} bytes); send fewer docs` }, true, 'index');
  return result({ index: value }, false, 'index');
}
