// SPDX-License-Identifier: Apache-2.0
// `portable-doc formats`: every format the CLI reads (import-formats.js) and writes (formats.js),
// one row per id, both tables merged; nothing is listed here, so a row added to either shows with
// no edit. MCP formats gives the same list from formatList.

import { FORMATS } from '../formats.js';
import { INPUT_FORMATS } from '../import-formats.js';
import { TEXT_FORMATS } from '../text-formats.js';
import { UsageError, jsonText, parseArgs } from '../shared.js';

export const order = 6.6;
export const synopsis = '[--json] [--reads] [--writes]';
export const summary = 'list every format import reads and render writes, with its endings, and whether it round-trips';
export const usage = `Usage: portable-doc formats [--json] [--reads] [--writes]

Every format import and convert read and render and convert write, one row per id: its name,
file endings, whether it is read, written, written as a binary file, open in the playground, and
whether it round-trips (it is both read and written).
  --json    print the list as JSON: [{ id, name, ends, reads, writes, binary, browser }]
  --reads   list only the formats import reads
  --writes  list only the formats render writes
Exit: 0 listed, 2 usage error.`;

export const flags = { '--json': 'json', '--reads': 'reads', '--writes': 'writes' };

/**
 * Both tables merged by id, readers first in their order, then the formats only written:
 * [{ id, name, ends, reads, writes, binary, browser }]. A reader's id is the name convert --from
 * takes; a writer's the --format value. binary: written as a file, not text; browser: the
 * playground opens it or shows it as a tab.
 */
export function formatList() {
  const rows = new Map();
  for (const r of INPUT_FORMATS) {
    rows.set(r.from ?? r.id, { id: r.from ?? r.id, name: r.name, ends: [...r.ends], reads: true, writes: false, binary: false, browser: r.browser === true });
  }
  const tabs = new Set(TEXT_FORMATS.map((w) => w.name));
  for (const w of FORMATS) {
    const ending = w.ending ?? w.file?.[0];
    const row = rows.get(w.name) ?? { id: w.name, name: w.label ?? w.about, ends: [], reads: false, writes: false, binary: false, browser: false };
    if (ending && !row.ends.includes(ending)) row.ends.push(ending);
    Object.assign(row, { writes: true, binary: w.binary === true, browser: row.browser || tabs.has(w.name) });
    rows.set(w.name, row);
  }
  return [...rows.values()];
}

const yes = (b) => (b ? 'yes' : 'no');

function listText(list) {
  const head = ['id', 'name', 'endings', 'reads', 'writes', 'binary', 'playground', 'round-trips'];
  const lines = list.map((f) => [f.id, f.name, f.ends.map((e) => `.${e}`).join(' ') || '(folder)', yes(f.reads), yes(f.writes), yes(f.binary), yes(f.browser), yes(f.reads && f.writes)]);
  const widths = head.map((h, i) => lines.reduce((w, l) => Math.max(w, l[i].length), h.length));
  const row = (cells) => cells.map((c, i) => (i === cells.length - 1 ? c : c.padEnd(widths[i]))).join('  ');
  const both = list.filter((f) => f.reads && f.writes).length;
  return `${[row(head), ...lines.map(row)].join('\n')}\n\n${list.length} formats: ${list.filter((f) => f.reads).length} read, ${list.filter((f) => f.writes).length} written, ${both} both.\n`;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length) throw new UsageError('formats takes no file');
  if (opts.reads && opts.writes) throw new UsageError('--reads and --writes go alone; give neither for both');
  const list = formatList().filter((f) => (!opts.reads || f.reads) && (!opts.writes || f.writes));
  io.stdout(opts.json ? jsonText(list) : listText(list));
  return 0;
}

export const readme = `## Formats

\`\`\`sh
npx portable-doc formats
npx portable-doc formats --reads --json
\`\`\`

Every format \`import\` and \`convert\` read and \`render\` and \`convert\` write,
one row per id from the two tables the commands use, so a format added to
either is listed with no other edit: its name, file endings, whether it is
read, written, written as a binary file (\`docx\`, \`odt\`, \`pptx\`), open in
the playground, and whether it round-trips, read and written both. A read
format's id is the name \`convert --from\` takes, a written one's the
\`render --format\` value. \`--reads\` or \`--writes\` lists one side only.
\`--json\` prints \`[{ id, name, ends, reads, writes, binary, browser }]\`
for scripts; the MCP \`formats\` tool gives the same list.`;
