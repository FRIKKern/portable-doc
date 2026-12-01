// SPDX-License-Identifier: Apache-2.0
// `portable-doc check`: the checks a docs folder needs in CI, in one run with one exit code:
// validate (schema errors), lint (authoring problems) and links --check (relative links to missing files).

import { validate } from '@portable-doc/validate';
import { isFolder, jsonFiles } from '../check.js';
import { UsageError, jsonText, load, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { lint } from './lint.js';
import { missingLinks } from './links.js';

export const order = 8.8;
export const synopsis = '<file...>';
export const summary = 'run validate, lint and links --check over docs with one exit code';
export const usage = `Usage: portable-doc check <file...> [--json] [--skip check[,check]]

Runs three checks over the same docs, in order: validate (schema errors), lint (authoring
problems) and links (relative links to missing files, as links --check).
A folder stands for every .json file under it. Not for stdin.
One line per problem: file: check rule at /block/path: message; then one line per check with its count.
  --json   print the problems as a JSON list of { file, check, rule, path, message }
  --skip   leave these checks out, comma-separated: validate, lint, links
Exit: 0 no problems, 1 a problem listed, 2 usage error, unreadable file or bad JSON.`;

const flags = { '--json': 'json', '--skip': 'skip=' };
/** The checks, in the order they run. */
export const CHECKS = ['validate', 'lint', 'links'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) ? doc.blocks : []);

/** Each check's problems in one doc, as { rule, path, message }. */
const RUN = {
  validate: (file, doc) => {
    const result = validate(doc);
    return result.ok ? [] : result.errors.map((e) => ({ rule: e.code, path: e.path, message: e.message }));
  },
  lint: (file, doc) => lint(blocksOf(doc)),
  links: (file, doc) => missingLinks(file, doc).missing.map((l) => ({ rule: 'missing', path: l.path, message: `${shown(l.href)} is not there` })),
};

/** The check names in --skip's value; an unknown one is a usage error that lists the checks. */
function skipped(value) {
  if (value === undefined) return new Set();
  const names = value.split(',').map((n) => n.trim());
  for (const n of names) if (!CHECKS.includes(n)) throw new UsageError(`unknown check ${shown(n)} in --skip; the checks: ${CHECKS.join(', ')}`);
  return new Set(names);
}

const line = (p) => `${p.file}: ${p.check} ${p.rule} at ${shown(p.path) || '(root)'}: ${shown(p.message)}\n`;
const count = (check, n) => `${check}: ${n} problem${n === 1 ? '' : 's'}\n`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  const skip = skipped(opts.skip);
  if (!files.length || files.includes('-')) throw new UsageError('give a file or folder; check does not read stdin');
  const checks = CHECKS.filter((c) => !skip.has(c));
  const inputs = files.flatMap((f) => (isFolder(f) ? jsonFiles(f) : [f]));
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    const input = await load(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.push({ file, name: input.name, doc: input.doc });
  }
  const problems = [];
  for (const check of checks) {
    for (const d of docs) {
      for (const p of RUN[check](d.file, d.doc)) problems.push({ file: d.name, check, rule: p.rule, path: p.path, message: p.message });
    }
  }
  if (opts.json) io.stdout(jsonText(problems));
  else {
    io.stdout(problems.map(line).join(''));
    for (const check of checks) io.stdout(count(check, problems.filter((p) => p.check === check).length));
  }
  return failed ? 2 : problems.length ? 1 : 0;
}

export const readme = `## Check

\`\`\`console
$ npx portable-doc check content/
content/broken.json: validate unknown_block_type at /blocks/1/type: "nope" is not a PortableDoc block type
content/notes.json: lint image-alt at /blocks/5: the image has no alt text; say what it shows in alt
content/notes.json: links missing at /blocks/6: ./guide.json is not there
validate: 1 problem
lint: 1 problem
links: 1 problem
\`\`\`

The three checks a docs folder needs before a merge, in one step with one exit
code: \`validate\` (schema errors), \`lint\` (authoring problems) and \`links\`
(relative links to files that are not there, as \`links --check\`), run in that
order over the same files. A folder stands for every \`.json\` file under it.
One line per problem, \`file: check rule at /path: message\`, then one line per
check with its count. \`--skip lint,links\` leaves checks out; an unknown check
name is a usage error. \`--json\` prints a list of \`{ file, check, rule, path,
message }\`. Exit 0 when every check is clean, 1 when any lists a problem, 2 for
a usage error, an unreadable file or bad JSON. It does not read stdin.`;
