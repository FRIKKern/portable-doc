// SPDX-License-Identifier: Apache-2.0
import { loadDoc } from '../load-doc.js';
import { UsageError, errorLine, jsonText, parseArgs } from '../shared.js';
import { shown } from '../shown.js';
import { auditWebSurface } from '../web-audit.js';

export const order = 8.78;
export const synopsis = '[file] [--json]';
export const summary = 'check reading order, media and responsive fit for the Web surface';
export const usage = `Usage: portable-doc web-audit [file] [--json]

Audit one PortableDoc JSON file. Give "-" or pipe the doc with no file name to read stdin.
Check headings, landmarks, images, links and estimated overflow at 1280, 768 and 375px.
  --json   print the Stage 1 report and Stage 2 translation hints
Exit: 0 checkpoint passed, 1 checkpoint needs changes, 2 usage error, unreadable file, bad JSON or input that is not a doc.`;
export const flags = { '--json': 'json' };

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('web-audit takes one file');
  const file = files[0] ?? '-';
  if (file === '-' && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const input = await loadDoc(file, io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;

  const result = auditWebSurface(input.doc);
  const { stage1 } = result;
  if (opts.json) io.stdout(jsonText(result));
  else {
    io.stdout(`${input.name}: Web checkpoint ${stage1.ok ? 'passed' : 'needs changes'}\n`);
    for (const { rule, path, message } of stage1.issues) {
      io.stdout(`${errorLine(input.name, { code: rule, path, message })}\n`);
    }
    for (const { width, ok, issues } of stage1.viewports) {
      io.stdout(`  ${width}px: ${ok ? 'fits' : 'overflow risk'}\n`);
      for (const { rule, path, requiredPx, availablePx } of issues) {
        io.stdout(`    ${rule} at ${shown(path)} (needs ${requiredPx}px, has ${availablePx}px)\n`);
      }
    }
  }
  return stage1.ok ? 0 : 1;
}

export const readme = `## Web audit

\`portable-doc web-audit guide.json\` checks heading and landmark order, image alt
text and dimensions, URL safety, and whether the body contains readable content.
It estimates table and code overflow at 1280, 768 and 375px using fixed pixel
budgets. Use \`--json\` for the Stage 1 checkpoint and Stage 2 layout hints.
JSON pointers address the input directly (\`/blocks/0\` for an object, \`/0\`
for a bare array). Pipe JSON through stdin or give one file. The command exits
1 when the checkpoint needs changes and 2 on usage or input errors. Run
\`validate\` for schema checks.

JavaScript callers can import \`auditWebSurface\` from \`@portable-doc/cli/web-audit\`.`;
