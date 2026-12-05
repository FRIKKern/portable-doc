// SPDX-License-Identifier: Apache-2.0
// `portable-doc meta --suggest-summary`: draft each doc's meta.summary from its own most representative
// sentences, for a writer to accept or edit; --write fills an empty summary, --force replaces one.

import fs from 'node:fs';
import { validate } from '@portable-doc/validate';
import { isFolder, jsonFiles } from '../check.js';
import { MAX_DOCS } from '../index-file.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, number, parseArgs, readUtf8, writeWords } from '../shared.js';
import { MAX_SUMMARY, isEmptySummary, suggestSummaries } from '../summary-suggest.js';
import { shown } from '../words.js';

export const order = 7.662;
export const synopsis = '<file or folder...> --suggest-summary [--sentences <n>] [--write] [--force]';
export const summary = "draft each doc's meta.summary from its own most representative sentences, or fill the empty ones";
export const usage = `Usage: portable-doc meta <file or folder...> --suggest-summary [--sentences N] [--write [--force]]

Drafts a summary from the doc's own sentences: its prose is cut into sentences as long-sentence
cuts it (headings, code, tables and callouts left out), each scored by the sum of its words'
weights (each word's count in the doc against how many of the docs given hold it, as related
weighs words), and the best printed in the doc's order, at most ${MAX_SUMMARY} characters, cut after a
whole word. A tie goes to the earlier sentence. No model, no network: the same docs give the same
lines. A folder stands for every .json doc under it; more than one doc prints one "file: summary"
line each.
  --suggest-summary  draft the summaries (meta's one mode)
  --sentences N      how many sentences, 1 to 10 (default 2)
  --write            set meta.summary to the draft where it is missing or blank, if the doc still
                     validates; a summary written by hand is kept
  --force            with --write: replace a summary already there too
Exit: 0 printed or written, 1 a doc would not validate with its summary and is left as it is,
2 usage error, unreadable file, bad JSON, not a doc, a doc whose repeated key or inexact number
a rewrite would change, or a file that cannot be written.`;

export const flags = { '--suggest-summary': 'suggest', '--sentences': 'sentences=', '--write': 'write', '--force': 'force' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** --write: set each doc's empty meta.summary (any, with --force) to its draft; the exit code. */
function write(docs, rows, force, io) {
  let code = 0;
  let total = 0;
  rows.forEach(({ doc: file, summary: draft }, i) => {
    const doc = docs[i].doc;
    if (!isMap(doc) || (doc.meta !== undefined && !isMap(doc.meta))) return io.stderr(`${file}: not changed, the doc has no meta object to hold a summary\n`), (code = Math.max(code, 1));
    const before = doc.meta?.summary;
    if (draft === '') return io.stderr(`${file}: no sentence to draft a summary from\n`);
    if (!force && !isEmptySummary(before)) return io.stderr(`${file}: kept its own summary; --force replaces it\n`);
    if (before === draft) return;
    doc.meta = { ...doc.meta, summary: draft };
    const result = validate(doc);
    if (!result.ok) return io.stderr(`${file}: not changed, the doc would not validate: ${shown(result.errors[0]?.message ?? '')}\n`), (code = Math.max(code, 1));
    const lossy = lossyAt(readUtf8(file).replace(/^\uFEFF/, ''));
    if (lossy) return io.stderr(`${file}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`), (code = 2);
    try {
      fs.writeFileSync(file, jsonText(doc));
    } catch (error) {
      return io.stderr(`${file}: cannot write: ${writeWords(error)}\n`), (code = 2);
    }
    total++;
    io.stdout(`${file}: /meta/summary: ${isEmptySummary(before) ? '+ ' : `${shown(String(before))} -> `}${shown(draft)}\n`);
  });
  io.stdout(`${total} ${total === 1 ? 'summary' : 'summaries'} written\n`);
  return code;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!opts.suggest) throw new UsageError('meta needs --suggest-summary, its one mode: portable-doc meta docs --suggest-summary');
  if (opts.force && !opts.write) throw new UsageError('--force goes with --write');
  const sentences = number('--sentences', opts.sentences, { max: 10, fallback: 2 });
  if (!files.length) throw new UsageError('give a file or folder to read');
  if (files.includes('-')) throw new UsageError('meta reads files and folders, not stdin');
  const inputs = files.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f]));
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ file: input.name, doc: input.doc });
  }
  const rows = suggestSummaries(docs, { sentences });
  if (opts.write) {
    if (failed) return io.stderr('portable-doc meta: nothing written, as a doc could not be read\n'), 2;
    return write(docs, rows, opts.force, io);
  }
  const one = inputs.length === 1 && !isFolder(files[0]);
  io.stdout(rows.map((r) => (one ? `${shown(r.summary)}\n` : `${r.doc}: ${shown(r.summary)}\n`)).join(''));
  return failed ? 2 : 0;
}

export const readme = `## Meta

\`\`\`console
$ npx portable-doc meta guide.json --suggest-summary
The fuel dock opens at six; see the harbour notes. Install the CLI with npm, then run check on your docs.
\`\`\`

\`meta.summary\` feeds excerpts, feeds and search, but most docs have none.
\`meta --suggest-summary\` drafts one from the doc's own sentences for a writer
to accept or edit. The prose is cut into sentences as \`long-sentence\` cuts it,
headings, code, tables and callouts left out; each sentence scores the sum of
its words' weights, a word's count in the doc against how many of the docs
given hold it, as \`related\` weighs words. The best \`--sentences N\` (default 2)
are printed in the doc's order, at most 600 characters, cut after a whole word;
a tie goes to the earlier sentence. No model and no network, so two runs print
the same lines. A folder prints one \`file: summary\` line per doc.

\`--write\` sets \`meta.summary\` where it is missing or blank, if the doc still
validates, and keeps a summary written by hand unless \`--force\` is given too.`;
