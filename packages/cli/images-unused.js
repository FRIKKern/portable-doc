// SPDX-License-Identifier: Apache-2.0
// `images --unused`: the image and attachment files under a folder that no doc under it references, largest first.
// Each doc's references are read by the walk images and the MCP assets tool share (doc-assets.js references()),
// each local address resolved from the doc's folder (a /path from --root); a bundle's manifest.json names its
// entries. --delete removes the listed files (deleteUnused). Work limit: MAX_DOCS docs, MAX_FILES files.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG_FILE, excluder, outside, readConfig } from './config.js';
import { references } from './doc-assets.js';
import { UsageError, isRenderable, parseDoc, readUtf8, readWords } from './shared.js';
import { shown } from './words.js';
import { isRelative, resolved } from './commands/links.js';
import { MAX_DOC_BYTES } from './commands/rename.js';

export const IMAGE_ENDINGS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif'];
export const ATTACHMENT_ENDINGS = ['.pdf', '.zip', '.mp4'];
export const MAX_DOCS = 10_000;
export const MAX_FILES = 50_000;

/** The endings --unused walks for: images, attachments and portable-doc.json's images.extensions, each lower case with its dot. */
const endingsOf = (config) => new Set([...IMAGE_ENDINGS, ...ATTACHMENT_ENDINGS, ...(config?.images?.extensions ?? []).map((e) => `.${e.replace(/^\./, '').toLowerCase()}`)]);

/**
 * The docs and files under `folder`: { docs, excludedDocs, files }. Dot folders, node_modules and portable-doc.json's
 * excludes are left out (an excluded doc is still read, for the note), and so are its images.keep globs. A symbolic
 * link is never followed: neither a file nor a folder to the walk.
 */
export function walkFolder(folder, config = readConfig(folder)) {
  const excluded = excluder(config);
  const kept = excluder(config && { dir: config.dir, exclude: config.images?.keep ?? [] });
  const endings = endingsOf(config);
  const [docs, excludedDocs, files] = [[], [], []];
  let walked = 0;
  const walk = (dir) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      throw new UsageError(`cannot read the folder ${shown(dir)}: ${readWords(error)}`);
    }
    for (const e of entries) {
      const at = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && e.name !== 'node_modules') walk(at);
        continue;
      }
      if (!e.isFile()) continue;
      if (++walked > MAX_FILES) throw new UsageError(`${shown(folder)} holds over ${MAX_FILES} files: give a smaller folder`);
      if (e.name.endsWith('.json') && e.name !== CONFIG_FILE) (excluded(at) ? excludedDocs : docs).push(at);
      else if (endings.has(path.extname(e.name).toLowerCase()) && !excluded(at) && !kept(at)) files.push(at);
    }
  };
  walk(folder);
  if (docs.length + excludedDocs.length > MAX_DOCS) throw new UsageError(`${shown(folder)} holds over ${MAX_DOCS} docs: give a smaller folder`);
  return { docs: docs.sort(), excludedDocs: excludedDocs.sort(), files: files.sort() };
}

const isManifest = (v) => v?.bundle === 1 && Array.isArray(v.entries);

/** The files `file` references, resolved: a doc's local addresses, a bundle manifest's entries; or { failure } when it is neither. */
function referencedBy(file, root) {
  let text;
  try {
    if (fs.statSync(file).size > MAX_DOC_BYTES) return { failure: 'over 32 MiB, not read' };
    text = readUtf8(file).replace(/^\uFEFF/, '');
  } catch (error) {
    return { failure: readWords(error) };
  }
  const parsed = parseDoc(shown(file), text);
  if (!parsed.failure && isManifest(parsed.doc)) return { used: parsed.doc.entries.filter((e) => typeof e?.name === 'string').map((e) => path.resolve(path.dirname(file), e.name)) };
  if (parsed.failure || !isRenderable(parsed.doc)) return { failure: parsed.failure?.message ?? 'not a doc: a blocks array or { "blocks": [...] }' };
  const used = [];
  for (const { ref } of references(Array.isArray(parsed.doc) ? parsed.doc : parsed.doc.blocks)) {
    const fromRoot = root !== undefined && ref.startsWith('/') && !ref.startsWith('//');
    if (isRelative(ref) || fromRoot) used.push(resolved(file, ref, root));
  }
  return { used };
}

/**
 * The image and attachment files under `folder` no doc under it references: { rows: [{ file, bytes, note? }] largest
 * first, docs, failures: [{ name, message }] }. A file only an excluded doc references is listed with a note naming it.
 * A doc that cannot be read, is over MAX_DOC_BYTES or is not a doc is a failure, and the files only it references may then be listed.
 */
export function unusedFiles(folder, { root, config = readConfig(folder) } = {}) {
  const { docs, excludedDocs, files } = walkFolder(folder, config);
  const [used, usedByExcluded] = [new Set(), new Map()];
  const failures = [];
  for (const file of docs) {
    const got = referencedBy(file, root);
    if (got.failure) failures.push({ name: shown(file), message: got.failure });
    else for (const at of got.used) used.add(at);
  }
  for (const file of excludedDocs) for (const at of referencedBy(file, root).used ?? []) if (!usedByExcluded.has(at)) usedByExcluded.set(at, file);
  const rows = files
    .filter((file) => !used.has(path.resolve(file)))
    .map((file) => {
      const by = usedByExcluded.get(path.resolve(file));
      return { file, bytes: fs.statSync(file).size, ...(by ? { note: `referenced only by ${shown(by)}, which portable-doc.json excludes` } : {}) };
    })
    .sort((a, b) => b.bytes - a.bytes || (a.file < b.file ? -1 : 1));
  return { rows, docs: docs.length, failures };
}

/** `n` bytes in words: 812 B, 4.1 KiB, 2.3 MiB. */
export const sizeWords = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KiB` : `${(n / 1024 / 1024).toFixed(1)} MiB`);

/** Where a --unused run keeps the list it printed for `folders`, so a later --delete removes that list and no other: in the temp folder, not the repo. */
export const listFile = (folders) => path.join(os.tmpdir(), `portable-doc-unused-${crypto.createHash('sha256').update(folders.map((f) => fs.realpathSync(f)).sort().join('\0')).digest('hex').slice(0, 16)}.json`);

const listed = (rows) => JSON.stringify(rows.map((r) => [path.resolve(r.file), r.bytes]));

/** Keeps `rows` as the list a --unused run over `folders` printed. */
export function keepList(folders, rows) {
  try {
    fs.writeFileSync(listFile(folders), listed(rows));
  } catch {
    /* --delete then needs --yes */
  }
}

/**
 * --delete: each of `rows` removed, when it is the exact list the last --unused run over `folders` printed, or `yes`.
 * A file not inside one of `folders` once its folders' links are resolved, or no longer a plain file (a symbolic link), is
 * left. A row with a note (an excluded doc references it) is never removed. { deleted, kept, failures: [{ file, message }] }.
 */
export function deleteUnused(folders, rows, { yes = false } = {}) {
  const file = listFile(folders);
  if (!yes) {
    let before = null;
    try {
      before = fs.readFileSync(file, 'utf8');
    } catch {
      /* no list kept */
    }
    if (before !== listed(rows)) throw new UsageError('--delete removes only the exact list the last --unused run printed: run --unused again to see it, or give --yes');
  }
  const homes = folders.map((f) => fs.realpathSync(f));
  const [deleted, kept, failures] = [[], [], []];
  for (const r of rows) {
    if (r.note) {
      kept.push(r);
      continue;
    }
    try {
      const real = path.join(fs.realpathSync(path.dirname(path.resolve(r.file))), path.basename(r.file));
      if (!homes.some((home) => !outside(path.relative(home, real)))) throw new Error('not inside the folder');
      if (!fs.lstatSync(real).isFile()) throw new Error('not a plain file');
      fs.unlinkSync(real);
      deleted.push(r);
    } catch (error) {
      failures.push({ file: r.file, message: error.code ? readWords(error) : error.message });
    }
  }
  fs.rmSync(file, { force: true });
  return { deleted, kept, failures };
}
