// SPDX-License-Identifier: Apache-2.0
// `portable-doc images`: every image a doc holds, with its alt and size; missing files named, sizes read from the files,
// --fix mends a declared ratio its file disagrees with, and --fill-alt gives an image with no alt its caption.

import fs from 'node:fs';
import path from 'node:path';
import { fillAlts } from '../alt-caption.js';
import { isFolder, jsonFiles } from '../check.js';
import { dataImageFile, writeDataImages } from '../data-images.js';
import { fieldSrc, images } from '../doc-assets.js';
import { fileImageSize } from '../image-file.js';
import { fixedHeight, sizedImages } from '../image-size-check.js';
import { deleteUnused, keepList, sizeWords, unusedFiles } from '../images-unused.js';
import { lossyAt } from '../json.js';
import { localImageSize } from '../lint-image-file.js';
import { UsageError, isRenderable, jsonText, parseArgs, parseDoc, read, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { isRelative, target } from './links.js';

// The walk lives in doc-assets.js, shared with the MCP assets tool.
export { images };

export const order = 8.55;
export const synopsis = '[file...]';
export const summary = 'list every image in docs; name missing files, read and fill in width and height';
export const usage = `Usage: portable-doc images [file...] [--check | --sizes [--write] | --extract [--write] [--allow-svg] | --fix | --fill-alt] [--root <folder>] [--json]
       portable-doc images <folder> --unused [--delete] [--yes] [--root <folder>] [--json]

Each image, figure and field-image in a doc, nested blocks too: its src, alt (a field-image's
label), the width and height the block sets, and the block path it sits in.
A folder stands for every .json file under it; each doc's images are listed under its name.
  --check  look up each local src (./img/a.png, ../a.png) from the doc's folder and print
           '<file>: missing <src> at <block path>' for each file that is not there; URLs, /paths
           and data: are skipped and counted on one summary line.
  --sizes  also read each local file's real width and height from its PNG, JPEG, GIF or WebP header
  --write  with --sizes, set width and height on each image block that sets neither, in place;
           a block that sets either is left alone. Needs files, not stdin.
  --extract  print each data:image src (png, jpeg, gif, webp) that would be written to
           <doc>-images/<hash>.<ext> beside the doc; with --write, write each picture once and
           point each image at its file, with width and height when the block sets neither.
           One that does not decode or is over 20 MB is left with a message; at most 1000 a run.
  --allow-svg  with --extract, write data: svg images out too (an svg can carry script)
  --fix    set the height of each image or figure whose declared ratio is over 2% off its local
           file's (inside the doc's folder, as check's image-size reads it) to keep its width at the
           file's ratio, in place. Needs files, not stdin.
  --fill-alt  give each image with no alt its caption, or the caption of the figure that holds it,
           a leading "Figure 3:" or "Fig. 3." label off, when 3 to 150 characters are left and they are
           not a file name, in place; print one line per image filled and one per image still with no
           alt. No alt is made from anything else. Needs files, not stdin.
  --unused  list each image or attachment file under the folder (png, jpg, jpeg, gif, webp, svg, avif,
           pdf, zip, mp4 and portable-doc.json's images.extensions) that no doc under it references
           by an image, figure, card media, field-image, embed, data file or link, nor a bundle's
           manifest.json, each address resolved from its doc's folder; largest first, with a total.
           Dot folders, symbolic links, portable-doc.json's excludes and its images.keep globs are
           left out; a file only an excluded doc references is listed with a note. At most 10000 docs
           and 50000 files; a doc that cannot be read is named and the run exits 2.
  --delete  with --unused, remove the files listed, when they are the exact list the last --unused
           run over the folder printed; one with a note is kept. Refused when a doc cannot be read.
  --yes    with --delete, remove the files listed without that earlier run
  --root <folder>  with --check, --sizes or --unused, look up each /path (/img/a.png) from that folder
  --json   print rows of { file, path, type, src, alt, width, height }, with --sizes also
           fileWidth and fileHeight (null when not read); --check prints { missing: [{ file, src, path }], checked, skipped };
           --unused prints rows of { file, bytes } (with --delete, the ones removed); --fill-alt prints { filled: [{ file, path, alt }],
           missing: [{ file, path, src }] }
Exit: 0 listed or nothing missing, 1 a local image file is missing, --extract left one or --delete could not remove one, 2 usage error, unreadable file,
bad JSON or not a doc.`;

export const flags = { '--check': 'check', '--sizes': 'sizes', '--write': 'write', '--extract': 'extract', '--allow-svg': 'allowSvg', '--fix': 'fix', '--fill-alt': 'fillAlt', '--root': 'root=', '--unused': 'unused', '--delete': 'delete', '--yes': 'yes', '--json': 'json' };

// --extract's work limit: data: images moved per doc in one run, and the largest one decoded.
const MAX_EXTRACT = 1000;
const MAX_EXTRACT_BYTES = 20 * 1024 * 1024;

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);
const unset = (v) => v === undefined || v === null || v === '';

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
    if (rewrite(d, io)) code = 2;
    else io.stdout(`${d.name}: width and height set on ${set} ${set === 1 ? 'image' : 'images'}\n`);
  }
  return code;
}

/** Doc `d` written back in place; true when it is left as it is (a rewrite would change a value, or the write failed), named on stderr. */
function rewrite(d, io) {
  // An in-place rewrite must not lose a repeated key or round a number the file holds.
  const lossy = lossyAt(d.text);
  if (lossy) {
    io.stderr(`${d.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
    return true;
  }
  try {
    fs.writeFileSync(d.file, jsonText(d.doc));
  } catch (error) {
    io.stderr(`${d.name}: cannot write: ${writeWords(error)}\n`);
    return true;
  }
  return false;
}

/** --fix: the height of each image whose declared ratio is over 2% off its local file's, set to keep its width; each changed file rewritten. */
function fix(loaded, io) {
  let code = 0;
  for (const d of loaded) {
    if (d.failure) {
      code = 2;
      continue;
    }
    const sizeOf = localImageSize(d.file);
    let set = 0;
    for (const r of sizedImages(blocksOf(d.doc))) {
      const real = sizeOf(r.src);
      const height = real && fixedHeight(r, real);
      if (!height) continue;
      r.block.height = height;
      set++;
    }
    if (!set) continue;
    if (rewrite(d, io)) code = 2;
    else io.stdout(`${d.name}: height set to the file's ratio on ${set} ${set === 1 ? 'image' : 'images'}\n`);
  }
  return code;
}

/** --fill-alt: alt from each caption on the images with none, each changed file rewritten; the images left with no alt listed. */
function fillAlt(loaded, io, json) {
  let code = 0;
  const [filled, missing] = [[], []];
  for (const d of loaded) {
    if (d.failure) {
      code = 2;
      continue;
    }
    const found = fillAlts(blocksOf(d.doc));
    if (found.filled.length && rewrite(d, io)) code = 2;
    else for (const f of found.filled) filled.push({ file: d.name, ...f });
    for (const m of found.missing) missing.push({ file: d.name, ...m });
  }
  if (json) io.stdout(jsonText({ filled, missing }));
  else {
    const out = filled.map((f) => `${f.file}: alt set at ${shown(f.path)}: ${shown(f.alt)}\n`);
    for (const m of missing) out.push(`${m.file}: no alt at ${shown(m.path)}: ${m.src === '' ? '(no src)' : shown(m.src)}\n`);
    io.stdout(`${out.join('')}${filled.length} alt ${filled.length === 1 ? 'text' : 'texts'} set from captions; ${missing.length} ${missing.length === 1 ? 'image' : 'images'} still without alt\n`);
  }
  return code;
}

// Point the image `r` at `rel`: a block's src, or a field-image's value in the form it holds.
function pointAt(r, rel, size) {
  const b = r.block;
  if (r.type !== 'field-image') {
    b.src = rel;
    if (size && unset(b.width) && unset(b.height)) Object.assign(b, { width: size.width, height: size.height });
  } else if (isMap(b.value)) b.value[typeof b.value.url === 'string' ? 'url' : 'src'] = rel;
  else if (b.value.trim().startsWith('{') && fieldSrc(b.value) !== b.value.trim()) b.value = JSON.stringify({ ...JSON.parse(b.value), url: rel });
  else b.value = rel;
}

/** --extract: each data:image src written to <doc>-images/ beside the doc; with --write the files and the doc written. */
function extract(loaded, io, { write: save, allowSvg }) {
  let code = 0;
  for (const d of loaded) {
    if (d.failure) {
      code = 2;
      continue;
    }
    const stem = path.basename(d.file, path.extname(d.file));
    const found = images(blocksOf(d.doc)).filter((r) => /^data:image\//i.test(r.src));
    const files = new Map();
    let moved = 0;
    for (const r of found.slice(0, MAX_EXTRACT)) {
      const got = dataImageFile(r.src, stem, { allowSvg, max: MAX_EXTRACT_BYTES });
      if (got.why) {
        io.stderr(`${d.name}: ${shown(r.path)}: ${got.why}\n`);
        code = Math.max(code, 1);
        continue;
      }
      files.set(got.name, got.data);
      pointAt(r, `./${got.name}`, got.size);
      moved++;
    }
    if (found.length > MAX_EXTRACT) {
      io.stderr(`${d.name}: ${found.length - MAX_EXTRACT} more data: images left for the next run (at most ${MAX_EXTRACT} a run)\n`);
      code = Math.max(code, 1);
    }
    if (!moved) continue;
    const what = `${moved} ${moved === 1 ? 'image' : 'images'} to ${files.size} ${files.size === 1 ? 'file' : 'files'} in ${shown(`${stem}-images/`)}`;
    if (!save) {
      io.stdout(`${d.name}: would move ${what} (--write to do it)\n`);
      continue;
    }
    const lossy = lossyAt(d.text);
    if (lossy) {
      io.stderr(`${d.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
      code = 2;
      continue;
    }
    // The pictures first, so the doc never points at a file that is not there.
    const failed = writeDataImages([...files].map(([name, data]) => ({ name, data })), path.dirname(path.resolve(d.file)));
    if (failed) {
      io.stderr(`${d.name}: ${shown(failed.message)}\n`);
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
    io.stdout(`${d.name}: moved ${what}\n`);
  }
  return code;
}

/** --unused: the image and attachment files under each folder that no doc under it references, largest first; with --delete, removed. */
function unused(folders, io, { json, root, delete: remove, yes }) {
  const rows = [];
  let failed = false;
  for (const folder of folders) {
    const found = unusedFiles(folder, { root });
    for (const f of found.failures) io.stderr(`${f.name}: ${f.message}\n`);
    failed ||= found.failures.length > 0;
    for (const r of found.rows) rows.push(r);
  }
  rows.sort((a, b) => b.bytes - a.bytes);
  const total = (list) => sizeWords(list.reduce((sum, r) => sum + r.bytes, 0));
  const files = (n) => `${n} unused ${n === 1 ? 'file' : 'files'}`;
  if (remove) {
    if (failed) throw new UsageError('--delete removes nothing while a doc cannot be read, as the files only it references are listed');
    const done = deleteUnused(folders, rows, { yes });
    for (const f of done.failures) io.stderr(`${shown(f.file)}: not removed: ${f.message}\n`);
    if (json) io.stdout(jsonText(done.deleted.map(({ file, bytes }) => ({ file, bytes }))));
    else io.stdout(`${done.deleted.map((r) => `removed ${shown(r.file)}\n`).join('')}${files(done.deleted.length)} removed, ${total(done.deleted)} in all${done.kept.length ? `; ${done.kept.length} kept, as an excluded doc references them` : ''}\n`);
    return done.failures.length ? 1 : 0;
  }
  keepList(folders, rows);
  if (json) io.stdout(jsonText(rows.map(({ file, bytes }) => ({ file, bytes }))));
  else if (!rows.length) io.stdout('no unused image files\n');
  else {
    const out = rows.map((r) => `${sizeWords(r.bytes).padStart(10)}  ${shown(r.file)}${r.note ? `  (${r.note})` : ''}\n`);
    io.stdout(`${out.join('')}${rows.length} unused image ${rows.length === 1 ? 'file' : 'files'}, ${total(rows)} in all; nothing deleted (git rm each to remove it)\n`);
  }
  return failed ? 2 : 0;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (opts.unused && (opts.check || opts.sizes || opts.extract || opts.write || opts.allowSvg)) throw new UsageError('--unused cannot be used with --check, --sizes, --extract, --write or --allow-svg');
  if ((opts.delete || opts.yes) && !opts.unused) throw new UsageError('--delete works only with --unused');
  if (opts.yes && !opts.delete) throw new UsageError('--yes works only with --delete');
  if (opts.unused && (!files.length || files.some((f) => f === '-' || !isFolder(f)))) throw new UsageError('--unused needs a folder, the one whose image files it lists');
  if (opts.check && opts.sizes) throw new UsageError('--check and --sizes cannot be used together');
  if (opts.fix && (opts.check || opts.sizes || opts.extract || opts.write || opts.allowSvg || opts.unused || opts.json || opts.root !== undefined)) throw new UsageError('--fix cannot be used with --check, --sizes, --extract, --write, --allow-svg, --unused, --json or --root');
  if (opts.fix && (!files.length || files.includes('-'))) throw new UsageError('--fix rewrites files, so it needs files, not stdin');
  if (opts.fillAlt && (opts.check || opts.sizes || opts.extract || opts.write || opts.allowSvg || opts.unused || opts.fix || opts.root !== undefined)) throw new UsageError('--fill-alt cannot be used with --check, --sizes, --extract, --write, --allow-svg, --unused, --fix or --root');
  if (opts.fillAlt && (!files.length || files.includes('-'))) throw new UsageError('--fill-alt rewrites files, so it needs files, not stdin');
  if (opts.extract && (opts.check || opts.sizes)) throw new UsageError('--extract cannot be used with --check or --sizes');
  if (opts.extract && opts.json) throw new UsageError('--extract and --json cannot be used together');
  if (opts.allowSvg && !opts.extract) throw new UsageError('--allow-svg works only with --extract');
  if (opts.write && !opts.sizes && !opts.extract) throw new UsageError('--write works only with --sizes or --extract');
  if (opts.extract && (!files.length || files.includes('-'))) throw new UsageError('--extract writes images beside the doc, so it needs files, not stdin');
  if (opts.write && opts.json) throw new UsageError('--write and --json cannot be used together');
  if (opts.root !== undefined && !opts.check && !opts.sizes && !opts.unused) throw new UsageError('--root works only with --check, --sizes or --unused');
  if (opts.root !== undefined && !isFolder(opts.root)) throw new UsageError(`--root ${shown(opts.root)} is not a folder`);
  if (opts.unused) return unused(files, io, opts);
  if (opts.write && (!files.length || files.includes('-'))) throw new UsageError('--write rewrites files, so it needs files, not stdin');
  const inputs = files.length ? files.flatMap((f) => (f !== '-' && isFolder(f) ? jsonFiles(f) : [f])) : ['-'];
  if (inputs.filter((f) => f === '-').length > 1) throw new UsageError('stdin can be read only once');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const all = await docs(inputs, io);
  if (opts.extract) return extract(all, io, opts);
  if (opts.fix) return fix(all, io);
  if (opts.fillAlt) return fillAlt(all, io, opts.json);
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
that sets neither, in place, and leaves a block that sets either as it is.
A size that is set but wrong stretches the picture: \`check\` names it
(\`image-size\`), and \`--fix\` sets the height of each image or figure whose
declared ratio is over 2% off its local file's (inside the doc's folder) so
it keeps its width at the file's ratio, in place.

Many images have a caption but no alt, and \`image-alt\` flags them all.
\`--fill-alt\` gives each image with no alt its caption, or the caption of the
figure that holds it, with a leading \`Figure 3:\` or \`Fig. 3.\` label taken
off, when 3 to 150 characters are left and they are not a file name, in place.
It prints one line per image filled and one per image still without alt
(\`{ filled, missing }\` with \`--json\`); no alt is made from anything but a
caption. \`lint --fix\` does the same, and so do the editor's quick fixes.

Docs that hold their pictures inline as \`data:\` addresses grow to megabytes.
\`--extract\` names each \`data:image\` src (png, jpeg, gif or webp; svg too
with \`--allow-svg\`) it would write to \`<doc>-images/<hash>.<ext>\` beside the
doc; \`--extract --write\` writes each picture once, as import does, and points
each image, figure and field-image at its file, with width and height when the
block sets neither. One that does not decode or is over 20 MB is left with a
message and the run exits 1; at most 1000 are moved a run.

Docs repos gather screenshots and attachments no doc uses any more.
\`images docs/ --unused\` walks the folder for png, jpg, jpeg, gif, webp, svg,
avif, pdf, zip and mp4 files, and the endings \`portable-doc.json\`'s
\`images.extensions\` adds. It reads every image, figure, card media,
field-image, embed, data file and link address in every doc under it, each
resolved from its doc's folder, and every entry a bundle's \`manifest.json\`
names, and lists the files none of them names, largest first, with their size
and a total. Dot folders, symbolic links, the config's \`exclude\` globs and
its \`images.keep\` globs are left out; a file only an excluded doc names is
listed with a note. \`--json\` prints rows of \`{ file, bytes }\`. At most 10000
docs and 50000 files are walked; a doc that cannot be read is named and the run
exits 2, as the files only it names may then be listed.

\`--unused --delete\` removes the listed files, but only when they are the
exact list the last \`--unused\` run over that folder printed, so you always
see what goes first; \`--yes\` skips that check. It never removes a file a
symbolic link leads to or one outside the folder, keeps a file an excluded doc
names, and removes nothing while a doc cannot be read.`;
