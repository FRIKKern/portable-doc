// SPDX-License-Identifier: Apache-2.0
// `portable-doc faq --from <file.csv>`: an FAQ doc from a question and answer spreadsheet, one heading per question.

import fs from 'node:fs';
import path from 'node:path';
import { meterFor, readMarkdown } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { csvRecords } from '../csv-read.js';
import { MAX_STDIN_BYTES, UsageError, errorLine, jsonText, moreLine, parseArgs, readUtf8, readWords, writeWords } from '../shared.js';
import { shown } from '../words.js';

export const order = 7.106;
export const synopsis = '--from <file.csv> [-o file] [--question-col name] [--answer-col name] [--group-col name]';
export const summary = 'build an FAQ doc from a question and answer CSV: each row a question heading, its answer read as Markdown';
export const usage = `Usage: portable-doc faq --from <file.csv> [-o file] [--question-col name] [--answer-col name] [--group-col name]

Reads a CSV (a spreadsheet's export, quoted as RFC 4180, its first row the column names) inside the
folder it runs in, and writes a doc of meta.kind faq: each row a level-2 heading, the question trimmed,
and under it the answer read as Markdown. At most 5,000 rows. A question asked twice is merged into
the first, its answer added under it, with a note on stderr; a row with no answer is named on stderr
and left out.
  --from <file.csv>       the CSV to read, inside the folder
  -o, --output <file>     the doc to write (stdout when not given)
  --question-col <name>   the question column (question when not given); names match in any case
  --answer-col <name>     the answer column (answer when not given)
  --group-col <name>      group the questions under a level-2 heading per value, questions at level 3;
                          rows with no group go under Other, last
Exit: 0 written, 1 the doc would not validate, 2 usage error, a file outside the folder, unreadable or
too big, a missing column, too many rows, or a file that cannot be written.`;

export const flags = { '--from': 'from=', '--output': 'output=', '-o': 'output=', '--question-col': 'questionCol=', '--answer-col': 'answerCol=', '--group-col': 'groupCol=' };

export const MAX_FAQ_ROWS = 5_000;
const TITLE = 'Frequently asked questions';
const keyOf = (s) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** `file` inside the working folder (its real path too, past symlinks), else a usage error naming it. */
function inside(file) {
  const root = fs.realpathSync(process.cwd());
  let real = path.resolve(file);
  try {
    real = fs.realpathSync(real);
  } catch {}
  const rel = path.relative(root, real);
  if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new UsageError(`${shown(file)} is outside the folder; faq reads a CSV inside the folder it runs in`);
}

/**
 * The FAQ doc of CSV `text` as { doc } or { failure }, with `notes` (lines for stderr) for merged and
 * skipped rows. `cols`: { question, answer, group? } column names. Answers are read on one work meter.
 */
export function faqDoc(text, name, cols) {
  const { records, cut } = csvRecords(text);
  if (cut !== undefined || records.length - 1 > MAX_FAQ_ROWS) return { failure: `${name}: over ${MAX_FAQ_ROWS.toLocaleString('en')} rows; faq reads at most that many, so split the file` };
  const [head, ...rows] = records;
  const names = (head?.fields ?? []).map(keyOf);
  const at = {};
  for (const [role, col] of Object.entries(cols)) {
    if (col === undefined) continue;
    at[role] = names.indexOf(keyOf(col));
    if (at[role] === -1) return { failure: `${name}: no column named "${shown(col)}"; the columns: ${(head?.fields ?? []).map((c) => `"${shown(c)}"`).join(', ') || 'none'}` };
  }
  const meter = meterFor();
  const notes = [];
  const groups = new Map(); // group key -> { title, questions: Map(question key -> { title, blocks, line }) }
  const asked = new Map(); // question key -> its entry in groups, so a repeat finds the first
  for (const { line, fields } of rows) {
    const question = (fields[at.question] ?? '').trim().replace(/\s+/g, ' ');
    const answer = (fields[at.answer] ?? '').trim();
    if (!question) {
      notes.push(`${name}: line ${line}: no question; the row is left out`);
      continue;
    }
    if (!answer) {
      notes.push(`${name}: line ${line}: "${shown(question)}" has no answer; the row is left out`);
      continue;
    }
    const group = at.group === undefined ? '' : (fields[at.group] ?? '').trim() || 'Other';
    const blocks = readMarkdown(answer, meter).blocks;
    const seen = asked.get(keyOf(question));
    if (seen) {
      notes.push(`${name}: line ${line}: "${shown(question)}" was asked at line ${seen.line} too; its answer is added under the first`);
      for (const b of blocks) seen.blocks.push(b);
      continue;
    }
    if (!groups.has(keyOf(group))) groups.set(keyOf(group), { title: group, questions: new Map() });
    const entry = { title: question, blocks, line };
    asked.set(keyOf(question), entry);
    groups.get(keyOf(group)).questions.set(keyOf(question), entry);
  }
  const other = groups.get('other');
  if (other) groups.delete('other'), groups.set('other', other);
  const level = at.group === undefined ? 2 : 3;
  const blocks = [{ type: 'heading', level: 1, text: TITLE }];
  for (const g of groups.values()) {
    if (at.group !== undefined) blocks.push({ type: 'heading', level: 2, text: g.title });
    for (const q of g.questions.values()) {
      blocks.push({ type: 'heading', level, text: q.title });
      for (const b of q.blocks) blocks.push(b);
    }
  }
  return { doc: { title: TITLE, meta: { kind: 'faq' }, blocks }, notes };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length) throw new UsageError('faq reads the CSV --from names; give no other file');
  const from = opts.from;
  if (from === undefined) throw new UsageError('give the CSV to read with --from <file.csv>');
  if (from === '-') throw new UsageError('faq reads a CSV file, not stdin');
  if (opts.output === '-') throw new UsageError('-o names the doc to write; leave it out for stdout');
  inside(from);
  let text;
  try {
    if (fs.statSync(from).size > MAX_STDIN_BYTES) return io.stderr(`${shown(from)}: over 32 MiB, the most faq reads\n`), 2;
    text = readUtf8(from);
  } catch (error) {
    return io.stderr(`${shown(from)}: ${readWords(error)}\n`), 2;
  }
  const built = faqDoc(text, shown(from), { question: opts.questionCol ?? 'question', answer: opts.answerCol ?? 'answer', group: opts.groupCol });
  if (built.failure) return io.stderr(`${built.failure}\n`), 2;
  for (const note of built.notes) io.stderr(`${note}\n`);
  const where = opts.output === undefined ? 'stdout' : shown(opts.output);
  const result = validate(built.doc);
  if (!result.ok) {
    io.stderr(result.errors.map((e) => `${errorLine(where, e)}\n`).join('') + moreLine(where, result.more));
    return io.stderr(`${shown(from)}: not written, the doc would not validate\n`), 1;
  }
  if (opts.output === undefined) return io.stdout(jsonText(built.doc)), 0;
  try {
    fs.writeFileSync(opts.output, jsonText(built.doc));
  } catch (error) {
    return io.stderr(`${shown(opts.output)}: cannot write: ${writeWords(error)}\n`), 2;
  }
  const count = built.doc.blocks.filter((b) => b.type === 'heading' && b.level === (opts.groupCol === undefined ? 2 : 3)).length;
  io.stdout(`${shown(opts.output)}: ${count} ${count === 1 ? 'question' : 'questions'}, written\n`);
  return 0;
}

export const readme = `## FAQ

\`\`\`console
$ npx portable-doc faq --from faq.csv -o faq.json
faq.json: 2 questions, written
\`\`\`

A support team's FAQ spreadsheet as a docs page. \`--from\` names a CSV inside
the folder, read as \`import\` reads one (RFC 4180 quoting, its first row the
column names, at most 5,000 rows). Each row becomes a level-2 heading, the
question, with its answer under it read as Markdown, so links, lists and code
in a cell come through. The doc has \`meta.kind\` \`faq\`. The columns are
\`question\` and \`answer\`, in any case, or the ones \`--question-col\` and
\`--answer-col\` name. With \`--group-col\` the questions go under a level-2
heading per group, at level 3; rows with no group go under Other. A question
asked twice is merged into the first, its answer added, with a note on
stderr; a row with no answer is named on stderr and left out.`;
