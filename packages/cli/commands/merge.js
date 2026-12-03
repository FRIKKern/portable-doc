// SPDX-License-Identifier: Apache-2.0
// `portable-doc merge`: join several docs into one, renaming block ids that would clash.

import fs from 'node:fs';
import path from 'node:path';
import { anchors } from '../anchors.js';
import { isHeading, levelOf } from '../block-walk.js';
import { isFolder, jsonFiles } from '../check.js';
import { lossyAt } from '../json.js';
import { droppedKeys } from '../merge-dropped.js';
import { relinkInputs, targetsOf } from '../merge-links.js';
import { UsageError, isRenderable, jsonText, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { slug } from './ids.js';
import { eachBlock, outline } from './outline.js';
import { writeToc } from './toc.js';

export const order = 9.8;
export const synopsis = '<file> <file>... [-o file]';
export const summary = 'join docs into one, renaming block ids that would clash';
export const usage = `Usage: portable-doc merge <file|folder>... [-o file] [--title t] [--headings [--level n] [--nest]]
       [--title-page t] [--toc [--depth n]] [--keep-links]

Writes one doc whose blocks are each input's blocks in order; the first doc's title, meta and
other keys are kept; each key or meta key of a later input left out is one line on stderr
(<file>: meta.lang nb left out; the merged doc keeps en; no title line with --headings,
--title-page or --title).
A folder gives every .json under it, sorted by name, leaving out the
index.json split --index writes (one line on stderr). A block id (nested ones too) already used by an earlier block gets -2, -3,
and so on; each rename is one line on stderr: <file>: <path>: id <old> -> <new>. A link from one input
to another (b.json, b.json#setup) or to its own #name becomes that place's #anchor in the merged doc
(a bare file: its --headings heading, else its first block); one line each: <file>: <path>: link <old> -> <new>.
  -o, --output <file>   write the doc to this file, not stdout; never one of the inputs
  --title <t>           the merged doc's title, in place of the first doc's
  --headings            put a heading above each input's blocks: its title, else its file name
                        without .json (stdin with no title gets none); its id is a slug of the text
  --level <n>           the level of those headings, 1 to 6 (default 2)
  --nest                move each input's own headings down to sit under its --headings heading,
                        never past h6 (one line on stderr each: <file>: <path>: heading h<n> -> h6)
  --title-page <t>      start the doc with an h1 of t and a list of the inputs' titles (else file
                        names), each a link to that input's first heading
  --toc                 put a toc block after the title page, else after the first top-level
                        heading, as toc writes it; with --headings it lists those headings
  --depth <n>           the toc block's depth, 1 to 6
  --keep-links          leave every address as it was
Exit: 0 written, 2 usage error (fewer than two docs, -o naming an input, --level or --depth not
1 to 6, --level or --nest without --headings, --depth without --toc, an empty --title-page),
unreadable file, bad JSON, not a doc, a doc whose repeated key or inexact number a rewrite would
change, or a file that cannot be written (nothing is written).`;

export const flags = { '--output': 'output=', '-o': 'output=', '--headings': 'headings', '--level': 'level=', '--nest': 'nest', '--title': 'title=', '--keep-links': 'keepLinks', '--title-page': 'titlePage=', '--toc': 'toc', '--depth': 'depth=' };

/** Give each block id already used by an earlier block a free -2, -3 suffix: [{ input, path, from, to }]. `used` is shared across inputs. */
export function renameClashes(blocks, used, input, base = '/blocks') {
  const renames = [];
  eachBlock(blocks, (b, path) => {
    if (typeof b.id !== 'string' || b.id === '') return;
    if (used.has(b.id)) {
      let n = 2;
      while (used.has(`${b.id}-${n}`)) n++;
      const to = `${b.id}-${n}`;
      renames.push({ input, path: base + path.slice('/blocks'.length), from: b.id, to });
      b.id = to;
    }
    used.add(b.id);
  });
  return renames;
}

/** The heading --headings puts above one input's blocks, or null: the doc's title, else the file name without .json. */
function titleHeading(file, doc, level, used) {
  const title = !Array.isArray(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
  const text = title || (file === '-' ? '' : path.basename(file).replace(/\.json$/i, ''));
  if (!text) return null;
  // The id avoids every id used so far and every id in this input, so no block of the input is renamed for it.
  const own = new Set();
  eachBlock(Array.isArray(doc) ? doc : doc.blocks, (b) => own.add(b.id));
  const base = slug(text) || 'section';
  let id = base;
  for (let n = 2; used.has(id) || own.has(id); n++) id = `${base}-${n}`;
  used.add(id);
  return { type: 'heading', id, level, content: [{ type: 'text', value: text }] };
}

/** --nest: move every heading in `list` down so its shallowest sits one level under `level`, never past 6: [{ input, path, from, want }] for each held at 6. */
function nest(list, level, input, base) {
  const found = [];
  eachBlock(list, (b, p) => void (isHeading(b) && found.push({ b, p, from: levelOf(b) })));
  const by = level + 1 - found.reduce((min, h) => Math.min(min, h.from), 7);
  const held = [];
  for (const { b, p, from } of by > 0 ? found : []) {
    const to = Math.min(from + by, 6);
    if (/^h[1-6]$/.test(b.type)) b.type = `h${to}`;
    else b.level = to;
    if (from + by > 6) held.push({ input, path: base + p.slice('/blocks'.length), from, want: from + by });
  }
  return held;
}

/** An input's name on the title page: its title, else its file name without .json, else its first heading's words, else Part n. */
function partName(file, doc, first, i) {
  const title = !Array.isArray(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
  const name = file === '-' ? '' : path.basename(file).replace(/\.json$/i, '');
  return title || name || (first ? outline([first])[0].text : '') || `Part ${i + 1}`;
}

/**
 * --title-page: an h1 of `title` (its id free of every id and anchor in use) and a list naming each part, linked
 * to the anchor its first heading has in the whole doc, as toc and render --heading-ids give it.
 */
function titlePage(title, parts, blocks, used) {
  // Free of the anchors the doc's headings have too, so no #link merge wrote moves for it.
  const taken = new Set(anchors(outline(blocks)));
  const base = slug(title) || 'contents';
  let id = base;
  for (let n = 2; used.has(id) || taken.has(id); n++) id = `${base}-${n}`;
  used.add(id);
  const h1 = { type: 'heading', id, level: 1, content: [{ type: 'text', value: title }] };
  const all = [h1].concat(blocks);
  const found = [];
  eachBlock(all, (b) => void (isHeading(b) && found.push(b)));
  const ids = anchors(outline(all));
  const anchorOf = new Map(found.map((b, i) => [b, ids[i]]));
  const items = parts.map((p) => [{ type: 'text', value: p.name, ...(p.first ? { marks: [{ type: 'link', href: `#${anchorOf.get(p.first)}` }] } : {}) }]);
  return [h1, { type: 'list', items }];
}

/** The inputs with each folder replaced by its .json files in name order, less split's index.json (named on stderr). */
function expand(args, io) {
  const files = [];
  for (const arg of args) {
    if (arg === '-' || !isFolder(arg)) {
      files.push(arg);
      continue;
    }
    const index = path.join(arg, 'index.json');
    for (const f of jsonFiles(arg)) {
      if (f === index) io.stderr(`${shown(f)}: left out, the index split --index writes\n`);
      else files.push(f);
    }
  }
  return files;
}

export async function run(args, io) {
  const { files: given, opts } = parseArgs(flags, args);
  const files = expand(given, io);
  if (files.length < 2) throw new UsageError(given.some((f) => f !== '-' && isFolder(f)) ? 'merge takes two or more docs; a folder counts each .json in it' : 'merge takes two or more files');
  if (files.filter((f) => f === '-').length > 1) throw new UsageError('stdin (-) can be given once');
  if (files.includes('-') && io.stdinIsTTY) throw new UsageError('pipe a doc to stdin for -');
  if (opts.level !== undefined && !opts.headings) throw new UsageError('--level goes with --headings');
  if (opts.nest && !opts.headings) throw new UsageError('--nest goes with --headings');
  const level = opts.level === undefined ? 2 : /^[1-6]$/.test(opts.level) ? Number(opts.level) : null;
  if (level === null) throw new UsageError('--level takes a whole number from 1 to 6');
  if (opts.depth !== undefined && !opts.toc) throw new UsageError('--depth goes with --toc');
  if (opts.depth !== undefined && !/^[1-6]$/.test(opts.depth)) throw new UsageError('--depth takes a whole number from 1 to 6');
  if (opts.titlePage !== undefined && opts.titlePage.trim() === '') throw new UsageError('--title-page takes a title');
  const output = opts.output === undefined || opts.output === '-' ? null : opts.output;
  if (output !== null && files.some((f) => sameFile(f, output))) throw new UsageError('-o would overwrite an input file');
  const docs = [];
  for (const file of files) {
    const raw = await read(file, io);
    const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
    if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
    if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
    // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
    const lossy = lossyAt(raw.text);
    if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
    docs.push({ ...input, file });
  }
  const used = new Set();
  const renames = [];
  const held = [];
  const blocks = [];
  const parts = [];
  const inputs = opts.keepLinks ? null : targetsOf(docs);
  for (const [i, { name, doc, file }] of docs.entries()) {
    const list = Array.isArray(doc) ? doc : doc.blocks;
    const heading = opts.headings ? titleHeading(file, doc, level, used) : null;
    if (heading) blocks.push(heading);
    if (inputs) inputs[i].top = heading ?? list[0];
    if (heading && opts.nest) for (const h of nest(list, level, name, Array.isArray(doc) ? '' : '/blocks')) held.push(h);
    for (const r of renameClashes(list, used, name, Array.isArray(doc) ? '' : '/blocks')) renames.push(r);
    let first = heading;
    if (!first) eachBlock(list, (b) => void (!first && isHeading(b) && (first = b)));
    parts.push({ name: partName(file, doc, first, i), first });
    for (const b of list) blocks.push(b);
  }
  const relinks = inputs ? relinkInputs(blocks, inputs) : [];
  // The title page and toc come after relinking, so their #anchors are left as written.
  if (opts.titlePage !== undefined) {
    const [h1, list] = titlePage(opts.titlePage.trim(), parts, blocks, used);
    blocks.unshift(h1, list);
  }
  if (opts.toc) {
    // After the title page's list; else toc's own place, after the first top-level heading.
    if (opts.titlePage !== undefined) blocks.splice(2, 0, { type: 'toc' });
    writeToc(blocks, { depth: opts.depth === undefined ? undefined : Number(opts.depth) });
  }
  const first = docs[0].doc;
  const merged = Array.isArray(first) ? { blocks } : { ...first, blocks };
  if (opts.title !== undefined) merged.title = opts.title;
  const text = jsonText(merged);
  if (output === null) io.stdout(text);
  else {
    try {
      fs.writeFileSync(output, text);
    } catch (error) {
      return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
    }
  }
  if (renames.length) io.stderr(renames.map((r) => `${r.input}: ${shown(r.path)}: id ${shown(r.from)} -> ${shown(r.to)}\n`).join(''));
  if (held.length) io.stderr(held.map((h) => `${h.input}: ${shown(h.path)}: heading h${h.from} -> h6, the deepest level, not h${h.want}\n`).join(''));
  if (relinks.length) io.stderr(relinks.map((r) => `${r.input}: ${shown(r.path)}: link ${shown(r.from)} -> ${shown(r.to)}\n`).join(''));
  const dropped = docs.slice(1).flatMap((d) => droppedKeys(merged, d.doc, d.name, !opts.headings && opts.titlePage === undefined && opts.title === undefined));
  if (dropped.length) io.stderr(dropped.join(''));
  return 0;
}

export const readme = `## Merge

\`\`\`console
$ npx portable-doc merge intro.json usage.json -o guide.json
usage.json: /blocks/2/blocks/0: id intro -> intro-2
\`\`\`

Joins chapters kept as separate docs into one: the blocks of each input, in
order, under the first doc's title, \`meta\` and other keys. Each title, key or
\`meta\` key of a later input that the merged doc does not keep is one line on
stderr (\`b.json: meta.lang nb left out; the merged doc keeps en\`), so an
English and a Norwegian doc, or a draft and a published one, never lose the
difference without a word; \`--headings\`, \`--title-page\` and \`--title\` name
no title.
Concatenating by hand gives \`duplicate_block_id\`; here a block id (nested ones too) already
used by an earlier block gets \`-2\`, \`-3\` and so on, and each rename is one
line on stderr, so the merged doc validates when the inputs do. Without
\`-o\` the doc goes to stdout; \`-o\` never overwrites one of the inputs.
Exit 2 for a usage error, bad JSON, a file that is not a doc, or a file that
cannot be written.

A folder stands for every \`.json\` under it, sorted by name, so the parts
\`split -o parts/\` writes join back in order with \`merge parts/ -o guide.json\`;
the \`index.json\` that \`split --index\` writes is left out, with a line on
stderr. Folders and files can be mixed; fewer than two docs in all is a usage
error. \`--title T\` gives the merged doc the title T in place of the first
doc's.

\`--headings\` puts a heading (level 2, or \`--level n\`) above each input's
blocks: its title, else its file name without \`.json\`, so the joined guide
shows where each chapter starts. Its id is a slug of that text, with \`-2\` when
an id is taken. The heading is written with \`content\`, so \`upgrade --check\`
finds no old name in it. \`--nest\` moves each input's own headings down so they
sit under its heading: with the default h2, two guides that each open with an
h1 give an h2 per guide and h3 sections, so \`lint\` finds no heading jump. A
heading never goes past h6; each one held there is one line on stderr.

A link from one input to another (\`./02-setup.json#setup\`), or to its own
\`#name\`, becomes the \`#anchor\` that place has in the merged doc: \`#setup\`,
or \`#setup-2\` when merge renamed it, so the parts \`split\` wrote link each
other again once joined. A bare file link goes to that input's \`--headings\`
heading, else its first block. Each is one line on stderr (\`link <old> ->
<new>\`); \`--keep-links\` leaves every address as it was.

\`--title-page T\` starts the merged doc with an h1 of T and a list naming
each input (its title, else its file name), each a link to that input's
first heading: its \`--headings\` heading, else its own first one, so a
handbook made of several docs opens with its parts. \`--toc\` puts a \`toc\`
block after that list, else after the first top-level heading, filled as
\`portable-doc toc\` fills it, so \`toc --check\` finds it up to date;
\`--depth n\` sets its depth. With \`--headings\` the toc lists each input's
heading with its sections under it.`;
