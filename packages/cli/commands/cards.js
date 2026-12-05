// SPDX-License-Identifier: Apache-2.0
// `portable-doc cards`: write or refresh a folder's landing cards, one card per doc and per subfolder.

import fs from 'node:fs';
import path from 'node:path';
import { toExcerpt } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { isFolder } from '../check.js';
import { lossyAt } from '../json.js';
import { UsageError, errorLine, isRenderable, jsonText, moreLine, number, parseArgs, parseDoc, readWords, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { titleOf } from './feed.js';

export const order = 7.105;
export const synopsis = '<folder> [-o file] [--depth N] [--sort <by>] [--check]';
export const summary = 'write or refresh a landing cards block for a folder: one card per doc and subfolder, linking to it';
export const usage = `Usage: portable-doc cards <folder> [-o file] [--depth N] [--sort title|order] [--check]

Writes one card per doc and per subfolder of the folder into a cards block of the landing doc
(index.json in the folder, made with the folder's name as its title when missing). Each card has
the doc's title, its meta.summary or else its first 25 words, its meta.image when set, and a link
to it; a subfolder's card takes its index.json's title, else the folder's name. A doc with
meta.draft true is left out. The block is marked generated (meta.generated on the block), so a
refresh replaces only it and keeps every other block of the doc.
  -o, --output <file>   the landing doc to write (index.json in the folder when not given)
  --depth N             list docs N folders down, 1 to 10 (1 when not given); folders at the last
                        level get one card each
  --sort title|order    order the cards by title, or by meta.order then path (the default)
  --check               write nothing; exit 1 when the cards block is missing or out of date, for CI
Exit: 0 written or up to date, 1 out of date (--check) or the changed doc does not validate,
2 usage error, unreadable file or folder, bad JSON, not a doc, or a file that cannot be written.`;

export const flags = { '--output': 'output=', '-o': 'output=', '--depth': 'depth=', '--sort': 'sort=', '--check': 'check' };

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const metaOf = (doc) => (isMap(doc) && isMap(doc.meta) ? doc.meta : {});
const posix = (p) => p.split(path.sep).join('/');
/** `target` as a link from a doc in `from`: ./a.json or ../a.json, / separated. */
const linkTo = (from, target) => {
  const rel = posix(path.relative(from, target));
  return rel.startsWith('../') ? rel : `./${rel}`;
};
const ADDRESS = /^(?:[a-z][a-z0-9+.-]*:|\/|#)/i;

/** One card for `doc` at `file`: { title, text, href, image? }, its image moved to read from `from`. */
function cardOf(doc, file, from, href, title) {
  const meta = metaOf(doc);
  const item = { title, text: str(meta.summary) ?? toExcerpt(doc, { words: 25 }), href };
  const image = str(meta.image);
  if (image) item.image = ADDRESS.test(image) ? image : linkTo(from, path.resolve(path.dirname(file), image));
  return { item, order: typeof meta.order === 'number' && Number.isFinite(meta.order) ? meta.order : Infinity };
}

/** Read `file` as a doc: { doc } or { failure } as a line naming it. */
function readDoc(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { failure: `${shown(file)}: ${readWords(error)}` };
  }
  const input = parseDoc(file, text);
  if (input.failure) return { failure: `${shown(file)}: ${input.failure.message}` };
  if (!isRenderable(input.doc)) return { failure: `${shown(file)}: not a doc: a blocks array or { "blocks": [...] }` };
  return { doc: input.doc, text };
}

const entriesOf = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith('.') && e.name !== 'node_modules').sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
const isDocName = (name) => name.endsWith('.json') && name !== 'portable-doc.json';

/** The docs and folders under `dir`, `left` levels down, into `out` ({ found, failed }) for cardsOf; the landing doc `output` is never one. */
function collect(dir, left, output, out) {
  let entries;
  try {
    entries = entriesOf(dir);
  } catch (error) {
    return void out.failed.push(`${shown(dir)}: cannot read the folder: ${readWords(error)}`);
  }
  for (const e of entries) {
    const at = path.join(dir, e.name);
    if (e.isDirectory() && left > 1) collect(at, left - 1, output, out);
    else if (e.isDirectory()) {
      const index = path.join(at, 'index.json');
      if (fs.existsSync(index) && !sameFile(index, output)) {
        const read = readDoc(index);
        if (read.failure) out.failed.push(read.failure);
        else out.found.push({ doc: read.doc, file: index, name: at });
      } else {
        let docs = [];
        try {
          docs = entriesOf(at).filter((d) => d.isFile() && isDocName(d.name) && !sameFile(path.join(at, d.name), output));
        } catch {}
        if (docs.length) out.found.push({ folder: at });
      }
    } else if (e.isFile() && isDocName(e.name) && !sameFile(at, output)) {
      const read = readDoc(at);
      if (read.failure) out.failed.push(read.failure);
      else out.found.push({ doc: read.doc, file: at });
    }
  }
}

export const SORTS = {
  order: (a, b) => a.order - b.order || (a.item.href < b.item.href ? -1 : a.item.href > b.item.href ? 1 : 0),
  title: (a, b) => a.item.title.localeCompare(b.item.title, 'en') || (a.item.href < b.item.href ? -1 : 1),
};

/**
 * The cards of a landing doc in the folder `from`, sorted by `sort`, drafts left out. Each of `found` is
 * { doc, file, name? } (the doc at `file`, `name` the path its title falls back to) or { folder } (a folder with no index.json).
 * The command and the MCP cards tool both build their cards here.
 */
export function cardsOf(found, from, sort = 'order') {
  const cards = [];
  for (const f of found) {
    if (f.folder) cards.push({ item: { title: path.basename(f.folder), text: '', href: `${linkTo(from, f.folder)}/` }, order: Infinity });
    else if (metaOf(f.doc).draft !== true) cards.push(cardOf(f.doc, f.file, from, linkTo(from, f.file), titleOf(f.doc, f.name ?? f.file)));
  }
  return cards.sort(SORTS[sort]).map((c) => c.item);
}

/** The cards of `folder` for the landing doc `output`, sorted: { items, failed }. */
export function folderCards(folder, output, { depth = 1, sort = 'order' } = {}) {
  const out = { found: [], failed: [] };
  collect(folder, depth, output, out);
  return { items: cardsOf(out.found, path.dirname(output), sort), failed: out.failed };
}

/** The generated cards block among `blocks` (top level): its index, or -1. */
export const generatedAt = (blocks) => blocks.findIndex((b) => isMap(b) && b.type === 'cards' && isMap(b.meta) && b.meta.generated === true);

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('give one folder of docs');
  if (files[0] === '-') throw new UsageError('cards reads a folder, not stdin');
  const depth = number('--depth', opts.depth, { max: 10, fallback: 1 });
  const sort = opts.sort ?? 'order';
  if (!Object.hasOwn(SORTS, sort)) throw new UsageError(`--sort takes title or order, not ${shown(sort)}`);
  if (opts.output === '-') throw new UsageError('-o names the landing doc to write, not stdout');
  const folder = files[0];
  if (!isFolder(folder)) throw new UsageError(`${shown(folder)} is not a folder; cards reads a folder of docs`);
  const output = opts.output ?? path.join(folder, 'index.json');
  const { items, failed } = folderCards(folder, output, { depth, sort });
  if (failed.length) return io.stderr(failed.map((line) => `${line}\n`).join('')), 2;
  let doc;
  let text = null;
  if (fs.existsSync(output)) {
    const read = readDoc(output);
    if (read.failure) return io.stderr(`${read.failure}\n`), 2;
    ({ doc, text } = read);
    const lossy = lossyAt(text);
    if (lossy) return io.stderr(`${shown(output)}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
  } else {
    const title = path.basename(path.resolve(folder));
    doc = { title, blocks: [{ type: 'heading', level: 1, text: title }] };
  }
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const at = generatedAt(blocks);
  const changed = at === -1 || JSON.stringify(blocks[at].items) !== JSON.stringify(items);
  if (at === -1) blocks.push({ type: 'cards', meta: { generated: true }, items });
  else blocks[at].items = items;
  const where = `${shown(output)}: ${items.length} ${items.length === 1 ? 'card' : 'cards'}`;
  if (opts.check) return changed ? (io.stdout(`${shown(output)}: cards out of date; run portable-doc cards ${shown(folder)}\n`), 1) : (io.stdout(`${where}, up to date\n`), 0);
  if (!changed) return io.stdout(`${where}, up to date\n`), 0;
  const result = validate(doc);
  if (!result.ok) {
    io.stderr(result.errors.map((e) => `${errorLine(shown(output), e)}\n`).join('') + moreLine(shown(output), result.more));
    return io.stderr(`${shown(output)}: not changed, the doc would not validate\n`), 1;
  }
  try {
    fs.writeFileSync(output, jsonText(doc));
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stdout(`${where}, written\n`);
  return 0;
}

export const readme = `## Cards

\`\`\`console
$ npx portable-doc cards docs
docs/index.json: 2 cards, written
$ npx portable-doc cards docs --check
docs/index.json: 2 cards, up to date
\`\`\`

A landing page of cards for a folder, kept in step with it. Each doc in the
folder and each subfolder gets one card in a \`cards\` block of the landing
doc (\`index.json\` in the folder, or \`-o\`): the doc's title, its
\`meta.summary\` or else its first 25 words as \`excerpt\` gives them, its
\`meta.image\` when set, and a relative link to it. A subfolder's card takes
the title of its \`index.json\`, else the folder's name. Docs with
\`meta.draft\` true are left out. A missing landing doc is made, titled with
the folder's name. The block carries \`meta.generated\`, so a refresh replaces
only it: the rest of the doc, written by hand, is kept. \`--depth N\` lists
docs N folders down; \`--sort title\` orders the cards by title, else they
follow \`meta.order\`, then the path. \`--check\` writes nothing and exits 1
when the block is missing or out of date, for CI.`;
