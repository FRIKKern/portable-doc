// SPDX-License-Identifier: Apache-2.0
// `portable-doc config`: every setting portable-doc.json gives a folder, extends and profiles merged in,
// each with where it came from: the file, a shared file it extends, profile:strict or profile:relaxed, or default.

import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE, findConfig, readConfigSources } from '../config.js';
import { validateConfig } from '../config-validate.js';
import { HEADING_MAX_WORDS, MAX_SENTENCE_WORDS, MAX_WORDS, RULES } from '../lint-core.js';
import { MAX_CALLOUTS_PER_SECTION, MAX_CALLOUT_SHARE } from '../lint-callout-overuse.js';
import { MAX_CODE_LINES } from '../lint-code-long.js';
import { MAX_GIF_KB } from '../lint-image-format.js';
import { MAX_NOTE_WORDS, MAX_PER_100_WORDS } from '../lint-footnote-overuse.js';
import { MAX_CELL_WORDS, MAX_COLUMNS, MAX_IMAGE_KB } from '../lint-table-image.js';
import { DEBOUNCE_MS, MAX_PROBLEMS } from '../lsp-limits.js';
import { UsageError, jsonText, parseArgs } from '../shared.js';
import { shown } from '../words.js';

export const order = 1.3;
export const synopsis = '[folder or doc] [--json] [--key <dotted.key>] [--check] [--validate]';
export const summary = 'print every setting in effect for a folder, with the file, extends, profile or default it came from';
export const usage = `Usage: portable-doc config [folder or doc] [--json] [--key <dotted.key>] [--check] [--validate]

Prints every setting the nearest portable-doc.json gives the folder (default the working one) or the
doc's folder, its extends chain merged in: each lint rule's severity, the other lint keys, exclude,
format, budget, lsp, baseline, templates, index, references, journal, versions and editUrl. One line
each, key = value (source), the source being the portable-doc.json that set it (from the working
folder), a shared file it extends, profile:strict, profile:relaxed or default. It writes nothing.
  --json               print { file, settings: [{ key, value, source }] }, file null with no portable-doc.json
  --key <dotted.key>   print one setting, such as lint.severity.long-paragraph
  --check              only read the file and its extends chain: print it is valid, or the reader's error
  --validate           check the file and every file its extends chain reaches, listing every problem as
                       file:line:column with the closest known key; with --json { file, valid, problems }
Exit: 0 listed (with no portable-doc.json, the defaults) or valid, 1 the --key setting is unset or
--check or --validate found a problem, 2 usage error or a portable-doc.json its reader refuses.`;

export const flags = { '--json': 'json', '--key': 'key=', '--check': 'check', '--validate': 'validate' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Each setting's value when nothing sets it; null is unset. */
const DEFAULTS = {
  lint: {
    severity: Object.fromEntries(RULES.map((rule) => [rule, 'warning'])),
    ignore: [], only: null, maxWords: MAX_WORDS, maxSentenceWords: MAX_SENTENCE_WORDS, terms: null, headingCase: null,
    dictionaries: null, words: null, tags: null, domains: null, headingMaxWords: HEADING_MAX_WORDS, allowHosts: null, dateFormat: null, maxColumns: MAX_COLUMNS, maxCellWords: MAX_CELL_WORDS, maxKB: MAX_IMAGE_KB, quotes: null, dash: null, maxShare: null, idStyle: null, sectionEmpty: false, codeLong: false, maxLines: MAX_CODE_LINES, calloutOveruse: false, maxCalloutsPerSection: MAX_CALLOUTS_PER_SECTION, maxCalloutShare: MAX_CALLOUT_SHARE, chartCaption: false, listSequence: false, listLeadIn: false, imageFormat: false, maxGifKB: MAX_GIF_KB, footnoteOveruse: false, maxNotesPerHundredWords: MAX_PER_100_WORDS, maxNoteWords: MAX_NOTE_WORDS, headingRepeatsTitle: false, futureTense: false, latinAbbreviations: false, latinKeep: null, videoCaptions: false, contractions: null, altRedundant: false, altRedundantAdd: null, altRedundantRemove: null, linkTargetMismatch: false, maxWarnings: null, headingForm: null, bannedWords: null, equationDescription: false, timeRelative: false, timeRelativeAdd: null, timeRelativeRemove: null,
  },
  exclude: [],
  format: { canonical: false },
  budget: null,
  lsp: { onSave: [], overdue: 'warning', debounceMs: DEBOUNCE_MS, maxProblems: MAX_PROBLEMS },
  baseline: null, templates: null, index: null, references: null, journal: null, kinds: null, versions: null, editUrl: null, issueUrl: null,
  translations: { layout: null },
};
// Objects shown as one value: lint.terms is the team's words, not settings of their own.
const WHOLE = ['lint.terms'];
// readConfig resolves these to absolute paths; they are shown from the working folder.
const RESOLVED = ['templates', 'index', 'references', 'journal'];

const fromHere = (file) => shown(path.relative(process.cwd(), file) || file);
const label = (from) => (from.startsWith('profile:') ? from : fromHere(from));

/** The settings of `config` (readConfig's, or null) as [{ key, value, source }], `sources` mapping a dotted key to where it was set. */
export function settingsOf(config, sources = new Map()) {
  const own = config === null ? {} : { ...config };
  for (const key of RESOLVED) if (typeof own[key] === 'string') own[key] = path.relative(process.cwd(), own[key]) || '.';
  const sourceOf = (key) => sources.get(key) ?? [...sources].find(([k]) => k.startsWith(`${key}.`))?.[1];
  const rows = [];
  const walk = (def, val, at) => {
    const keys = [...new Set([...Object.keys(isMap(def) ? def : {}), ...Object.keys(isMap(val) ? val : {})])];
    for (const k of keys) {
      const key = `${at}${k}`;
      const d = isMap(def) ? def[k] : undefined;
      const v = isMap(val) ? val[k] : undefined;
      if ((isMap(d) || isMap(v)) && !WHOLE.includes(key)) walk(d, v, `${key}.`);
      else {
        const from = v === undefined || v === null ? undefined : sourceOf(key);
        rows.push({ key, value: from === undefined ? (d ?? null) : v, source: from === undefined ? 'default' : label(from) });
      }
    }
  };
  walk(DEFAULTS, Object.fromEntries(Object.keys(DEFAULTS).map((key) => [key, own[key]])), '');
  return rows;
}

/** --check: 0 and the file valid, or 1 and the reader's message; no file is valid, the defaults hold. */
function check(dir, asked, io) {
  try {
    const read = readConfigSources(dir);
    io.stdout(read ? `${fromHere(read.config.file)} is valid\n` : `no ${CONFIG_FILE} in ${shown(asked)} or above it; the defaults hold\n`);
    return 0;
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    io.stderr(`${error.message}\n`);
    return 1;
  }
}

/** --validate: every problem of the nearest portable-doc.json and its extends chain, 1 with any; no file is valid. */
function validate(dir, asked, json, io) {
  const found = findConfig(dir);
  const problems = found ? validateConfig(found) : [];
  const file = found ? fromHere(found) : null;
  if (json) return io.stdout(jsonText({ file, valid: !problems.length, problems })), problems.length ? 1 : 0;
  if (!found) return io.stdout(`no ${CONFIG_FILE} in ${shown(asked)} or above it; the defaults hold\n`), 0;
  if (!problems.length) return io.stdout(`${file} is valid\n`), 0;
  for (const p of problems) io.stderr(`${p.file}:${p.line}:${p.column}: ${p.message}${p.near === null ? '' : `; did you mean "${shown(p.near)}"?`}\n`);
  io.stderr(`${problems.length} problem${problems.length === 1 ? '' : 's'} in ${file}${problems.some((p) => p.file !== file) ? ' and the files it extends' : ''}\n`);
  return 1;
}

const line = (row) => `${row.key} = ${shown(JSON.stringify(row.value))}  (${row.source})\n`;

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('config takes one folder or doc');
  if (files[0] === '-') throw new UsageError('config reads a folder; it does not read stdin');
  if (opts.check && (opts.json || opts.key !== undefined || opts.validate)) throw new UsageError('--check takes neither --json, --key nor --validate');
  if (opts.validate && opts.key !== undefined) throw new UsageError('--validate does not take --key');
  const at = path.resolve(files[0] ?? '.');
  if (!fs.existsSync(at)) throw new UsageError(`${shown(files[0])} is not a folder or a doc`);
  // A doc's settings are its folder's: the nearest portable-doc.json at or above it.
  const dir = fs.statSync(at).isDirectory() ? at : path.dirname(at);
  if (opts.check) return check(dir, files[0] ?? '.', io);
  if (opts.validate) return validate(dir, files[0] ?? '.', opts.json, io);
  const read = readConfigSources(dir);
  const settings = settingsOf(read?.config ?? null, read?.sources);
  const file = read ? fromHere(read.config.file) : null;
  if (opts.key !== undefined) {
    const row = settings.find((r) => r.key === opts.key);
    if (!row || row.value === null) return io.stderr(`${shown(opts.key)} is unset${file ? ` in ${file}` : ''}\n`), 1;
    io.stdout(opts.json ? jsonText({ file, settings: [row] }) : line(row));
    return 0;
  }
  if (opts.json) return io.stdout(jsonText({ file, settings })), 0;
  if (!read) io.stdout(`no ${CONFIG_FILE} in ${shown(files[0] ?? '.')} or above it; the defaults:\n`);
  io.stdout(settings.map(line).join(''));
  return 0;
}

export const readme = `## Config

\`\`\`console
$ npx portable-doc config
lint.severity.heading-jump = "error"  (profile:strict)
...
lint.headingCase = "title"  (shared/docs.json)
...
$ npx portable-doc config --key lint.severity.long-paragraph
lint.severity.long-paragraph = "error"  (portable-doc.json)
$ npx portable-doc config --check
portable-doc.json is valid
$ npx portable-doc config --validate
portable-doc.json:2:3: unknown key "lnit"; the keys: lint, exclude, ...; did you mean "lint"?
...
\`\`\`

When a rule seems on or off for no reason, \`config\` says what set it: every
setting the nearest \`portable-doc.json\` gives the folder (or a doc's folder),
\`extends\` merged in, as \`key = value  (source)\`, the source being that file, a shared file it
extends, \`profile:strict\`, \`profile:relaxed\` or \`default\`. \`--json\` prints
\`{ file, settings: [{ key, value, source }] }\`; \`--key\` prints one setting and
exits 1 when it is unset. With no \`portable-doc.json\` it prints the defaults
after a note; a file its reader refuses exits 2. \`--check\` only reads the file
and its \`extends\` chain, and exits 1 with the reader's message, such as an
unknown key, when it refuses it. \`--validate\` lists every problem of the file and the files its
\`extends\` chain reaches, one \`file:line:column: message\` each with the closest known key, and exits 1
with any: unknown keys, wrong types and values, unknown rules, missing paths and globs that never match.
\`--json\` prints \`{ file, valid, problems: [{ file, line, column, key, message, near }] }\`. Other commands
still stop at the first problem.`;
