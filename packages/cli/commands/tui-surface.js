// SPDX-License-Identifier: Apache-2.0
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs } from '../shared.js';
import { shown } from '../shown.js';
import { analyzeTuiSurface } from '../tui-surface.js';

export const order = 8.76;
export const synopsis = '[file] [--json]';
export const summary = 'check reading order and terminal widths for the TUI surface';
export const usage = `Usage: portable-doc tui-surface [file] [--json]

Analyze one PortableDoc JSON file. Give "-" or pipe the doc with no file name to read stdin.
Print checkpoint findings and report fit at 80, 100 and 160 columns.
  --json   print the Stage 1 report and Stage 2 translation hints
Exit: 0 checkpoint passed, 1 checkpoint needs changes, 2 usage error, unreadable file, bad JSON or input that is not a doc.`;
export const flags = { '--json': 'json' };

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('tui-surface takes one file');
  const file = files[0] ?? '-';
  if (file === '-' && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const input = await loadDoc(file, io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;

  const result = analyzeTuiSurface(input.doc);
  const { stage1 } = result;
  if (opts.json) io.stdout(jsonText(result));
  else {
    io.stdout(`${input.name}: TUI checkpoint ${stage1.ok ? 'passed' : 'needs changes'}\n`);
    for (const { rule, path } of stage1.issues) io.stdout(`  ${rule} at ${shown(path)}\n`);
    for (const { columns, rows, ok, issues } of stage1.viewports) {
      io.stdout(`  ${columns}×${rows}: ${ok ? 'fits' : 'overflows'}\n`);
      for (const { rule, path, minimumCells, availableCells } of issues) {
        io.stdout(`    ${rule} at ${shown(path)} (needs ${minimumCells} cells, has ${availableCells})\n`);
      }
    }
  }
  return stage1.ok ? 0 : 1;
}

export const readme = `## TUI surface

\`portable-doc tui-surface guide.json\` checks headings, image fallbacks and
layout at 80×24, 100×32 and 160×48 terminal cells. The report points to the
blocks that overflow even with ordinary wrapping. Use \`--json\` for the full
Stage 1 checkpoint, including reading order and block paths, and Stage 2
translation hints. Pipe JSON through stdin or give one file. The command
exits 1 when the checkpoint needs changes and 2 on usage or input errors.
Run \`validate\` for schema checks.

JavaScript callers can import \`analyzeTuiSurface\` from
\`@portable-doc/cli/tui-surface\`.`;
