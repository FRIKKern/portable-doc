// SPDX-License-Identifier: Apache-2.0
// `portable-doc redact`: take emails, phone numbers, keys and tokens, internal hosts and private
// blocks out of docs before they go out; one line per finding, its kind and length, never the text.

import fs from 'node:fs';
import path from 'node:path';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { loadDoc } from '../load-doc.js';
import { KINDS, redact } from '../redact-core.js';
import { UsageError, jsonText, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './rename.js';

export const order = 7.654;
export const synopsis = '<file or folder> [-o out] [--check] [--json] [--keep <kinds>]';
export const summary = 'take emails, phone numbers, keys and tokens, internal hosts and private blocks out of docs before they go out';
export const usage = `Usage: portable-doc redact <file or folder> [-o out] [--check] [--json] [--keep <kinds>]

Finds, in text, code and link addresses: email addresses, phone numbers (+ and 8 to 15 digits, or
(555) 123-4567), keys and tokens (AWS, GitHub, GitLab, Slack, Stripe, Google, npm prefixes, JWTs,
and in code long hex or high-entropy base64 strings), internal hosts (file: addresses and the
hosts lint's link-local names) and blocks whose role is private or with meta.private true.
Prints one line per finding, file: path: kind, with the length taken out, never the text itself.
A folder stands for every .json doc under it. portable-doc.json's redact.allow lists strings
never redacted.
  -o <out>        write the doc with each finding replaced by [redacted <kind>] (marks kept),
                  private blocks gone and links to them plain text; a folder for a folder
  --check         write nothing; exit 1 when anything would be redacted
  --json          print a JSON list of { file, path, kind, length }
  --keep <kinds>  leave these kinds in, comma-separated: ${KINDS.join(', ')}
Exit: 0 done, 1 --check found something, 2 usage error, unreadable file, bad JSON, not a doc,
or a file that cannot be written.`;

export const flags = { '-o': 'out=', '--check': 'check', '--json': 'json', '--keep': 'keep=' };

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length !== 1) throw new UsageError('give one file or folder to redact');
  if (files[0] === '-') throw new UsageError('redact reads a file or folder, not stdin');
  if (opts.check && opts.out) throw new UsageError('--check writes nothing; it does not go with -o');
  const keep = opts.keep === undefined ? [] : opts.keep.split(',').map((k) => k.trim());
  const wrong = keep.find((k) => !KINDS.includes(k));
  if (wrong !== undefined) throw new UsageError(`--keep takes ${KINDS.join(', ')}, not ${shown(wrong)}`);
  const allow = readConfig()?.redact?.allow ?? [];
  const [target] = files;
  const folder = isFolder(target);
  const inputs = folder ? jsonFiles(target) : [target];
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  const rows = [];
  let code = 0;
  for (const file of inputs) {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(file)} is over 32 MiB; give a folder without it`);
    const input = await loadDoc(file, io);
    if (input.failure) {
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      code = 2;
      continue;
    }
    const { doc, findings } = redact(input.doc, { keep, allow });
    for (const f of findings) rows.push({ file: input.name, ...f });
    if (!opts.out) continue;
    const out = folder ? path.join(opts.out, path.relative(target, file)) : opts.out;
    try {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, jsonText(doc));
    } catch (error) {
      io.stderr(`${shown(out)}: cannot write: ${writeWords(error)}\n`);
      code = 2;
    }
  }
  if (opts.json) io.stdout(jsonText(rows));
  else if (rows.length) io.stdout(rows.map((r) => `${r.file}: ${r.path}: ${r.kind} (${r.length} ${r.length === 1 ? 'character' : 'characters'})\n`).join(''));
  else io.stdout('nothing to redact\n');
  return code || (opts.check && rows.length ? 1 : 0);
}

export const readme = `## Redact

\`\`\`console
$ npx portable-doc redact guide.json
guide.json: /blocks/1/content/0/value: email (17 characters)
guide.json: /blocks/2: private (212 characters)
$ npx portable-doc redact guide.json -o public/guide.json
$ npx portable-doc redact docs --check
\`\`\`

Docs written for a team carry things that must not reach a public site or a
customer: a colleague's email, a phone number, a key pasted in an example, an
internal host, a section meant only for staff. \`redact\` finds, in text, code and
link addresses, email addresses, phone numbers, keys and tokens (by the prefixes
of AWS, GitHub, GitLab, Slack, Stripe, Google and npm keys, JWTs, and in code long
hex or high-entropy base64 strings), internal hosts (\`file:\` addresses and the
hosts lint's \`link-local\` names) and blocks whose role is \`private\` or with
\`meta.private\` true. It prints one line per finding with its kind and length,
never the text itself; \`--json\` prints \`{ file, path, kind, length }\` rows.

\`-o\` writes the doc with each finding replaced by \`[redacted <kind>]\` (marks
kept), private blocks gone and links to them, or to internal hosts, made plain
text; for a folder, \`-o\` names a folder. \`--check\` writes nothing and exits 1
when anything would be redacted, for CI. \`--keep email,phone\` leaves those kinds
in, and portable-doc.json's \`redact.allow\` lists strings never redacted, such as
a press address. Exit 2 for an unreadable file, bad JSON, a file that is not a doc
or one that cannot be written.`;
