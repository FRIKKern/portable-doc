// SPDX-License-Identifier: Apache-2.0
// `portable-doc check --github`'s job summary: when GitHub sets GITHUB_STEP_SUMMARY, a Markdown
// section appended to that file, so a failed run's page says what failed: pass or fail, a count per
// check, and the first problems with their file, line, check, rule and message.

import fs from 'node:fs';
import { md } from './check-markdown.js';
import { placer, spotOf } from './check-sarif.js';
import { failing } from './lint-severity.js';

/** The most problems the summary lists; the rest are counted. */
const SUMMARY_ROWS = 50;

const cell = (value) => md(value ?? '') || ' ';
const row = (cells) => `| ${cells.map(cell).join(' | ')} |\n`;

/**
 * check's problems ({ file, check, rule, path, message, line?, column? }) as the summary's Markdown.
 * `checks` are the checks that ran, `sources` maps each shown name to its file (to find a block's
 * line), `failed` is true when a file could not be read or fixed; `limit` caps the problems listed; `failOn`
 * is check --fail-on's value, so with error a run of warnings alone has passed.
 */
export function stepSummary(problems, checks, sources, failed, limit = SUMMARY_ROWS, failOn = 'warning') {
  const pass = !failed && !failing(problems, failOn);
  const names = problems.some((p) => p.check === 'read') ? [...checks, 'read'] : checks;
  const counts = names.map((c) => row([c, String(problems.filter((p) => p.check === c).length)])).join('');
  let out = `## portable-doc check: ${pass ? 'passed' : 'failed'}\n\n| Check | Problems |\n| --- | ---: |\n${counts}`;
  if (!problems.length) return `${out}\n${failed ? 'A file could not be checked; the log says which.' : 'Every check passed.'}\n\n`;
  const place = placer();
  const rows = problems.slice(0, limit).map((p) => {
    const spot = spotOf(p, sources.get(p.file) ?? p.file, place);
    return row([p.file, spot ? String(spot.line) : '', p.check, p.rule, p.path ? `${p.path}: ${p.message}` : p.message]);
  });
  out += `\n| File | Line | Check | Rule | Message |\n| --- | ---: | --- | --- | --- |\n${rows.join('')}`;
  const more = problems.length - limit;
  if (more > 0) out += `\n${more} more ${more === 1 ? 'problem' : 'problems'}, not listed.\n`;
  return `${out}\n`;
}

/**
 * Appends the summary to the file GITHUB_STEP_SUMMARY names in `env`; nothing when it is unset or empty.
 * Returns the error when the file cannot be written, else null.
 */
export function appendStepSummary(env, problems, checks, sources, failed, failOn = 'warning') {
  const file = env.GITHUB_STEP_SUMMARY;
  if (!file) return null;
  try {
    fs.appendFileSync(file, stepSummary(problems, checks, sources, failed, SUMMARY_ROWS, failOn));
    return null;
  } catch (error) {
    return error;
  }
}
