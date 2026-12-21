// SPDX-License-Identifier: Apache-2.0
import { auditEmail } from '../email-audit.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, errorLine, jsonText, parseArgs } from '../shared.js';

export const order = 8.77;
export const synopsis = '[file] [--json]';
export const summary = 'check a doc before adapting it to email';
export const usage = `Usage: portable-doc email-audit [file] [--json]

Audit one PortableDoc JSON file. Give "-" or pipe the doc with no file name to read stdin.
Check subject and preheader, links, images and layout for a 600px email column.
  --json   print the checkpoint result and findings with JSON pointers
Exit: 0 checkpoint passed, 1 checkpoint needs changes, 2 usage error, unreadable file, bad JSON or input that is not a doc.`;
export const flags = { '--json': 'json' };

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('email-audit takes one file');
  const file = files[0] ?? '-';
  if (file === '-' && io.stdinIsTTY) throw new UsageError('give a file, or pipe a doc to stdin');
  const input = await loadDoc(file, io);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;

  const result = auditEmail(input.doc);
  if (opts.json) io.stdout(jsonText(result));
  else if (result.ok) io.stdout(`${input.name}: email checkpoint passed\n`);
  else for (const issue of result.issues) io.stdout(`${errorLine(input.name, issue)}\n`);
  return result.ok ? 0 : 1;
}

export const readme = `## Email audit

\`portable-doc email-audit newsletter.json\` checks for a subject and preheader,
labeled links, absolute addresses, image alt text and dimensions, raw HTML, and
content that exceeds the 600px email column's table or nesting budgets. Use
\`--json\` for the checkpoint result with the code, JSON pointer and message of
each finding. Pipe JSON through stdin or give one file. The command exits 1
when the checkpoint needs changes and 2 on usage or input errors. Run
\`validate\` for schema checks.

JavaScript callers can import \`auditEmail\` from \`@portable-doc/cli/email-audit\`.`;
