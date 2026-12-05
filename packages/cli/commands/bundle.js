// SPDX-License-Identifier: Apache-2.0
// `portable-doc bundle`: one doc and every local file it uses (images, file links, embedded files) packed into
// one .pdoc.zip, the doc at doc.json, each file at its path relative to the doc, and manifest.json listing each
// entry's sha256; import unpacks it (bundle-import.js). Only files inside the doc's folder are read: an address
// that leaves it, or is absolute, is left out with a notice. The zip is zip.js's: fixed times, entries sorted.

import fs from 'node:fs';
import path from 'node:path';
import { leaves, safeName, sha256 } from '../bundle-import.js';
import { variantFiles } from '../image-variants.js';
import { IMAGE_ENDINGS } from '../images-unused.js';
import { addresses, target } from '../link-list.js';
import { UsageError, isRenderable, parseArgs, parseDoc, read, readWords, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { ENTRY_CAP_MB, TOTAL_CAP_MB, zip } from '../zip.js';

export const order = 6.95;
export const synopsis = '<file> [-o out.pdoc.zip] [--with-linked]';
export const summary = 'pack a doc and every local file it uses into one .pdoc.zip that import unpacks';
export const usage = `Usage: portable-doc bundle <file> [-o out.pdoc.zip] [--with-linked]

Packs the doc at doc.json and each local file it references (an image, a file link, an embed's file) at its
path relative to the doc, with manifest.json listing every entry and its sha256. An address that leaves the
doc's folder, is absolute or names a missing file is left out with a notice, never read. The same doc and
files give the same bytes: fixed times, entries sorted. import <name>.pdoc.zip -o <folder> unpacks it.
  -o, --output <file>   the zip to write; by default <doc name>.pdoc.zip beside the doc
  --with-linked         also pack each doc it links to inside its folder, and theirs, with their files
Exit: 0 written, the notices on stderr, 2 usage error, unreadable file, bad JSON, not a doc, or a zip that
cannot be written.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--with-linked': 'withLinked' };

const MB = 1024 * 1024;

// The bytes of `name` under `root` (realRoot its real path), or the words why it is left out: a file inside the folder, under the caps.
function fileAt(root, realRoot, name) {
  let real;
  try {
    real = fs.realpathSync(path.join(root, name));
  } catch {
    return { why: 'no such file' };
  }
  if (leaves(path.relative(realRoot, real))) return { why: "it leads outside the doc's folder" };
  try {
    const stat = fs.statSync(real);
    if (!stat.isFile()) return { why: 'not a file' };
    if (stat.size > ENTRY_CAP_MB * MB) return { why: `over the ${ENTRY_CAP_MB} MB import reads` };
    return { data: fs.readFileSync(real) };
  } catch (error) {
    return { why: readWords(error) };
  }
}

/**
 * The entries of the bundle of the doc `file` (its `text` read, `doc` parsed): { entries: Map of name to bytes,
 * notices: [{ href, why }] }. `withLinked` follows links to docs inside the folder.
 */
export function bundleEntries(file, text, doc, { withLinked = false } = {}) {
  const root = path.dirname(path.resolve(file));
  const realRoot = fs.realpathSync(root);
  const variants = (name) => {
    const { density, widths } = variantFiles(path.join(root, name));
    return [...density, ...widths].map((v) => v.name);
  };
  return pickEntries(path.basename(file), text, doc, (name) => fileAt(root, realRoot, name), { withLinked, variants });
}

/**
 * The entries of the bundle of the doc named `own` (its `text`, `doc` parsed), each local file it references
 * asked of `get(name)` (name relative to the doc's folder), which gives { data } or { why } it is left out;
 * `variants(name)` the names of an image's variant files beside it. The MCP bundle tool gives files it was sent.
 */
export function pickEntries(own, text, doc, get, { withLinked = false, variants = () => [] } = {}) {
  const entries = new Map([['doc.json', Buffer.from(text, 'utf8')]]);
  const notices = [];
  const docs = [[own, doc]];
  let total = entries.get('doc.json').length;
  for (let i = 0; i < docs.length; i++) {
    const [at, blocks] = [docs[i][0], Array.isArray(docs[i][1]) ? docs[i][1] : docs[i][1].blocks];
    // An image's @2x and -800w variants beside it (image-variants.js) are its references too, packed after it.
    const hrefs = addresses(blocks).map((a) => a.href);
    for (const href of hrefs) {
      const out = (why) => notices.push({ href: at === own ? href : `${at}: ${href}`, why });
      if (/^(?:file:|[a-z]:[/\\]|[/\\](?![/\\]))/i.test(href)) {
        out('an absolute address');
        continue;
      }
      if (href === '' || href.startsWith('#') || href.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
      const named = target(href);
      if (named === '') continue;
      const name = path.posix.normalize(path.posix.join(path.posix.dirname(at), named));
      if (/[\\\0]/.test(named) || !safeName(name)) {
        out("it leaves the doc's folder");
        continue;
      }
      if (name === own || entries.has(name)) continue;
      if (name === 'doc.json' || name === 'manifest.json') {
        out("its name is the bundle's own");
        continue;
      }
      const got = get(name);
      if (got.why) {
        out(got.why);
        continue;
      }
      const linked = /\.json$/i.test(name) ? parseDoc(name, got.data.toString('utf8')) : {};
      const isDoc = !linked.failure && isRenderable(linked.doc);
      if (isDoc && !withLinked) {
        out('a linked doc; --with-linked packs it');
        continue;
      }
      if (total + got.data.length > TOTAL_CAP_MB * MB) {
        out(`past the ${TOTAL_CAP_MB} MB import reads in all`);
        continue;
      }
      if (isDoc) docs.push([name, linked.doc]);
      total += got.data.length;
      entries.set(name, got.data);
      if (IMAGE_ENDINGS.includes(path.posix.extname(name).toLowerCase())) {
        for (const v of variants(name)) hrefs.push(path.posix.relative(path.posix.dirname(at), path.posix.join(path.posix.dirname(name), v)).split('/').map(encodeURIComponent).join('/'));
      }
    }
  }
  return { entries, notices };
}

/** The manifest.json of `entries` (a Map of name to bytes), `doc` the doc's own name: each entry's name, bytes and sha256, by name. */
export function bundleManifest(entries, doc) {
  const names = [...entries.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return { bundle: 1, doc, entries: names.map((name) => ({ name, bytes: entries.get(name).length, sha256: sha256(entries.get(name)) })) };
}

/** The zip of `entries` (a Map of name to bytes) with its manifest.json, `doc` the doc's own name: the same entries give the same bytes. */
export function bundleZip(entries, doc) {
  const names = [...entries.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const manifest = bundleManifest(entries, doc);
  const all = [...names.map((name) => ({ name, data: entries.get(name) })), { name: 'manifest.json', data: `${JSON.stringify(manifest, null, 2)}\n` }];
  return zip(all.sort((a, b) => (a.name < b.name ? -1 : 1)));
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('give one doc to bundle');
  const [file] = files;
  if (file === '-') throw new UsageError("bundle reads the files beside a doc, so give the doc's file, not stdin");
  if (opts.output === '-' || opts.output === '') throw new UsageError('bundle writes a zip, so -o names a file, not stdout');
  const output = opts.output ?? path.join(path.dirname(file), `${path.basename(file, path.extname(file))}.pdoc.zip`);
  if (sameFile(file, output)) throw new UsageError('-o would overwrite the doc');
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  const { entries, notices } = bundleEntries(file, raw.text, input.doc, opts);
  try {
    fs.writeFileSync(output, bundleZip(entries, path.basename(file)));
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stderr(notices.map((n) => `${input.name}: left out ${shown(n.href)}: ${n.why}\n`).join(''));
  const more = entries.size - 1;
  io.stdout(`${shown(output)}: ${input.name} and ${more === 0 ? 'no other file' : more === 1 ? '1 file' : `${more} files`}\n`);
  return 0;
}

export const readme = `## Bundle

\`\`\`console
$ npx portable-doc bundle guide.json -o guide.pdoc.zip
guide.pdoc.zip: guide.json and no other file
\`\`\`

Sending a doc means sending its images and attachments too. \`bundle\` packs
the doc at \`doc.json\` and every local file it references (an image, a file
link, an embed's file) at its path relative to the doc, into one \`.pdoc.zip\`
with a \`manifest.json\` listing each entry's sha256. \`--with-linked\` also
packs the docs it links to inside its folder, and the docs those link to, with
their files. An address that leaves the doc's folder, is absolute or names a
missing file is left out with a notice, never read. The zip is the same bytes
for the same files: fixed times, entries sorted. \`import guide.pdoc.zip -o
guide\` unpacks it, checking every entry against its sha256 and refusing any
named outside the folder.`;
