// SPDX-License-Identifier: Apache-2.0
// `portable-doc render`: print a doc as html, markdown or text.

import fs from 'node:fs';
import path from 'node:path';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { UsageError, closest, errorLine, isRenderable, load, moreLine, parseArgs, renderHtml, sameFile, standalonePage, stylesheet, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { isHeading, levelOf } from './outline.js';

export const order = 3;
export const synopsis = '[file]';
export const summary = 'print a doc as html, markdown or text';
export const usage = `Usage: portable-doc render [file] [--format html|markdown|text] [--standalone] [--heading-ids] [--width n] [--section name] [--round-trip] [-o out] [--force]

  --format <f>          html, markdown (the default) or text
  --standalone          with --format html: one whole page, title and stylesheet inline, that opens
                        offline in any browser, light or dark
  --heading-ids         with --format html: each heading gets an id anchor, so #install links work
  --width <n>           with --format text: wrap lines at n cells, 20 to 1000
  --section <name>      only the top-level heading whose id, or slug of its text, is name, and the
                        blocks after it up to the next heading of its level or higher
  --round-trip          markdown that import reads back as the same blocks; lists any it cannot keep
                        and says how many it kept
  -o, --output <file>   write there instead of stdout ("-" is stdout); never the input file
  --force               render a doc that fails validation
Exit: 0 rendered, 1 the doc is invalid (without --force), 2 usage error, unreadable file, bad JSON,
html asked for before @portable-doc/react is built, no such --section, or an output that cannot be
written, 3 rendered with --round-trip but some blocks not kept (listed on stderr).`;

const flags = { '--format': 'format=', '--standalone': 'standalone', '--heading-ids': 'headingIds', '--width': 'width=', '--section': 'section=', '--round-trip': 'roundTrip', '--output': 'output=', '-o': 'output=', '--force': 'force' };
const FORMATS = ['html', 'markdown', 'text'];

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('render takes one file');
  const format = opts.format ?? 'markdown';
  if (!FORMATS.includes(format)) throw new UsageError(`--format must be html, markdown or text, not "${shown(format)}"`);
  if (opts.standalone && format !== 'html') throw new UsageError('--standalone is for --format html');
  if (opts.headingIds && format !== 'html') throw new UsageError('--heading-ids is for --format html');
  if (opts.width !== undefined && format !== 'text') throw new UsageError('--width is for --format text');
  const width = opts.width === undefined ? undefined : Number(opts.width);
  if (width !== undefined && (!/^\d+$/.test(opts.width) || width < 20 || width > 1000)) throw new UsageError(`--width must be a whole number from 20 to 1000, not "${shown(opts.width)}"`);
  if (opts.roundTrip && format !== 'markdown') throw new UsageError('--round-trip is for --format markdown');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const output = opts.output === '-' ? undefined : opts.output;
  if (output !== undefined && sameFile(files[0] ?? '-', output)) throw new UsageError('-o would overwrite the input file');
  const input = await load(files[0] ?? '-', io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  const result = validate(input.doc);
  if (!result.ok) {
    io.stderr(result.errors.map((e) => `${errorLine(input.name, e)}\n`).join('') + moreLine(input.name, result.more));
    if (!opts.force) return io.stderr(`${input.name}: not rendered, the doc is invalid (--force renders it anyway)\n`), 1;
  }
  let doc = input.doc;
  if (opts.section !== undefined) {
    const cut = sectionOf(doc, opts.section);
    if (cut.names) {
      const near = closest(opts.section, cut.names);
      const hint = near !== undefined ? `Did you mean ${near}?` : cut.names.length ? `Sections: ${cut.names.map(shown).join(', ')}` : 'The doc has no top-level headings.';
      return io.stderr(`${input.name}: no section "${shown(opts.section)}"\n${hint}\n`), 2;
    }
    doc = cut.doc;
  }
  let out;
  let lost = null;
  if (format === 'html') {
    const r = await renderHtml(isRenderable(doc) ? doc : [], { headingIds: Boolean(opts.headingIds) });
    if (r.missing) return io.stderr(`portable-doc render: ${r.missing}\n`), 2;
    out = r.html;
    if (opts.standalone) {
      const css = stylesheet();
      if (css === null) return io.stderr('portable-doc render: html needs @portable-doc/react built; run "npm run react:build" in the repo\n'), 2;
      out = standalonePage({ title: titleOf(input.doc, files[0]), css, body: out });
    }
  } else if (opts.roundTrip) ({ markdown: out, lost } = toMarkdown(doc, { mode: 'round-trip' }));
  else out = format === 'markdown' ? toMarkdown(doc) : toPlainText(doc, width === undefined ? undefined : { width });
  // Round-trip mode always reports: each block it could not keep, then how many it kept; the exit says so too.
  const done = () => (lost === null ? 0 : (io.stderr(`${lost.map((l) => `${lostLine(input.name, l)}\n`).join('')}${keptLine(input.name, doc, lost)}\n`), lost.length ? 3 : 0));
  if (output === undefined) return io.stdout(out), done();
  try {
    fs.writeFileSync(output, out);
  } catch (error) {
    return io.stderr(`${shown(output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  return done();
}

// A heading's slug as --heading-ids makes it: letters and digits of any script, lowercased, each other run one -.
const slugOf = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'section';

/** The doc cut to the top-level heading named `name` (its id, else its text's slug, -2, -3 when repeated) and the blocks after it up to the next heading of its level or higher: { doc }, or { names } of every section when none is called that. */
function sectionOf(doc, name) {
  const blocks = Array.isArray(doc) ? doc : doc !== null && typeof doc === 'object' && Array.isArray(doc.blocks) ? doc.blocks : [];
  const isTop = (b) => b !== null && typeof b === 'object' && typeof b.type === 'string' && isHeading(b);
  const names = [];
  const seen = new Set();
  let start = -1;
  blocks.forEach((b, i) => {
    if (!isTop(b)) return;
    const own = typeof b.id === 'string' ? b.id.trim() : '';
    const base = own || slugOf(toPlainText([b]).trim());
    let slug = base;
    for (let n = 2; seen.has(slug); n++) slug = `${base}-${n}`;
    seen.add(slug);
    names.push(slug);
    if (start < 0 && (slug === name || own === name)) start = i;
  });
  if (start < 0) return { names };
  const level = levelOf(blocks[start]);
  let end = start + 1;
  while (end < blocks.length && !(isTop(blocks[end]) && levelOf(blocks[end]) <= level)) end++;
  const cut = blocks.slice(start, end);
  return { doc: Array.isArray(doc) ? cut : { ...doc, blocks: cut } };
}

// The page's title: the doc's own title when it has one, else its file name, else a plain word for stdin.
const titleOf = (doc, file) => {
  const title = doc !== null && typeof doc === 'object' && !Array.isArray(doc) && typeof doc.title === 'string' ? doc.title.trim() : '';
  return title || (file && file !== '-' ? path.basename(file) : 'Portable Doc');
};

const REASONS = {
  type: 'a portabledoc fence may not hold its type, or a block in it',
  address: 'it holds an address import does not allow',
  invalid: 'it does not validate',
  depth: 'it nests too deep',
  id: 'an earlier fence uses its id',
  count: 'a fence holds 1 to 50 blocks',
  changed: 'its fence reads back different',
  neighbours: 'the blocks around it change how it reads',
  'not-a-block': 'it is not a block',
  front_matter: 'front matter holds only a string with no line break, under a key import reads back',
  old_name_dropped: 'it holds a field under its old name and its current name, with different values',
};
const keptLine = (name, doc, lost) => {
  const total = (Array.isArray(doc) ? doc : doc !== null && typeof doc === 'object' && Array.isArray(doc.blocks) ? doc.blocks : []).length;
  // A block lost inside a kept callout's body is listed too, under the callout's path; it counts apart.
  // A title or meta value left out of the front matter is listed too, and counts as no block.
  const blocks = lost.filter((l) => l.path.startsWith('/blocks/'));
  const nested = blocks.filter((l) => !/^\/blocks\/\d+$/.test(l.path)).length;
  const of = `${total - (blocks.length - nested)} of ${total} block${total === 1 ? '' : 's'}`;
  const inside = nested ? `, ${nested} block${nested === 1 ? '' : 's'} inside them not kept` : '';
  return lost.length ? `${name}: kept ${of}${inside}` : `${name}: kept every block, ${of}`;
};
const lostLine = (name, l) =>
  `${name}: ${l.path}${l.type === null ? '' : ` ${shown(l.type)}`}${l.id === null ? '' : ` id ${shown(l.id)}`}: not kept, ${l.reason === 'front_matter' ? 'left out' : 'written readably'}: ${REASONS[l.reason] ?? l.reason}${l.fix ? `: ${shown(l.fix)}` : ''}`;

export const readme = `## Render

\`\`\`console
$ npx portable-doc render notes.json --format markdown -o notes.md
$ cat notes.json | npx portable-doc render --format text
\`\`\`

- \`--format markdown\` (the default) and \`--format text\` use \`@portable-doc/text\`.
- \`--format html\` prints the React renderer's markup inside
  \`<div class="bp-paper-surface">\`, with field and embed blocks on. Style it
  with \`@portable-doc/react/paper-surface.css\`. It loads the built package, so
  run \`npm run react:build\` once first; without it, or without \`react\`
  installed, the command exits 2 and says what to run.
- \`--format html --standalone\` writes one whole page instead: a doctype, a
  \`<title>\` from the doc's \`title\` or else its file name, and
  \`paper-surface.css\` inline, light or dark as the reader's system asks. It
  opens offline in any browser:
  \`npx portable-doc render notes.json --format html --standalone -o notes.html\`.
  With any other format it is a usage error (exit 2).
- \`--format html --heading-ids\` (with or without \`--standalone\`) gives each
  heading an \`id\`: its own \`id\`, else a slug of its text, made unique with
  \`-2\`, \`-3\`, so a link to \`#install\` lands on the Install heading.
- \`--format text --width 72\` wraps the plain text at 72 cells; the width is a
  whole number from 20 to 1000. Either flag with another format is a usage
  error (exit 2), as is a width outside that range.
- \`--round-trip\` writes Markdown that \`import\` reads back as the same blocks,
  for each block import accepts (the types are listed in the text package's
  README). Each block it cannot keep that way is written readably and listed on
  stderr with its path, type, id and reason, and the exit is then 3. stderr ends
  with \`kept N of M blocks\`, or \`kept every block, M of M blocks\`. Blocks
  lost inside a kept callout's body add \`, K blocks inside them not kept\`. No
  flag hides it.
  The doc's title and meta, when strings, open the Markdown as front matter
  (\`---\` lines), so \`import\` gives them back; one that cannot be written so is
  left out and listed on stderr under its path (\`/title\`, \`/meta/<key>\`).
- \`--section install\` renders only the top-level heading whose \`id\`, or
  slug of its text as \`--heading-ids\` makes it, is \`install\`, and the blocks
  after it up to the next heading of its level or higher, in any format and with
  \`-o\` and \`--round-trip\`. An unknown section exits 2 and names the closest
  one, or lists them all.
- \`-o -\` writes to stdout. \`-o\` never replaces the input file, by any path,
  symlink or hard link to it.
- An invalid doc is not rendered: its errors go to stderr and the exit is 1.
  \`--force\` renders it anyway, after printing the errors.`;
