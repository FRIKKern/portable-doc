// SPDX-License-Identifier: Apache-2.0
// `import guide.pdoc.zip -o guide/`: unpack a bundle `portable-doc bundle` packed, a doc at doc.json and the
// files it uses at their paths, into a folder. Every entry must be named in manifest.json with its sha256,
// and an entry whose name has a .. part, a backslash or a leading / is refused before anything is written.
// The zip is read through zip.js's unzip, under its size limits.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { UsageError, isRenderable, jsonText, parseDoc, readWords, sameFile, writeWords } from './shared.js';
import { shown } from './words.js';
import { unzip } from './zip.js';

/** The hex sha256 of `bytes`, as manifest.json lists it. */
export const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

/** True for a relative name with / between its parts and none of them '', '.' or '..': one that stays inside the folder. */
export const safeName = (name) => typeof name === 'string' && name !== '' && !/[\\\0]|^[a-z]:/i.test(name) && name.split('/').every((part) => part !== '' && part !== '.' && part !== '..');

// The last bytes of `file`, where a zip keeps its central directory of names; null when it cannot be read.
function tail(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const bytes = Buffer.alloc(Math.min(size, 65536));
    fs.readSync(fd, bytes, 0, bytes.length, size - bytes.length);
    return bytes;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** True when `rel`, a path.relative result, leaves the folder it was taken from. */
export const leaves = (rel) => rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);

/** A .pdoc.zip, or a .zip naming manifest.json and doc.json (or one that cannot be read, which runBundle then names). */
export function isBundle(file) {
  if (typeof file !== 'string' || !/\.zip$/i.test(file)) return false;
  if (/\.pdoc\.zip$/i.test(file)) return true;
  const bytes = tail(file);
  return bytes === null || (bytes.includes('manifest.json') && bytes.includes('doc.json'));
}

// What is wrong with the entries of a bundle, in words, or null: each safe, once, listed in the manifest with its sha256.
function wrongWith(entries) {
  const files = new Map();
  for (const { name, data } of entries) {
    const bare = name.replace(/\/$/, '');
    if (!safeName(bare)) return { why: `refused: the entry ${shown(name)} would land outside the folder` };
    if (name.endsWith('/')) continue;
    if (files.has(name)) return { why: `refused: two entries are named ${shown(name)}` };
    files.set(name, data);
  }
  let manifest;
  try {
    manifest = JSON.parse(files.get('manifest.json')?.toString('utf8') ?? 'null');
  } catch {
    manifest = null;
  }
  if (!Array.isArray(manifest?.entries) || !files.has('doc.json')) return { why: 'not a portable-doc bundle: it has no manifest.json listing doc.json' };
  const listed = new Map(manifest.entries.map((e) => [e?.name, e?.sha256]));
  for (const [name, data] of files) {
    if (name === 'manifest.json') continue;
    if (!listed.has(name)) return { why: `${shown(name)}: not listed in manifest.json` };
    if (listed.get(name) !== sha256(data)) return { why: `${shown(name)}: its sha256 does not match manifest.json` };
  }
  const gone = [...listed.keys()].find((name) => !files.has(name));
  if (gone !== undefined) return { why: `${shown(String(gone))}: listed in manifest.json, not in the zip` };
  files.delete('manifest.json');
  const own = typeof manifest.doc === 'string' && safeName(manifest.doc) && !manifest.doc.includes('/') && /\.json$/i.test(manifest.doc) && !files.has(manifest.doc);
  return { files, doc: own ? manifest.doc : 'doc.json' };
}

/** `import guide.pdoc.zip -o folder`: the doc as its own name and its files written under the folder; 0, or 2 when the bundle is refused or a file cannot be written. */
export function runBundle(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a bundle needs -o naming the folder to unpack it into');
  const other = ['check', 'report', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a bundle`);
  if (sameFile(file, output)) throw new UsageError('-o cannot be the bundle');
  const fail = (said, message) => {
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), error: { kind: 'read', message } }));
    else io.stderr(`${said}: ${message}\n`);
    return 2;
  };
  let bytes;
  try {
    bytes = fs.readFileSync(file);
  } catch (error) {
    return fail(shown(file), readWords(error));
  }
  let entries;
  try {
    entries = unzip(bytes);
  } catch (error) {
    return fail(shown(file), `not a bundle: ${shown(error.message)}`);
  }
  const got = wrongWith(entries);
  if (got.why) return fail(shown(file), got.why);
  const doc = parseDoc('doc.json', got.files.get('doc.json').toString('utf8'));
  if (doc.failure || !isRenderable(doc.doc) || !validate(doc.doc).ok) return fail(shown(file), 'refused: its doc.json is not a valid doc');
  let at = output;
  try {
    fs.mkdirSync(output, { recursive: true });
    const inside = fs.realpathSync(output);
    for (const [name, data] of [...got.files].sort(([a], [b]) => (a < b ? -1 : 1))) {
      at = path.join(output, name === 'doc.json' ? got.doc : name);
      fs.mkdirSync(path.dirname(at), { recursive: true });
      // A folder already in -o that is a symlink out of it is not written through.
      if (leaves(path.relative(inside, fs.realpathSync(path.dirname(at))))) return fail(shown(at), 'refused: its folder leads outside -o');
      // Nor through a symlink already sitting where the file goes.
      if (fs.lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) return fail(shown(at), 'refused: a symlink is there');
      fs.writeFileSync(at, data);
    }
  } catch (error) {
    return fail(shown(at), `cannot write: ${writeWords(error)}`);
  }
  if (opts.json) io.stdout(jsonText({ ok: true, file: shown(file), output: shown(output), notices: [] }));
  return 0;
}
