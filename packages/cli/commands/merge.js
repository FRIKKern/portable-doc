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
import { UsageError, isRenderable, jsonText, number, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { slug } from './ids.js';
import { eachBlock, outline } from './outline.js';
import { renameClashes } from '../move-section-core.js';
import { backHref, isOutput, topicFile, topicParts, topicTags } from '../merge-topics.js';

export { renameClashes };
import { writeToc } from './toc.js';

export const order = 9.8;
export const synopsis = '<file> <file>... [-o file] [--by-tag tag] [--all-tags]';
export const summary = 'join docs into one, renaming block ids that would clash';
export const usage = `Usage: portable-doc merge <file|folder>... [-o file] [--title t] [--headings [--level n] [--nest]]
       [--title-page t] [--toc [--depth n]] [--keep-links]
       [--by-tag tag] [--all-tags] [--sections] [--by-date]

Writes one doc whose blocks are each input's blocks in order; the first doc's title, meta and
other keys are kept; each key or meta key of a later input left out is one line on stderr
(<file>: meta.lang nb left out; the merged doc keeps en; no title line with --headings,
--title-page or --title).
A folder gives every .json under it, sorted by name, leaving out the
index.json split --index writes (one line on stderr). A block id (nested ones too) already used by an earlier block gets -2, -3,
and so on; each rename is one line on stderr: <file>: <path>: id <old> -> <new>. A link from one input
to another (b.json, b.json#setup) or to its own #name becomes that place's #anchor in the merged doc
(a bare file: its --headings heading, else its first block); any other relative image or file link is
rewritten to name the same file from the -o file's folder. Left as written: all on stdout (/dev/stdout
too) or from stdin, one holding a {{name}} from vars, one that names no file beside its input but does
in the -o folder; meta.image and meta.cover too. One line each: <file>: <path>: link <old> -> <new>.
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
  --by-tag <tag>        a topic doc: each input doc whose meta.tags hold the tag, in the given order,
                        under a heading linking back to its file (as --headings writes it), after
                        a paragraph naming the tag and the number of parts; titled the tag (or
                        --title); the -o file, or anything under the -o folder, is never read
  --all-tags            a topic doc for every tag, each written to <tag>.json in the -o folder
                        (default topics), a nested tag in a folder of its own; one line each on stdout
  --sections            with --by-tag or --all-tags, also each top-level section whose heading
                        holds the #tag, from docs not taken whole, joined under one heading a doc
  --by-date             with --by-tag or --all-tags, the parts oldest first by meta.date or
                        meta.published; undated ones last
Exit: 0 written, 1 no input doc carries the --by-tag tag, 2 usage error (fewer than two docs, or
none with --by-tag or --all-tags, -o naming an input, --level or --depth not 1 to 6, --level
or --nest without --headings, --depth without --toc, an empty --title-page),
unreadable file, bad JSON, not a doc, a doc whose repeated key or inexact number a rewrite would
change, or a file that cannot be written (nothing is written).`;

export const flags = { '--output': 'output=', '-o': 'output=', '--headings': 'headings', '--level': 'level=', '--nest': 'nest', '--title': 'title=', '--keep-links': 'keepLinks', '--title-page': 'titlePage=', '--toc': 'toc', '--depth': 'depth=', '--by-tag': 'byTag=', '--all-tags': 'allTags', '--sections': 'sections', '--by-date': 'byDate' };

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

/** Each input read as a doc, [{ name, doc, file }], or the exit code after a line on stderr. */
async function readDocs(files, io) {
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
  return docs;
}

// The names of this run's own open files, which a shell may lead to a plain file (> guide.json).
const STREAM = /^\/(?:dev\/(?:stdout|stderr|fd\/\d+)|proc\/self\/fd\/\d+)$/;
/** The file whose folder the addresses in `output` are read from: `output`, or null for the screen, a pipe or a device. */
function placeOf(output) {
  if (output === null || STREAM.test(path.resolve(output))) return null;
  try {
    const at = fs.statSync(output, { throwIfNoEntry: false });
    return at && !at.isFile() ? null : output;
  } catch {
    return output; // cannot be written either, and the write says why
  }
}

/** `docs` joined in order, each block id free, each link between them relinked, each other relative address written for `output` (null: stdout) in a run that writes `made`: { blocks, parts, renames, held, relinks, used }. */
function join(docs, opts, level, output, made) {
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
  const relinks = inputs ? relinkInputs(blocks, inputs, output, made) : [];
  return { blocks, parts, renames, held, relinks, used };
}

/** --by-tag and --all-tags: one topic doc per tag, from the parts topicParts finds, joined as merge joins docs. */
export function topicDoc(docs, tag, opts, { level, depth, output, made }) {
  const parts = topicParts(docs, tag, { withSections: opts.sections, byDate: opts.byDate });
  if (!parts.length) return null;
  const joined = join(parts, { ...opts, headings: true }, level, output, made);
  // Each part's heading links back to the doc it came from.
  for (const [i, p] of joined.parts.entries()) if (p.first) p.first.content[0].marks = [{ type: 'link', href: backHref(output, parts[i].file) }];
  const blocks = joined.blocks;
  const n = parts.length;
  blocks.unshift({ type: 'paragraph', content: [{ type: 'text', value: `Everything tagged #${tag}: ${n} ${n === 1 ? 'part' : 'parts'}.` }] });
  if (opts.toc) {
    blocks.splice(1, 0, { type: 'toc' });
    writeToc(blocks, { depth });
  }
  return { doc: { title: opts.title ?? tag, blocks }, ...joined };
}

/** Write the topic doc of --by-tag, or each one --all-tags finds; the exit code. */
function writeTopics(docs, opts, { level, depth, output }, io) {
  const tags = opts.allTags ? topicTags(docs, opts.sections) : [opts.byTag];
  // Every page is named first, so a link from one to another of this run is known as such.
  const taken = new Set();
  const outs = tags.map((tag) => (opts.allTags ? topicFile(output, tag, taken) : output));
  const made = new Set(outs.filter((out) => out !== null).map((out) => path.resolve(out)));
  let code = 0;
  for (const [i, tag] of tags.entries()) {
    const out = outs[i];
    const topic = topicDoc(docs, tag, opts, { level, depth, output: placeOf(out), made });
    if (topic === null) return io.stderr(`no input doc carries the tag ${shown(tag)}${opts.sections ? '' : ' in meta.tags; --sections reads #tag headings too'}\n`), 1;
    const text = jsonText(topic.doc);
    if (out === null) io.stdout(text);
    else {
      try {
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, text);
      } catch (error) {
        io.stderr(`${shown(out)}: cannot write: ${writeWords(error)}\n`);
        code = 2;
        continue;
      }
    }
    if (opts.allTags) io.stdout(`${shown(out)}: ${topic.parts.length} ${topic.parts.length === 1 ? 'part' : 'parts'} tagged ${shown(tag)}\n`);
    if (topic.renames.length) io.stderr(topic.renames.map((r) => `${r.input}: ${shown(r.path)}: id ${shown(r.from)} -> ${shown(r.to)}\n`).join(''));
    if (topic.relinks.length) io.stderr(topic.relinks.map((r) => `${r.input}: ${shown(r.path)}: link ${shown(r.from)} -> ${shown(r.to)}\n`).join(''));
  }
  return code;
}

export async function run(args, io) {
  const { files: given, opts } = parseArgs(flags, args);
  const topics = opts.byTag !== undefined || Boolean(opts.allTags);
  if (opts.byTag !== undefined && opts.allTags) throw new UsageError('--by-tag and --all-tags cannot go together');
  if (!topics && (opts.sections || opts.byDate)) throw new UsageError(`${opts.sections ? '--sections' : '--by-date'} goes with --by-tag or --all-tags`);
  if (opts.byTag !== undefined && (opts.byTag.trim() === '' || opts.byTag.startsWith('#'))) throw new UsageError('--by-tag takes a tag, without its #');
  if (topics && opts.titlePage !== undefined) throw new UsageError('--title-page does not go with --by-tag or --all-tags');
  if (opts.allTags && opts.title !== undefined) throw new UsageError('--all-tags titles each topic doc with its tag; --title goes with --by-tag');
  if (opts.allTags && opts.output === '-') throw new UsageError('--all-tags writes a folder; -o names it');
  if (topics && given.includes('-')) throw new UsageError('--by-tag and --all-tags read files and folders, not stdin');
  // A topic doc is never read back in as one of its own parts.
  const out = opts.allTags ? (opts.output ?? 'topics') : opts.output;
  const files = expand(given, io).filter((f) => !topics || out === undefined || out === '-' || !isOutput(f, out));
  if (topics && !files.length) throw new UsageError('give a file or folder holding tagged docs');
  if (!topics && files.length < 2) throw new UsageError(given.some((f) => f !== '-' && isFolder(f)) ? 'merge takes two or more docs; a folder counts each .json in it' : 'merge takes two or more files');
  if (files.filter((f) => f === '-').length > 1) throw new UsageError('stdin (-) can be given once');
  if (files.includes('-') && io.stdinIsTTY) throw new UsageError('pipe a doc to stdin for -');
  if (opts.level !== undefined && !opts.headings && !topics) throw new UsageError('--level goes with --headings');
  if (opts.nest && !opts.headings && !topics) throw new UsageError('--nest goes with --headings');
  const level = number('--level', opts.level, { max: 6, fallback: 2 });
  if (opts.depth !== undefined && !opts.toc) throw new UsageError('--depth goes with --toc');
  const depth = number('--depth', opts.depth, { max: 6 });
  if (opts.titlePage !== undefined && opts.titlePage.trim() === '') throw new UsageError('--title-page takes a title');
  const output = out === undefined || out === '-' ? null : out;
  if (output !== null && files.some((f) => sameFile(f, output))) throw new UsageError('-o would overwrite an input file');
  const docs = await readDocs(files, io);
  if (typeof docs === 'number') return docs;
  if (topics) return writeTopics(docs, opts, { level, depth, output }, io);
  const { blocks, parts, renames, held, relinks, used } = join(docs, opts, level, placeOf(output));
  // The title page and toc come after relinking, so their #anchors are left as written.
  if (opts.titlePage !== undefined) {
    const [h1, list] = titlePage(opts.titlePage.trim(), parts, blocks, used);
    blocks.unshift(h1, list);
  }
  if (opts.toc) {
    // After the title page's list; else toc's own place, after the first top-level heading.
    if (opts.titlePage !== undefined) blocks.splice(2, 0, { type: 'toc' });
    writeToc(blocks, { depth });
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
heading, else its first block. Any other relative image or file link in the
blocks is rewritten to name the same file from the \`-o\` file's folder, so
\`./img/a.png\` in \`a/x.json\` and in \`b/y.json\` become \`./a/img/a.png\` and
\`./b/img/a.png\`; topic pages do the same. One that holds a \`{{name}}\` from
\`vars\`, or that names no file beside its input but does in the \`-o\` folder,
stays as written, and so do all on stdout or from stdin. \`meta.image\` and
\`meta.cover\` are not rewritten.
Each is one line on stderr (\`link <old> ->
<new>\`); \`--keep-links\` leaves every address as it was.

\`--title-page T\` starts the merged doc with an h1 of T and a list naming
each input (its title, else its file name), each a link to that input's
first heading: its \`--headings\` heading, else its own first one, so a
handbook made of several docs opens with its parts. \`--toc\` puts a \`toc\`
block after that list, else after the first top-level heading, filled as
\`portable-doc toc\` fills it, so \`toc --check\` finds it up to date;
\`--depth n\` sets its depth. With \`--headings\` the toc lists each input's
heading with its sections under it.

\`--by-tag billing\` builds one topic page from a folder: every doc whose
\`meta.tags\` hold \`billing\`, in the folder's order (\`--by-date\`: oldest
\`meta.date\` first), each under a heading that links back to its file, after
a paragraph naming the tag and the number of parts. \`--sections\` adds each
top-level section whose heading holds \`#billing\` from the other docs. Ids and
links are joined as above, and \`--toc\` puts a contents block after the
opening paragraph. \`--all-tags\` writes such a page for every tag, to
\`topics/<tag>.json\` (or the \`-o\` folder); the page or folder written is
never read as a part. Exit 1 when no doc carries the \`--by-tag\` tag.`;
