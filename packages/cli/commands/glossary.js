// SPDX-License-Identifier: Apache-2.0
// `portable-doc glossary`: each glossary term's first use in every doc, with the address of its
// definition in the team's glossary doc; --link makes those uses links, and the terms nobody uses
// and the jargon nobody defined are listed too.

import fs from 'node:fs';
import path from 'node:path';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { glossaryReport, glossaryTerms, MIN_DOCS } from '../glossary.js';
import { lossyAt } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs, readUtf8, sameFile, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './rename.js';

export const order = 7.654;
export const synopsis = '<file or folder...> [--glossary <doc>] [--link] [--undefined] [--json]';
export const summary = "link each glossary term's first use in every doc to its definition, and list terms nobody uses or defines";
export const usage = `Usage: portable-doc glossary <file or folder...> [--glossary <doc>] [--link] [--undefined] [--json]

Reads the glossary doc's terms: each level-2 heading, and the first cell of each table body row,
with any aliases an "Also: a, b" line under the heading or in another cell of the row gives. Then,
in every other doc, finds each term's first use in its text (whole words, any case, the longest
term first; headings, code and links left out) and prints file: path: term -> address, the address
the glossary doc's path from the doc and the term's anchor (the heading's, else the table's id or
the heading above it). Last, unused: the terms no doc uses.
A folder stands for every .json doc under it. At most ${MAX_DOCS} docs, each at most 32 MiB.
  --glossary <doc>  the glossary doc (default: portable-doc.json's glossary)
  --link       rewrite each first use as a link to its definition, keeping its marks and ids, and
               write the doc as format writes it
  --undefined  also list words with two capitals or more (API, GitHub) used in ${MIN_DOCS} docs or more
               that no term or alias names, with how many docs use each
  --json       print { links: [{ file, path, term, anchor, href }], unused: [term], undefined: [{ word, docs }] }
Exit: 0 listed, 2 usage error, unreadable file, bad JSON, not a doc or a doc that cannot be written.`;

export const flags = { '--glossary': 'glossary=', '--link': 'link', '--undefined': 'undefined', '--json': 'json' };

/** The address of `anchor` in the glossary doc at `glossary`, from the doc at `file`: a relative path, / between names. */
export const hrefFrom = (glossary) => (file, anchor) => {
  const rel = path.relative(path.dirname(path.resolve(file)), path.resolve(glossary)).split(path.sep).join('/');
  return anchor ? `${rel}#${anchor}` : rel;
};

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (!files.length) throw new UsageError('give a file or folder to read');
  if (files.includes('-')) throw new UsageError('glossary reads files and folders, not stdin');
  const glossary = opts.glossary ?? readConfig()?.glossary ?? null;
  if (!glossary) throw new UsageError('glossary needs the glossary doc: give --glossary <doc> or set glossary in portable-doc.json');
  const read = await loadDoc(glossary, io);
  if (read.failure) throw new UsageError(`glossary ${read.name}: ${read.failure.message}`);
  const terms = glossaryTerms(read.doc);
  const inputs = files.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f])).filter((f) => !sameFile(f, glossary));
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(file)} is over 32 MiB; give a folder without it`);
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    docs.push({ file: input.name, path: file, doc: input.doc });
  }
  const report = glossaryReport(docs, terms, { hrefOf: hrefFrom(glossary), link: opts.link });
  for (const name of report.changed) {
    const { path: file, doc } = docs.find((d) => d.file === name);
    // An in-place rewrite must not lose a repeated key or round a number the file holds.
    const lossy = lossyAt(readUtf8(file));
    if (lossy) {
      failed = true;
      io.stderr(`${name}: ${shown(`left as it is, as a rewrite would change a value at line ${lossy.line}, column ${lossy.column}: ${lossy.message}`)}\n`);
      continue;
    }
    try {
      fs.writeFileSync(file, jsonText(doc));
    } catch (error) {
      failed = true;
      io.stderr(`${name}: cannot write: ${writeWords(error)}\n`);
    }
  }
  const { links, unused } = report;
  if (opts.json) io.stdout(jsonText({ links, unused, undefined: report.undefined }));
  else {
    io.stdout(links.map((l) => `${l.file}: ${shown(l.path)}: ${shown(l.term)} -> ${shown(l.href)}\n`).join(''));
    io.stdout(`unused:\n${unused.length ? unused.map((t) => `  ${shown(t)}\n`).join('') : '  none\n'}`);
    if (opts.undefined) io.stdout(`undefined:\n${report.undefined.length ? report.undefined.map((u) => `  ${shown(u.word)}  ${u.docs} docs\n`).join('') : '  none\n'}`);
  }
  return failed ? 2 : 0;
}

export const readme = `## Glossary

\`\`\`console
$ npx portable-doc glossary guides --glossary glossary.json
guides/deploy.json: /blocks/0: API -> ../glossary.json#api
guides/deploy.json: /blocks/0: Tide window -> ../glossary.json#tide-window
guides/moor.json: /blocks/0: Tide window -> ../glossary.json#tide-window
unused:
  Bollard
\`\`\`

Teams keep a glossary doc, but a reader meets a term in a guide with no way to
its definition. \`glossary\` reads the glossary doc \`portable-doc.json\`'s
\`glossary\` names (or \`--glossary\`): each level-2 heading is a term, as is the
first cell of each table body row, and an \`Also: a, b\` line under the heading
or in another cell of the row gives its aliases. In every other doc it finds
each term's first use in the text (whole words, any case, the longest term
first; headings, code and links left out) and prints the doc, the block path,
the term and the address of its definition: the glossary doc's path from the
doc and the term's anchor (the heading's, else the table's id or the heading
above it). Then it lists the terms no doc uses. A folder stands for every
\`.json\` doc under it; at most 10,000 docs are read, each at most 32 MiB.

\`--link\` rewrites each first use as a link to its definition, keeping its marks
and ids, and writes the doc as \`format\` writes it. \`--undefined\` also lists
words with two capitals or more (\`API\`, \`GitHub\`) used in 3 docs or more that
no term or alias names, as candidates for the glossary. \`--json\` prints
\`{ links, unused, undefined }\`. Exit 0 when listed, 2 for an unreadable file,
bad JSON, a file that is not a doc or a doc that cannot be written.`;
