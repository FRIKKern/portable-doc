// SPDX-License-Identifier: Apache-2.0
// `portable-doc images`: every image a doc holds, with its alt and size; missing files named, sizes read from the files.

import fs from 'node:fs';
import path from 'node:path';
import { eachBlock } from '../block-walk.js';
import { isFolder, jsonFiles } from '../check.js';
import { fileImageSize } from '../image-size.js';
import { lossyAt } from '../json.js';
import { UsageError, isRenderable, jsonText, parseArgs, parseDoc, read, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { isRelative, target } from './links.js';

export const order = 8.55;
export const synopsis = '[file...]';
export const summary = 'list every image in docs; name missing files, read and fill in width and height';
export const usage = `Usage: portable-doc images [file...] [--check | --sizes [--write]] [--root <folder>] [--json]

Each image, figure and field-image in a doc, nested blocks too: its src, alt (a field-image's
label), the width and height the block sets, and the block path it sits in.
A folder stands for every .json file under it; each doc's images are listed under its name.
  --check  look up each local src (./img/a.png, ../a.png) from the doc's folder and print
           '<file>: missing <src> at <block path>' for each file that is not there; URLs, /paths
           and data: are skipped and counted on one summary line.
  --sizes  also read each local file's real width and height from its PNG, JPEG, GIF or WebP header
  --write  with --sizes, set width and height on each image block that sets neither, in place;
           a block that sets either is left alone. Needs files, not stdin.
  --root <folder>  with --check or --sizes, look up each /path (/img/a.png) from that folder
  --json   print rows of { file, path, type, src, alt, width, height }, with --sizes also
           fileWidth and fileHeight (null when not read); --check prints { missing: [{ file, src, path }], checked, skipped }
Exit: 0 listed or nothing missing, 1 a local image file is missing, 2 usage error, unreadable file,
bad JSON or not a doc.`;

export const flags = { '--check': 'check', '--sizes': 'sizes', '--write': 'write', '--root': 'root=', '--json': 'json' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);
const TYPES = new Set(['image', 'figure', 'field-image']);
const unset = (v) => v === undefined || v === null || v === '';

// A field-image's value: an address, a JSON object text with a url, or an object with a url or src.
function fieldSrc(value) {
  if (isMap(value)) return [value.url, value.src].find((v) => typeof v === 'string') ?? '';
  if (typeof value !== 'string') return '';
  const t = value.trim();
  if (t.startsWith('{')) {
    try {
      const u = JSON.parse(t).url;
      if (typeof u === 'string' && u) return u;
    } catch {
      /* the string itself */
    }
  }
  return t;
}

/** Every image under `blocks`, in document order: { path, type, src, alt, width, height, block }; width and height null when unset. */
export function images(blocks) {
  const out = [];
  eachBlock(blocks, (b, at) => {
    if (!TYPES.has(b.type)) return;
    const field = b.type === 'field-image';
    const src = field ? fieldSrc(b.value) : typeof b.src === 'string' ? b.src : null;
    if (src === null) return; // a figure without a src of its own: its child image is listed itself
    const alt = [field ? b.label : b.type === 'figure' ? (b.alt ?? b.caption) : b.alt].find((v) => typeof v === 'string') ?? '';
    const dim = (v) => (unset(v) || field ? null : v);
    out.push({ path: at, type: b.type, src, alt, width: dim(b.width), height: dim(b.height), block: b });
  });
  return out;
}

const fromRoot = (src, root) => root !== undefined && src.startsWith('/') && !src.startsWith('//');
const isLocal = (src, root) => isRelative(src) || fromRoot(src, root);
// Where a local src points on disk: a /path from `root` (never above it), else from the folder of `file`.
const onDisk = (file, src, root) => (src.startsWith('/') ? path.join(path.resolve(root), path.posix.normalize(target(src))) : path.resolve(path.dirname(file), target(src)));

// The size of a local image's file: { width, height }, or null when it is not local, not there or not read.
function sizeOf(file, src, root) {
  if (!isLocal(src, root)) return null;
  try {
    const s = fileImageSize(onDisk(file, src, root));
    return s && { width: s.width, height: s.height };
  } catch {
    return null;
  }
}

const dims = (w, h) => (w === null && h === null ? '(no size)' : `${w ?? '?'}x${h ?? '?'}`);
const line = (indent, sizes) => (r) =>
  `${indent}${r.src === '' ? '(no src)' : shown(r.src)}  ${r.alt === '' ? '(no alt)' : shown(r.alt)}  ${shown(dims(r.width, r.height))}${sizes ? `  file ${r.fileWidth === null ? '(not read)' : `${r.fileWidth}x${r.fileHeight}`}` : ''}  ${shown(r.path)}\n`;

/** Each input read and parsed: { file, name, text, doc } or { name, failure } (written to stderr). */
async function docs(inputs, io) {
  const out = [];
  for (const file of inputs) {
    const input = await read(file, io);
    const parsed = input.failure ? input : parseDoc(input.name, input.text);
    const failure = parsed.failure ?? (isRenderable(parsed.doc) ? null : { message: 'not a doc: a blocks array or { "blocks": [...] }' });
    if (failure) io.stderr(`${input.name}: ${failure.message}\n`);
    out.push(failure ? { name: input.name, failure } : { file, name: input.name, text: input.text, doc: parsed.doc });
  }
  return out;
}

const noStdin = (d, list, root, flag) => {
  if (d.file === '-' && list.some((r) => isRelative(r.src))) throw new UsageError(`${flag} cannot look up relative images in a doc read from stdin: give its file`);
};

/** --check: each local src looked up; exit 1 when one is missing. */
function check(loaded, io, json, root) {
  let [checked, skipped] = [0, 0];
  const missing = [];
  for (const d of loaded) {
    if (d.failure) continue;
    const list = images(blocksOf(d.doc));
    noStdin(d, list, root, '--check');
    for (const r of list) {
      if (!isLocal(r.src, root)) {
        skipped++;
        continue;
      }
      checked++;
      if (!fs.existsSync(onDisk(d.file, r.src, root))) missing.push({ file: d.name, src: r.src, path: r.path });
    }
  }
  const s = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (json) io.stdout(jsonText({ missing, checked, skipped }));
  else io.stdout(missing.map((m) => `${m.file}: missing ${shown(m.src)} at ${shown(m.path)}\n`).join('') + `${s(checked, 'local image')} checked, ${missing.length} missing; ${s(skipped, 'other image')} skipped (URLs, ${root === undefined ? '/paths, ' : ''}data:)\n`);
  return loaded.some((d) => d.failure) ? 2 : missing.length ? 1 : 0;
}

/** --sizes --write: width and height from the file on each image block that sets neither; each changed file rewritten in place. */
function write(loaded, io, root) {
  let code = 0;
  for (const d of loaded) {
    if (d.failure) {
      code = 2;
      continue;
    }
    let set = 0;
    for (const r of images(blocksOf(d.doc))) {
      if (r.type !== 'image' || r.width !== null || r.height !== null) continue;
      const s = sizeOf(d.file, r.src, root);
      if (!s) continue;
      r.block.width = s.width;
      r.block.height = s.height;
      set++;
    }
    if (!set) continue;
    // An in-place rewrite must not lose a repeated key or round a number the file holds.
    const lossy = lossyAt(d.text);
    if (lossy) {
      io.stderr(`${d.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
      code = 2;
      continue;
    }
    try {
      fs.writeFileSync(d.file, jsonText(d.doc));
    } catch (error) {
      io.stderr(`${d.name}: cannot write: ${writeWords(error)}\n`);
      code = 2;
      continue;
    }
    io.stdout(`${d.name}: width and height set on ${set} ${set === 1 ? 'image' : 'images'}\n`);
  }
  return code;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.check && opts.sizes) throw new UsageError('--check and --sizes cannot be used together');
  if (opts.write && !opts.sizes) throw new UsageError('--write works only with --sizes');
  if (opts.write && opts.json) throw new UsageError('--write and --json cannot be used together');
  if (opts.root !== undefined && !opts.check && !opts.sizes) throw new UsageError('--root works only with --check or --sizes');
  if (opts.root !== undefined && !isFolder(opts.root)) throw new UsageError(`--root ${shown(opts.root)} is not a folder`);
  if (opts.write && (!files.length || files.includes('-'))) throw new UsageError('--write rewrites files, so it needs files, not stdin');
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const all = await docs(inputs, io);
  if (opts.check) return check(all, io, opts.json, opts.root);
  if (opts.write) return write(all, io, opts.root);
  const rows = [];
  for (const d of all) {
    if (d.failure) continue;
    const list = images(blocksOf(d.doc));
    if (opts.sizes) noStdin(d, list, opts.root, '--sizes');
    for (const { block, ...r } of list) {
      const row = { file: d.name, ...r };
      if (opts.sizes) {
        const s = sizeOf(d.file, r.src, opts.root);
        Object.assign(row, { fileWidth: s?.width ?? null, fileHeight: s?.height ?? null });
      }
      rows.push(row);
    }
  }
  const failed = all.some((d) => d.failure);
  if (opts.json) io.stdout(jsonText(rows));
  else if (all.length === 1 && !files.some((f) => f !== '-' && isFolder(f))) io.stdout(failed ? '' : rows.length ? rows.map(line('', opts.sizes)).join('') : `${all[0].name}: no images\n`);
  else
    for (const d of all.filter((x) => !x.failure)) {
      const own = rows.filter((r) => r.file === d.name);
      io.stdout(own.length ? `${d.name}:\n${own.map(line('  ', opts.sizes)).join('')}` : `${d.name}: no images\n`);
    }
  return failed ? 2 : 0;
}

export const readme = `## Images

\`\`\`console
$ npx portable-doc images --sizes guide.json
./img/hero.png  The harbour at dawn  (no size)  file 1600x900  /blocks/0
https://example.com/map.jpg  Map  640x480  file (not read)  /blocks/3/child
\`\`\`

Every image a doc holds, nested blocks too: each \`image\`, \`figure\` with a
\`src\` and \`field-image\`, with its src, its alt (a field-image's label), the
width and height the block sets and its block path. Give a folder, or more than
one file, and each doc's images are listed under its name. \`--json\` prints rows
of \`{ file, path, type, src, alt, width, height }\`.

\`--check\` looks up each local src (\`./img/hero.png\`, \`../a.png\`) from the doc's
folder and prints \`<file>: missing <src> at <block path>\` for each file that is
not there, and the run exits 1, so a renamed or forgotten image fails CI before
it ships. URLs, \`/\` paths and \`data:\` are skipped and counted on the summary
line; \`--root site\` looks up each \`/\` path from that folder, as \`links\` does.
\`--check --json\` prints \`{ missing: [{ file, src, path }], checked, skipped }\`.

Pages jump while an image loads when it has no width and height. \`--sizes\`
reads each local file's real size from its PNG, JPEG, GIF or WebP header and
shows it next to the block's (\`fileWidth\` and \`fileHeight\` with \`--json\`);
\`--sizes --write\` sets \`width\` and \`height\` from the file on each image block
that sets neither, in place, and leaves a block that sets either as it is.`;
