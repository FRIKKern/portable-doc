// SPDX-License-Identifier: Apache-2.0
// `portable-doc approve`: record in a doc's meta.approval who approved its exact text, and when; --status
// lists each doc as approved, stale (changed since) or unapproved. check's approval check holds the docs
// portable-doc.json's approvals.required takes to one. A record, not a signature (approval.js).

import fs from 'node:fs';
import path from 'node:path';
import { approvalState, approved } from '../approval.js';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, isRenderable, jsonText, parseArgs, parseDoc, read, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { utcToday } from './tasks.js';

export const order = 8.81;
export const synopsis = '<file> --by <name> [--note <text>] [--date <date>] [--status]';
export const summary = 'record who approved a doc\'s exact text, or list docs as approved, stale or unapproved';
export const usage = `Usage: portable-doc approve <file> --by <name> [--note <text>] [--date <date>]
       portable-doc approve --status <folder> [--json]

Records an approval in the doc's meta.approval: { by, date, hash, note }. The hash is a sha256 of
the doc's content, meta.approval left out and keys sorted, so a new layout keeps the approval and
any changed word makes it stale. When portable-doc.json's approvals.approvers lists names, --by
must be one of them. check's approval check names each doc approvals.required takes that has no
approval, or a stale one. A record of who approved which text, not a signature: nothing is
signed or sent, and whoever can edit the file can edit the record.
  --by <name>    who approved the doc's text as it is now
  --note <text>  a note kept with the approval, such as a ticket
  --date <date>  the day of the approval, as YYYY-MM-DD; today (UTC) when not given
  --status       list each doc under the folders and files given (the working folder when none)
                 as approved, stale or unapproved, with who approved it and when
  --json         with --status, a JSON list of { file, state, by, date }
Exit: 0 approved or listed, 2 usage error (an approver approvals.approvers lacks too), unreadable file, bad JSON, not a doc, or a file it cannot write.`;

export const flags = { '--by': 'by=', '--note': 'note=', '--date': 'date=', '--status': 'status', '--json': 'json' };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (d) => DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d);

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.includes('-')) throw new UsageError('approve reads files and folders, not stdin');
  if (opts.status) {
    const given = [['--by', opts.by], ['--note', opts.note], ['--date', opts.date]].find(([, v]) => v !== undefined);
    if (given) throw new UsageError(`${given[0]} records an approval, so it cannot go with --status`);
    return status(files.length ? files : ['.'], opts, io);
  }
  if (opts.json) throw new UsageError('--json goes with --status');
  if (files.length !== 1) throw new UsageError('give one doc to approve, or --status to list them');
  const file = files[0];
  if (isFolder(file)) throw new UsageError(`${shown(file)} is a folder: approve takes one doc, --status lists a folder`);
  const by = opts.by?.trim();
  if (!by) throw new UsageError('give --by <name>: who approved the doc');
  const date = opts.date ?? utcToday();
  if (!isDay(date)) throw new UsageError(`--date ${shown(date)} is not a day as YYYY-MM-DD`);
  const approvers = readConfig(path.dirname(path.resolve(file)))?.approvals?.approvers;
  if (approvers && !approvers.includes(by)) throw new UsageError(`${shown(by)} is not in portable-doc.json's approvals.approvers: ${approvers.map(shown).join(', ')}`);
  const raw = await read(file, io);
  const input = raw.failure ? raw : parseDoc(raw.name, raw.text);
  if (input.failure) return io.stderr(`${input.name}: ${input.failure.message}\n`), 2;
  if (!isRenderable(input.doc)) return io.stderr(`${input.name}: not a doc: a blocks array or { "blocks": [...] }\n`), 2;
  // A doc whose keys or numbers JSON.parse would not keep as written is refused, as format refuses it.
  const lossy = lossyAt(raw.text);
  if (lossy) return io.stderr(`${input.name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), 2;
  try {
    fs.writeFileSync(file, jsonText(approved(input.doc, { by, date, note: opts.note })));
  } catch (error) {
    return io.stderr(`${shown(file)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  io.stdout(`${input.name}: approved by ${shown(by)} on ${date}\n`);
  return 0;
}

/** --status: each doc under `inputs` as approved, stale or unapproved, with who approved it and when. */
async function status(inputs, opts, io) {
  const config = readConfig(isFolder(inputs[0]) ? inputs[0] : path.dirname(path.resolve(inputs[0])));
  const rows = [];
  let failed = false;
  for (const file of inputs.flatMap((f) => (isFolder(f) ? jsonFiles(f, config) : [f]))) {
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    const { state, approval } = approvalState(input.doc);
    rows.push({ file: input.name, state, ...(approval ? { by: approval.by, date: approval.date } : {}) });
  }
  if (failed) return 2;
  if (opts.json) return io.stdout(jsonText(rows)), 0;
  io.stdout(rows.map((r) => `${shown(r.file)}: ${r.state}${r.by === undefined ? '' : ` (${shown(r.by)}, ${shown(r.date)})`}\n`).join(''));
  return 0;
}

export const readme = `## Approvals

\`\`\`json
{ "approvals": { "required": ["policies/**", "runbooks/**"], "approvers": ["Ana", "Ben"] } }
\`\`\`

Policies, runbooks and regulated docs need a record that a named person
approved this exact text. \`portable-doc approve policy.json --by Ana\` sets
the doc's \`meta.approval\` to \`{ by, date, hash }\` (\`--note\` adds a note,
\`--date\` sets the day), the hash a sha256 of the doc's content with
\`meta.approval\` left out and its keys sorted: re-indenting keeps the
approval, a changed word makes it stale. With \`approvals.approvers\` set,
another name is refused. \`approve --status docs\` lists each doc as
approved, stale or unapproved (\`--json\`: \`[{ file, state, by, date }]\`),
and \`check\`'s approval check names each doc an \`approvals.required\` glob
takes that is unapproved or stale, with who approved it and when
(\`--skip approval\` leaves it out). This is a record, not a signature:
nothing is signed or sent anywhere, and whoever can edit a doc can edit its
record, so pair it with your forge's reviews.`;
