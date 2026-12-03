// SPDX-License-Identifier: Apache-2.0
// `portable-doc split`: cut a doc at each top-level heading of one level, one doc per part, into a folder.

import fs from 'node:fs';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { isFolder } from '../check.js';
import { minutes, stats } from '../doc-stats.js';
import { lossyAt } from '../json.js';
import { parts, sizedParts } from '../section-stats.js';
import { UsageError, isRenderable, jsonText, parseArgs, parseDoc, read, sameFile, writeWords } from '../shared.js';
import { indexDoc } from '../split-index.js';
import { relinkParts } from '../split-links.js';
import { shown } from '../words.js';
import { slug } from './ids.js';

export const order = 9.7;
export const synopsis = '[file] -o <folder> [--level n] [--max-words n]';
export const summary = 'write one doc per top-level heading into a folder';
export const usage = `Usage: portable-doc split [file] -o <folder> [--level n] [--max-words n] [--max-minutes n] [--index] [--keep-links] [--force] [--dry-run [--json]]

Cuts the doc's top-level blocks at each heading of the level and writes one doc per part, named
NN-<slug of the heading>.json; blocks before the first heading go to 00-intro.json. Each part keeps
the doc's other keys, and its title is the doc's title and the heading's text. One line per file.
A #link whose heading or block went to another part becomes ./NN-<slug>.json#<its anchor there>, and
one whose anchor changes in its own part follows it; one line each on stderr: <part>: <path>: link
<old> -> <new>.
  -o, --output <folder>   the folder to write into, created if missing
  --level <n>             the heading level to cut at, 1 to 6 (default 2)
  --max-words <n>         group the sections at the level into parts of at most n words each, as
                          stats --sections counts them: consecutive sections share a part while they
                          fit, one over it is cut at its subheadings, one with none is kept whole and
                          named on stderr: warning: <heading>: <n> words (<n> min), over the budget
  --max-minutes <n>       the same budget in reading minutes, at 230 words a minute
  --index                 also write index.json: the doc's title and a list linking each part
  --keep-links            leave every address as it was
  --force                 replace files that are already there
  --dry-run               list the files it would write, with blocks and words, and count the links
                          it would move; write nothing
  --json                  with --dry-run, print [{ file, blocks, words, exists }]
Exit: 0 written or listed, 2 usage error, unreadable file, bad JSON, not a doc, a doc with no
blocks, a file already there (without --force or --dry-run; nothing is written), a file that cannot
be written, or a doc whose repeated key or inexact number a rewrite would change (nothing is
written).`;

export const flags = { '--output': 'output=', '-o': 'output=', '--level': 'level=', '--max-words': 'maxWords=', '--max-minutes': 'maxMinutes=', '--force': 'force', '--index': 'index', '--keep-links': 'keepLinks', '--dry-run': 'dryRun', '--json': 'json' };

// The cut lives in section-stats.js, with no file access, so the playground bundles the same code.
export { parts };

/**
 * The files a split of `doc` ({ title?, ...rest, blocks }) at `level` writes into `folder`, in order:
 * [{ file, words, doc }], file NN-<slug>.json (00-intro.json for blocks before the first heading).
 */
export function partFiles(doc, level, folder, cut = parts(doc.blocks, level)) {
  const { title, blocks, ...rest } = doc;
  const sections = cut.filter((p) => p.heading).length;
  const width = Math.max(2, String(sections).length);
  let n = 0;
  return cut.map((p) => {
    const text = p.heading ? toPlainText([p.heading]).trim() : '';
    const name = p.heading ? `${String(++n).padStart(width, '0')}-${slug(text) || 'part'}.json` : `${'0'.repeat(width)}-intro.json`;
    const titled = [typeof title === 'string' ? title.trim() : '', text].filter(Boolean).join(' — ');
    return { file: path.join(folder, name), words: text || 'Introduction', doc: { ...(titled ? { title: titled } : {}), ...rest, blocks: p.blocks } };
  });
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('split takes one file');
  if (opts.output === undefined || opts.output === '-') throw new UsageError('split needs -o naming a folder');
  const level = opts.level === undefined ? 2 : /^[1-6]$/.test(opts.level) ? Number(opts.level) : null;
  if (level === null) throw new UsageError('--level takes a whole number from 1 to 6');
  const budget = (flag, v) => {
    if (v !== undefined && !/^[1-9][0-9]{0,8}$/.test(v)) throw new UsageError(`${flag} takes a whole number above 0`);
    return v === undefined ? null : Number(v);
  };
  const maxWords = budget('--max-words', opts.maxWords);
  const maxMinutes = budget('--max-minutes', opts.maxMinutes);
  if (opts.json && !opts.dryRun) throw new UsageError('--json goes with --dry-run');
  if (!files.length && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const folder = opts.output;
  if (fs.existsSync(folder) && !isFolder(folder)) throw new UsageError('-o must name a folder');
  const raw = await read(files[0] ?? '-', io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
  const lossy = lossyAt(raw.text);
  if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
  const { title, blocks, ...rest } = Array.isArray(input.doc) ? { blocks: input.doc } : input.doc;
  if (!blocks.length) return io.stderr(`${input.name}: no blocks to split\n`), 2;
  let cut;
  if (maxWords !== null || maxMinutes !== null) {
    const fits = (words) => (maxWords === null || words <= maxWords) && (maxMinutes === null || minutes(words) <= maxMinutes);
    const sized = sizedParts(blocks, level, fits);
    cut = sized.cut;
    for (const o of sized.over) io.stderr(`${input.name}: warning: ${shown(o.heading ?? 'Introduction')}: ${o.words} word${o.words === 1 ? '' : 's'} (${minutes(o.words)} min), over the budget and kept whole, as it has no subheading to cut at\n`);
  }
  const out = partFiles({ title, ...rest, blocks }, level, folder, cut);
  const moved = opts.keepLinks ? [] : relinkParts(blocks, out);
  if (opts.index) out.push({ file: path.join(folder, 'index.json'), doc: indexDoc(typeof title === 'string' ? title.trim() : '', out) });
  if (files[0] !== undefined && files[0] !== '-' && out.some((o) => sameFile(files[0], o.file))) throw new UsageError('a part would overwrite the input file');
  if (opts.dryRun) {
    if (moved.length) io.stderr(`${moved.length} link${moved.length === 1 ? '' : 's'} would move\n`);
    return dryRun(out, opts.json, io);
  }
  const there = opts.force ? [] : out.filter((o) => fs.existsSync(o.file));
  if (there.length) return io.stderr(there.map((o) => `${shown(o.file)}: already there (--force replaces it)\n`).join('')), 2;
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch (error) {
    return io.stderr(`${shown(folder)}: cannot make the folder: ${writeWords(error)}\n`), 2;
  }
  for (const o of out) {
    try {
      fs.writeFileSync(o.file, jsonText(o.doc));
    } catch (error) {
      return io.stderr(`${shown(o.file)}: cannot write: ${writeWords(error)}\n`), 2;
    }
    io.stdout(`${shown(o.file)}\n`);
  }
  if (moved.length) io.stderr(moved.map((m) => `${shown(m.file)}: ${shown(m.path)}: link ${shown(m.from)} -> ${shown(m.to)}\n`).join(''));
  return 0;
}

/** Lists what a split would write, one line (or JSON row) per file, and writes nothing. */
function dryRun(out, json, io) {
  const rows = out.map((o) => {
    const { blocks, words } = stats(o.doc);
    return { file: o.file, blocks, words, exists: fs.existsSync(o.file) };
  });
  if (json) return io.stdout(jsonText(rows)), 0;
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const cells = rows.map((r) => [shown(r.file), count(r.blocks, 'block'), count(r.words, 'word')]);
  const widths = [0, 0];
  for (const c of cells) for (const i of [0, 1]) if (c[i].length > widths[i]) widths[i] = c[i].length;
  const lines = cells.map((c, i) => `${c[0].padEnd(widths[0])}  ${c[1].padEnd(widths[1])}  ${c[2]}${rows[i].exists ? '  exists, --force replaces it' : ''}`);
  io.stdout(lines.map((l) => `${l}\n`).join(''));
  return 0;
}

export const readme = `## Split

\`\`\`console
$ npx portable-doc split guide.json -o parts/
parts/00-intro.json
parts/01-install.json
parts/02-use-it.json
$ npx portable-doc split guide.json -o parts/ --dry-run
parts/00-intro.json    2 blocks   31 words
parts/01-install.json  12 blocks  640 words
parts/02-use-it.json   7 blocks   212 words
\`\`\`

Cuts a long doc into pages: the doc's top-level blocks are cut at each heading
of \`--level\` (1 to 6, default 2), and each part is written as its own doc,
named \`NN-<slug>.json\` after its heading (the slug as \`ids\` makes it), so
the files sort in document order. Blocks before the first heading go to
\`00-intro.json\`. Each part keeps the doc's other keys, such as \`meta\`, and
its title is the doc's title and the heading's text (\`Guide — Install\`).
Every block lands in exactly one part, so each part validates when the doc
does. The \`-o\` folder is made when missing; a file already there stops the
run before anything is written, unless \`--force\`. One line per written file.
With \`--index\`, \`index.json\` is written too: a doc titled as the input,
with a heading and a list whose items link each part (\`./01-install.json\`)
with its heading's words, in order, so \`links --check\` on the folder finds
every one; it obeys \`--force\` like the parts.
A \`#link\` whose heading or block went to another part becomes
\`./03-configure.json#configure\`, its anchor in that part, and one whose
anchor changes in its own part (\`#setup-2\` to \`#setup\`) follows it, so
\`links --check\` on the folder finds every one; links to names the doc does
not have are left. Each is one line on stderr, as \`merge\` names its links
(\`<part>: <path>: link #configure -> ./03-configure.json#configure\`);
\`--keep-links\` leaves every address as it was.
With \`--max-words N\` (or \`--max-minutes N\`, at 230 words a minute) the
sections at the level are grouped into parts of at most N words, counted as
\`stats --sections\` counts them: consecutive sections share a part as long as
they fit, so a doc of many small sections is not cut into dozens of pages. A
section that alone is over the budget is cut at its subheadings, a level
deeper each time, and one with no subheading left is kept whole with a line on
stderr naming it and its size
(\`guide.json: warning: Reference: 1500 words (7 min), over the budget and kept whole, …\`).
Each part is named by its first heading, and links between parts are rewritten
as above.
With \`--dry-run\`, nothing is written and no folder is made: one line per
file the split would write (the parts, and \`index.json\` with \`--index\`)
with its blocks and words as \`stats\` counts them, and
\`exists, --force replaces it\` after a file already there, so you can see
where the cuts fall and try another \`--level\` first, and \`N links would
move\` on stderr; \`--json\` prints \`[{ file, blocks, words, exists }]\` instead.
Exit 2 for a usage error, bad JSON, a file that is not a doc or has no blocks,
a file already there, or a file that cannot be written.`;
