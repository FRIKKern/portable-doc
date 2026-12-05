// SPDX-License-Identifier: Apache-2.0
// `portable-doc import notes.tar.gz -o docs/`: a .tar, .tar.gz or .tgz of notes read in memory as if it were a
// folder. The folder import (runFolder) runs over the archive's regular files, so every format it reads is read
// and links between the notes are rewritten the same way. A file a doc points at that is no note (an image, an
// attachment) is copied to the same place under the output folder, so the doc's address still finds it.
// Safety: the gunzip and the tar walk draw on one work meter (import-work.js); gunzip's output is capped as the
// zip reader's is, so a gzip bomb is refused; an entry from the root or with a .. step, a link or a device is
// left out with a notice (tar.js); nothing is written outside the output folder, and nothing is fetched.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { meterFor } from '@portable-doc/text';
import { noticeLine, runFolder } from './commands/import.js';
import { entryWriter } from './inside-folder.js';
import { addresses } from './link-list.js';
import { UsageError, jsonText, readWords, utf8Text, writeWords } from './shared.js';
import { untar } from './tar.js';
import { shown } from './words.js';
import { TOTAL_CAP_MB } from './zip.js';

const MB = 1024 * 1024;

/** True for a name import reads as a tar of notes: .tar, .tar.gz or .tgz. */
export const isTarArchive = (file) => typeof file === 'string' && /\.(?:tar|tgz|tar\.gz)$/i.test(file);

/**
 * The regular files of the archive at `file` as untar gives them, { entries, notices }, gunzipped first when its
 * bytes start as gzip's do. `limits`: the import's limits, or its meter. Gunzip reads each byte of the archive
 * once, which is what it costs the meter; what it writes stops at TOTAL_CAP_MB. Throws an Error saying what is wrong.
 */
export function readTarArchive(file, limits) {
  const meter = meterFor(limits);
  if (fs.statSync(file).size > TOTAL_CAP_MB * MB) throw new Error(`the archive is past ${TOTAL_CAP_MB} MB`);
  let bytes = fs.readFileSync(file);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    if (!meter.spend(bytes.length)) throw new Error(`the archive is past the import's work budget of ${meter.limits.budget} reads`);
    try {
      bytes = zlib.gunzipSync(bytes, { maxOutputLength: TOTAL_CAP_MB * MB });
    } catch (error) {
      throw new Error(error.code === 'ERR_BUFFER_TOO_LARGE' ? `the archive unpacks past ${TOTAL_CAP_MB} MB` : 'its gzip data does not inflate');
    }
  }
  return untar(bytes, meter);
}

// A relative address's file part, decoded, or null for a web address, a rooted path or no file at all.
function fileOf(href) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || /^[\\/]/.test(href)) return null;
  const file = href.replace(/[?#].*$/s, '');
  try {
    return file && decodeURIComponent(file);
  } catch {
    return file;
  }
}

/**
 * The folder import's source for the archive at `root`: its notes listed and read from `entries`, and on each
 * doc saved the entries it points at that are no notes written to the same place under `outFolder`.
 */
function archiveSource(root, entries, outFolder) {
  const byPath = new Map(entries.filter((e) => !e.name.endsWith('/')).map((e) => [path.join(root, e.name), e.data]));
  const notes = new Set();
  const copied = new Set();
  // The names are the archive's: written only inside the output folder, never twice (inside-folder.js).
  const write = entryWriter(outFolder);
  // As filesUnder walks a folder: a hidden folder and node_modules are passed over.
  const hidden = (at) => path.relative(root, at).split(path.sep).slice(0, -1).some((part) => part.startsWith('.') || part === 'node_modules');
  return {
    list(endings) {
      for (const at of byPath.keys()) if (endings.some((end) => at.endsWith(end)) && !hidden(at)) notes.add(at);
      return [...notes].sort();
    },
    read(note) {
      try {
        const text = utf8Text(byPath.get(note));
        return { name: shown(note), text: text.charCodeAt(0) === 0xfeff ? text.slice(1) : text };
      } catch (error) {
        return { name: shown(note), failure: { kind: 'read', message: readWords(error) } };
      }
    },
    saved(note, doc) {
      for (const { href } of addresses(doc.blocks)) {
        const file = fileOf(href);
        const at = file && path.resolve(path.dirname(note), file);
        if (!at || !byPath.has(at) || notes.has(at) || copied.has(at)) continue;
        copied.add(at);
        try {
          write(path.relative(root, at).split(path.sep).join('/'), byPath.get(at));
        } catch (error) {
          return { kind: 'write', message: `cannot write: ${writeWords(error)}` };
        }
      }
    },
  };
}

/** import of a tar archive: its notes to docs under the -o folder, as a folder of them would import; 0, or 2 on an error. */
export async function importTarArchive(file, output, opts, io) {
  if (output === undefined) throw new UsageError('importing a tar archive needs -o naming a folder');
  const other = ['check', 'watch'].find((k) => opts[k]);
  if (other) throw new UsageError(`--${other} does not read a tar archive`);
  let tar;
  try {
    tar = readTarArchive(file);
  } catch (error) {
    const message = readWords(error);
    if (opts.json) io.stdout(jsonText({ ok: false, file: shown(file), error: { kind: 'read', message } }));
    else io.stderr(`${shown(file)}: ${message}\n`);
    return 2;
  }
  if (!opts.json && tar.notices.length) io.stderr(tar.notices.map((n) => noticeLine(shown(file), n)).join(''));
  const source = { ...archiveSource(path.resolve(file), tar.entries, output), notices: tar.notices };
  return runFolder(path.resolve(file), output, opts, io, { source });
}
