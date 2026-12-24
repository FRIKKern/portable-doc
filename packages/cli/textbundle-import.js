// SPDX-License-Identifier: Apache-2.0
// `import note.textbundle` (or note.textpack, the same zipped): a note exported by Bear, Ulysses or iA Writer.
// Its text.md imports as a Markdown note does; each assets/ file the note references is copied to <doc>-assets/
// beside the doc and its address pointed there. Nothing outside the bundle is read: an address that leaves
// assets/ stays as written, and a folder bundle's symlinks are never followed. Every pass, the listing, the
// text and the addresses, draws from the one work meter (meterFor) that readMarkdown then reads under.

import fs from 'node:fs';
import path from 'node:path';
import { meterFor } from '@portable-doc/text';
import { convert, noticeLine } from './commands/import.js';
import { dotRelative } from './import-url.js';
import { addresses } from './link-list.js';
import { UsageError, jsonText, readWords, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';
import { ENTRY_CAP_MB, unzip } from './zip.js';
import { entryWriter, writeFileGiven } from './inside-folder.js';

export const isTextBundle = (file) => typeof file === 'string' && /\.(?:textbundle|textpack)[/\\]?$/i.test(file);

const TEXT = /^text\.(?:md|markdown|txt)$/i;
// What one file of the bundle, or one address of the note, costs the meter: about a short line of text.
const ENTRY_WORK = 64;

// A folder bundle: its files (not symlinks) as bundle names, assets/ walked, under the meter.
function folderBundle(root, meter) {
  const names = [];
  const stack = [['', root]];
  while (stack.length) {
    const [rel, dir] = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!meter.spend(ENTRY_WORK)) return names;
      const name = `${rel}${entry.name}`;
      if (entry.isFile()) names.push(name);
      else if (entry.isDirectory() && (rel || entry.name === 'assets')) stack.push([`${name}/`, path.join(dir, entry.name)]);
    }
  }
  return names;
}

// One file of a folder bundle, its last part never a symlink, at most ENTRY_CAP_MB; undefined when it cannot be.
function readFile(root, name) {
  const file = path.join(root, name);
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    const stat = fs.fstatSync(fd);
    return stat.isFile() && stat.size <= ENTRY_CAP_MB * 1024 * 1024 ? fs.readFileSync(fd) : undefined;
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// A TextPack: unzip under its caps; Bear zips the bundle's folder, so one leading Name.textbundle/ is dropped.
function packBundle(file, meter) {
  const files = new Map();
  for (const entry of unzip(fs.readFileSync(file))) {
    if (!meter.spend(ENTRY_WORK)) break;
    if (!entry.name.endsWith('/')) files.set(entry.name.replace(/^[^/]+\.textbundle\//i, ''), entry.data);
  }
  return files;
}

// The bundle name an address points at, assets/<file>, or null for any other: a scheme, an absolute or ../ path.
function assetName(href) {
  if (/^(?:[a-z][a-z0-9+.-]*:|[/\\#?])/i.test(href)) return null;
  let name;
  try {
    name = decodeURIComponent(href.replace(/[?#][\s\S]*$/, ''));
  } catch {
    return null;
  }
  if (/[\\\0]/.test(name)) return null;
  name = path.posix.normalize(name);
  return name.startsWith('assets/') ? name : null;
}

/** info.json's `bytes` as an object; {} when it is not one. */
export function readInfo(bytes) {
  try {
    const info = JSON.parse(bytes.toString('utf8'));
    return info && typeof info === 'object' && !Array.isArray(info) ? info : {};
  } catch {
    return {};
  }
}

/**
 * A TextBundle folder or TextPack `file` as { doc, notices, assets: [{ name, data }] } or { error }: text.md read
 * as a Markdown note (convert), info.json's creatorIdentifier as meta.generator, and each assets/ file the note
 * references named `<stem>-assets/<file>`, its address ./<stem>-assets/<file>. `limits`: the import's work limits
 * (or its meter). `files`: the bundle already read, a Map of bundle name to bytes (a Bear backup's), read instead of `file`.
 */
export function readTextBundle(file, { ids = false, stem = path.basename(file, path.extname(file)), limits, files: given, onRead } = {}) {
  const meter = meterFor(limits);
  let files;
  let read;
  try {
    if (given) {
      files = given;
      read = (name) => files.get(name) ?? undefined;
    } else if (fs.statSync(file).isDirectory()) {
      const names = folderBundle(file, meter);
      files = new Map(names.map((name) => [name, null]));
      read = (name) => (files.has(name) ? readFile(file, name) : undefined);
    } else {
      files = packBundle(file, meter);
      read = (name) => files.get(name) ?? undefined;
    }
  } catch (error) {
    return { error: readWords(error) };
  }
  const textName = ['text.md', 'text.markdown', 'text.txt'].find((n) => files.has(n)) ?? [...files.keys()].find((n) => TEXT.test(n));
  const text = textName && read(textName);
  if (!text) return { error: 'no text.md: a TextBundle holds its note as text.md or text.markdown' };
  // An asset the note does not name has a notice of its own.
  for (const n of files.keys()) if (n === textName || n === 'info.json' || n.startsWith('assets/')) onRead?.(n);
  const info = files.has('info.json') ? readInfo(read('info.json') ?? Buffer.alloc(0)) : {};
  const markdown = text.toString('utf8');
  // Bare assets/a.png addresses led by ./ so the Markdown reader keeps them; past the budget the text is cut anyway.
  const imported = convert(meter.spend(markdown.length) ? dotRelative(markdown) : markdown, ids, false, false, meter);
  const { notices } = imported;
  const { title, meta, ...rest } = imported.doc;
  const generator = typeof info.creatorIdentifier === 'string' && info.creatorIdentifier.trim() ? { generator: info.creatorIdentifier.trim() } : {};
  const doc = { ...(title === undefined ? {} : { title }), ...(meta || generator.generator ? { meta: { ...meta, ...generator } } : {}), ...rest };
  if (typeof info.type === 'string' && !/markdown/i.test(info.type)) notices.push({ code: 'textbundle_type_read_as_markdown', path: '', type: info.type, fix: 'its text is read as Markdown' });
  const copied = new Map();
  for (const a of addresses(doc.blocks)) {
    if (!meter.spend(ENTRY_WORK)) break;
    const name = assetName(a.href);
    if (name === null || !files.has(name)) continue;
    if (!copied.has(name)) {
      const data = read(name);
      if (data === undefined) continue;
      copied.set(name, { name: `${stem}-assets/${name.slice('assets/'.length)}`, data });
    }
    const to = `./${copied.get(name).name.split('/').map(encodeURIComponent).join('/')}`;
    for (const set of a.sets) set(to);
  }
  const left = [...files.keys()].filter((n) => n.startsWith('assets/') && !copied.has(n));
  if (left.length) notices.push({ code: 'textbundle_assets_left_out', path: '', count: left.length, files: left.slice(0, 10), fix: 'the note does not reference them; link them from text.md to import them' });
  return { doc, notices, assets: [...copied.values()] };
}

/** `import note.textbundle -o note.json` (or a .textpack): write the doc and its assets beside it; 0, or 2 when the bundle cannot be read or a file written. */
export function runTextBundle(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a TextBundle needs -o naming the doc to write; its assets go beside it');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a TextBundle`);
  const inside = path.relative(path.resolve(file), path.resolve(output));
  if (sameFile(file, output) || (!inside.startsWith('..') && !path.isAbsolute(inside))) throw new UsageError('-o cannot be the bundle or inside it');
  const fail = (said, error, extra = {}) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), ...extra, error }));
    else io.stderr(`${said}: ${error.message}\n`);
    return 2;
  };
  const got = readTextBundle(file, { ids: opts.ids, stem: path.basename(output, path.extname(output)), onRead: io.onRead });
  if (got.error) return fail(shown(file), { kind: 'read', message: got.error });
  let at = output;
  // The doc at -o, as given; its assets beside it through entryWriter (inside-folder.js), never through a symlink out.
  const write = entryWriter(path.dirname(path.resolve(output)));
  try {
    writeFileGiven(output, jsonText(got.doc));
    for (const asset of got.assets) {
      at = path.join(path.dirname(output), String(asset.name));
      write(asset.name, asset.data);
    }
  } catch (error) {
    return fail(shown(at), { kind: 'write', message: `cannot write: ${writeWords(error)}` }, { output: shown(output) });
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), output: shown(output), notices: got.notices }));
  else if (got.notices.length) io.stderr(got.notices.map((n) => noticeLine(shown(file), n)).join(''));
  return 0;
}
