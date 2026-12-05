// SPDX-License-Identifier: Apache-2.0
// `lint --suggest-config`: every rule run over a folder, then a lint.severity for portable-doc.json
// that turns on what the folder already (almost) passes: no problems an error, up to --max a warning
// with its problems listed to fix now, more off with its count, so a team adopts lint a rule at a time.

import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE, findConfig, readConfig } from './config.js';
import { parseJsonc, writeConfigKeeping } from './config-jsonc.js';
import { RULES } from './lint-core.js';
import { UsageError, number } from './shared.js';
import { shown } from './words.js';

export const MAX_DEFAULT = 5;

// Rules that find nothing until portable-doc.json's lint section gives them their list or setting.
const NEEDS = { 'heading-case': 'headingCase', spelling: 'dictionaries', 'tag-unknown': 'tags', 'link-domain': 'domains', 'date-format': 'dateFormat', 'emphasis-overuse': 'maxShare', terms: 'terms' };

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** --max as a number: a whole number from 0 to 1000, 5 when not given. */
export const maxOf = (value) => number('--max', value, { min: 0, max: 1000, fallback: MAX_DEFAULT });

/**
 * Each rule with its problems and the severity proposed: [{ rule, problems, level, needs? }], fewest problems
 * first. level is error at 0, warning up to `max`, else off; null, with `needs` the key, for a rule its setting in `lint` (the config's lint section) is missing.
 */
export function suggestion(problems, lint, max) {
  const counts = new Map(RULES.map((r) => [r, 0]));
  for (const p of problems) if (counts.has(p.rule)) counts.set(p.rule, counts.get(p.rule) + 1);
  const rows = RULES.map((rule) => {
    const n = counts.get(rule);
    if (Object.hasOwn(NEEDS, rule) && lint?.[NEEDS[rule]] === undefined) return { rule, problems: n, level: null, needs: `lint.${NEEDS[rule]}` };
    return { rule, problems: n, level: n === 0 ? 'error' : n <= max ? 'warning' : 'off' };
  });
  return rows.sort((a, b) => (a.level === null) - (b.level === null) || a.problems - b.problems);
}

/** The lint section proposed: { lint: { severity } }, in the rows' order. */
export const proposed = (rows) => ({ lint: { severity: Object.fromEntries(rows.filter((r) => r.level).map((r) => [r.rule, r.level])) } });

/** What lint --suggest-config prints: the section, a table of rules, then each warning rule's problems as `line` prints them. */
export function suggestionText(rows, problems, line) {
  const table = rows.map((r) => `${r.level === 'off' ? '# ' : '  '}${r.rule.padEnd(22)}${`${r.problems}`.padStart(8)}  ${r.level ?? `left out: needs ${r.needs}`}`);
  const fixNow = rows.filter((r) => r.level === 'warning').map((r) => `\n${r.rule}, ${plural(r.problems, 'problem')} to fix now:\n${problems.filter((p) => p.rule === r.rule).map(line).join('')}`);
  return `${JSON.stringify(proposed(rows), null, 2)}\n\n  ${'rule'.padEnd(22)}${'problems'.padStart(8)}  proposed\n${table.join('\n')}\n${fixNow.join('')}`;
}

/** The portable-doc.json --write merges into: --config's file, else the nearest from `from`, else a new one in `from`. */
export const configTarget = (opts, from) => (opts.configFile !== undefined ? path.resolve(opts.configFile) : (findConfig(from) ?? path.join(path.resolve(from), CONFIG_FILE)));

/** Merge the proposed severities into `file`'s lint.severity, the ones it already sets kept; the rest of the file as it was. { added, kept }. */
export function writeSuggestion(file, rows, from) {
  let data = {};
  let text = null;
  if (fs.existsSync(file)) {
    readConfig(from, { file }); // a config with a mistake is named before anything is added to it
    text = fs.readFileSync(file, 'utf8');
    data = parseJsonc(text);
  }
  const lint = isMap(data.lint) ? data.lint : {};
  const severity = isMap(lint.severity) ? { ...lint.severity } : {};
  const fresh = Object.entries(proposed(rows).lint.severity).filter(([rule]) => !Object.hasOwn(severity, rule));
  const added = fresh.length;
  for (const [rule, level] of fresh) severity[rule] = level;
  if (!added) return { added, kept: Object.keys(severity).length };
  // A file with comments keeps them: the new rules are added to its text in place.
  writeConfigKeeping(file, shown(path.relative(process.cwd(), file) || file), text, { ...data, lint: { ...lint, severity } }, ['lint', 'severity'], fresh);
  return { added, kept: Object.keys(severity).length - added };
}

/** The flags --suggest-config takes beside the files: --max, --write and the config ones; any other is a usage error. */
export function suggestFlags(opts) {
  const other = Object.keys(opts).find((k) => !['suggestConfig', 'max', 'write', 'noConfig', 'configFile', 'configProfile', 'include', 'exclude', 'maxWords', 'maxSentenceWords'].includes(k));
  if (other !== undefined) throw new UsageError('--suggest-config takes files or folders, --max, --write, --max-words, --max-sentence-words and the config flags only');
  if (opts.write && opts.noConfig) throw new UsageError('--write merges into portable-doc.json, so it cannot go with --no-config');
}
