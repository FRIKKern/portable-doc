// SPDX-License-Identifier: Apache-2.0
// `portable-doc import <file> --split <level> -o <folder>`: import one file as import always does, then cut
// the doc as split cuts it, one doc per heading at that level, with index.json first and links between parts moved.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { isFolder } from './check.js';
import { partFiles, parts } from './commands/split.js';
import { isWeb } from './links-external.js';
import { UsageError, jsonText, number, sameFile, writeWords } from './shared.js';
import { indexDoc } from './split-index.js';
import { relinkParts } from './split-links.js';
import { shown } from './words.js';

/** `args` less `--split <n>` or `--split=<n>`, with n as given; a bare --split (an EPUB's, a reading list's) stays in `args`. */
export function splitLevel(args) {
  const end = args.indexOf('--');
  const stop = end < 0 ? args.length : end;
  for (let i = 0; i < stop; i++) {
    if (args[i].startsWith('--split=')) return { args: [...args.slice(0, i), ...args.slice(i + 1)], level: args[i].slice('--split='.length) };
    if (args[i] === '--split' && i + 1 < stop && /^[0-9]+$/.test(args[i + 1])) return { args: [...args.slice(0, i), ...args.slice(i + 2)], level: args[i + 1] };
  }
  return { args, level: undefined };
}

/**
 * Import `files[0]` with `importFile` (import's own run, so the same reader, work meter and notices) into a
 * scratch folder, then write its parts, its images and index.json into opts.output. 0, or 2 as import fails.
 */
export async function importSplit(files, opts, given, io, importFile) {
  const level = number('--split', given, { max: 3 });
  const folder = opts.output === '-' ? undefined : opts.output;
  if (folder === undefined) throw new UsageError('--split <level> needs -o naming a folder');
  const file = files[0];
  if (file !== undefined && file !== '-' && !isWeb(file) && isFolder(file)) throw new UsageError('--split <level> cuts one file, not a folder');
  const other = ['check', 'report', 'watch', 'dryRun'].find((k) => opts[k]);
  if (other) throw new UsageError(`--split <level> and --${other === 'dryRun' ? 'dry-run' : other} do not go together`);
  if (fs.existsSync(folder) && !isFolder(folder)) throw new UsageError('-o must name a folder with --split <level>');
  if (fs.existsSync(folder) && !opts.force) return io.stderr(`${shown(folder)}: already there (--force writes into it)\n`), 2;
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-split-'));
  try {
    const stem = file === undefined || file === '-' || isWeb(file) ? 'doc' : path.basename(file, path.extname(file)) || 'doc';
    const whole = path.join(scratch, `${stem}.json`);
    let held = '';
    const code = await importFile(files, { ...opts, force: undefined, output: whole }, { ...io, stdout: (text) => void (held += text) });
    if (code !== 0) return io.stdout(held), code;
    if (!fs.statSync(whole, { throwIfNoEntry: false })?.isFile()) throw new UsageError(`${shown(file ?? '-')} imports as more than one doc; import it, then split each`);
    const doc = JSON.parse(fs.readFileSync(whole, 'utf8'));
    const cut = parts(doc.blocks, level);
    if (!cut.some((p) => p.heading)) return io.stderr(`${shown(file ?? '-')}: no heading of level ${level} to cut at\n`), 2;
    const out = partFiles(doc, level, folder, cut);
    const index = path.join(folder, 'index.json');
    // Each part titled by its heading alone; the blocks before the first heading are the index doc's, under the doc's title.
    out.forEach((o, i) => {
      if (!cut[i].heading) return void (o.file = index);
      const words = toPlainText([cut[i].heading]).trim();
      const kept = { ...o.doc };
      delete kept.title;
      o.doc = { ...(words ? { title: words } : {}), ...kept };
    });
    const moved = opts.keepLinks ? [] : relinkParts(doc.blocks, out);
    const list = indexDoc(typeof doc.title === 'string' ? doc.title.trim() : '', out.filter((o) => o.file !== index));
    const front = out.find((o) => o.file === index);
    if (front) front.doc.blocks.push(list.blocks[1]);
    else {
      const kept = { ...doc };
      delete kept.title;
      out.unshift({ file: index, doc: { ...list, ...kept, blocks: list.blocks } });
    }
    if (file !== undefined && file !== '-' && out.some((o) => sameFile(file, o.file))) throw new UsageError('a part would overwrite the input file');
    try {
      fs.mkdirSync(folder, { recursive: true });
      // The images the import wrote beside the doc, shared by every part in the folder.
      fs.cpSync(scratch, folder, { recursive: true, filter: (from) => from !== whole });
    } catch (error) {
      return io.stderr(`${shown(folder)}: cannot write: ${writeWords(error)}\n`), 2;
    }
    for (const o of out) {
      try {
        fs.writeFileSync(o.file, jsonText(o.doc));
      } catch (error) {
        return io.stderr(`${shown(o.file)}: cannot write: ${writeWords(error)}\n`), 2;
      }
    }
    const written = out.map((o) => shown(o.file));
    if (opts.json) io.stdout(jsonText({ ...(held ? JSON.parse(held) : { ok: true }), output: shown(folder), files: written, links: moved.map((m) => ({ file: shown(m.file), path: m.path, from: m.from, to: m.to })) }));
    else {
      io.stdout(held + written.map((w) => `${w}\n`).join(''));
      if (moved.length) io.stderr(moved.map((m) => `${shown(m.file)}: ${shown(m.path)}: link ${shown(m.from)} -> ${shown(m.to)}\n`).join(''));
    }
    return 0;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}
