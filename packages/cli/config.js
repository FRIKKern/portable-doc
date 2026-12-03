// SPDX-License-Identifier: Apache-2.0
// portable-doc.json: a team's lint choices and folders to skip, read once from the nearest file
// between the working folder and the git root, so they need not be typed on every run.

import fs from 'node:fs';
import path from 'node:path';
import { budgetWrong } from './budget.js';
import { HEADING_CASES } from './lint-case.js';
import { RULES } from './lint-core.js';
import { termsWrong } from './lint-terms.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

export const CONFIG_FILE = 'portable-doc.json';
const KEYS = ['lint', 'exclude', 'format', 'budget', 'lsp'];
const ON_SAVE = ['format', 'toc', 'fix'];
const LINT_KEYS = ['ignore', 'only', 'maxWords', 'maxSentenceWords', 'terms', 'headingCase'];

/** The nearest portable-doc.json from `from` up to the git root (the file system's root outside git), or null. */
export function findConfig(from = process.cwd()) {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    const file = path.join(dir, CONFIG_FILE);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
    if (fs.existsSync(path.join(dir, '.git')) || path.dirname(dir) === dir) return null;
  }
}

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v) => Array.isArray(v) && v.every((s) => typeof s === 'string' && s !== '');

/** A glob as a RegExp over a /-separated path: ** any folders, * and ? within one name. */
function globRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') (re += '(?:.*/)?'), (i += 2);
      else (re += '.*'), (i += 1);
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[\\^$.|+()[\]{}]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/**
 * The config in effect from `from`: { file, dir, lint: { ignore?, only?, maxWords?, maxSentenceWords?, terms?, headingCase? }, exclude: [glob], format: { canonical? }, budget, lsp: { onSave? } }, or null
 * when there is no file. lint.terms is the team's words, given as { "e-mail": "email" } or as the path, from the
 * file's folder, of a JSON file holding them; it comes back as the words. budget is check's size limits
 * ({ docWords?, docMinutes?, sectionWords?, sectionMinutes?, paths? }, as budget.js reads them), null when unset.
 * lsp.onSave is what portable-doc lsp does to a doc as it is saved: any of "format", "toc" and "fix". baseline is the path,
 * from the file's folder, of check's baseline file (null when unset). Checked strictly: bad JSON, an unknown key or rule, or a wrong value is a usage error naming the file.
 */
export function readConfig(from = process.cwd()) {
  const file = findConfig(from);
  if (!file) return null;
  const name = shown(path.relative(process.cwd(), file) || file);
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new UsageError(`${name}: cannot be read as JSON (${error.message})`);
  }
  // baseline names a file, so only the file on disk takes it (MCP's config holds values): check's --baseline.
  let baseline = null;
  if (isMap(data) && Object.hasOwn(data, 'baseline')) {
    ({ baseline, ...data } = data);
    if (!(typeof baseline === 'string' && baseline !== '')) throw new UsageError(`${name}: "baseline" must be the path, from its folder, of check's baseline file, such as "docs-baseline.json"`);
  }
  return { file, dir: fs.realpathSync(path.dirname(file)), ...parseConfig(data, name, file), baseline };
}

/**
 * A portable-doc.json already parsed, `data`, checked as readConfig checks the file: { lint, exclude, format, budget, lsp },
 * or a UsageError starting `name: `. A lint.terms path is read from `file`'s folder; with no `file` it must be the words.
 */
export function parseConfig(data, name = 'config', file = null) {
  const bad = (what) => new UsageError(`${name}: ${what}`);
  if (!isMap(data)) throw bad('must be an object such as { "lint": { "ignore": [] }, "exclude": [] }');
  for (const key of Object.keys(data)) if (!KEYS.includes(key)) throw bad(`unknown key "${shown(key)}"; the keys: ${KEYS.join(', ')}`);
  const lint = data.lint ?? {};
  if (!isMap(lint)) throw bad('"lint" must be an object');
  for (const key of Object.keys(lint)) if (!LINT_KEYS.includes(key)) throw bad(`unknown key "lint.${shown(key)}"; the lint keys: ${LINT_KEYS.join(', ')}`);
  for (const key of ['ignore', 'only']) {
    if (lint[key] === undefined) continue;
    if (!strings(lint[key])) throw bad(`"lint.${key}" must be a list of rule names`);
    for (const rule of lint[key]) if (!RULES.includes(rule)) throw bad(`unknown rule "${shown(rule)}" in lint.${key}; the rules: ${RULES.join(', ')}`);
  }
  if (lint.ignore !== undefined && lint.only !== undefined) throw bad('give lint.ignore or lint.only, not both');
  if (lint.maxWords !== undefined && !(Number.isInteger(lint.maxWords) && lint.maxWords >= 20)) throw bad('"lint.maxWords" must be a whole number from 20');
  if (lint.maxSentenceWords !== undefined && !(Number.isInteger(lint.maxSentenceWords) && lint.maxSentenceWords >= 10)) throw bad('"lint.maxSentenceWords" must be a whole number from 10');
  if (lint.headingCase !== undefined && !HEADING_CASES.includes(lint.headingCase)) throw bad('"lint.headingCase" must be "sentence" or "title"');
  if (lint.terms !== undefined) {
    let terms = lint.terms;
    if (typeof terms === 'string' && file) {
      try {
        terms = JSON.parse(fs.readFileSync(path.resolve(path.dirname(file), terms), 'utf8'));
      } catch (error) {
        throw bad(`lint.terms file ${shown(lint.terms)} cannot be read as JSON (${error.message})`);
      }
    }
    const wrong = termsWrong(terms);
    if (wrong) throw bad(shown(`"lint.terms" ${wrong}`));
    data = { ...data, lint: { ...lint, terms } };
  }
  const format = data.format ?? {};
  if (!isMap(format)) throw bad('"format" must be an object such as { "canonical": true }');
  for (const key of Object.keys(format)) if (key !== 'canonical') throw bad(`unknown key "format.${shown(key)}"; the format keys: canonical`);
  if (format.canonical !== undefined && typeof format.canonical !== 'boolean') throw bad('"format.canonical" must be true or false');
  const budget = data.budget ?? null;
  const budgetBad = budget === null ? null : budgetWrong(budget, true);
  if (budgetBad) throw bad(shown(budgetBad));
  const lsp = data.lsp ?? {};
  if (!isMap(lsp)) throw bad('"lsp" must be an object such as { "onSave": ["format"] }');
  for (const key of Object.keys(lsp)) if (key !== 'onSave') throw bad(`unknown key "lsp.${shown(key)}"; the lsp keys: onSave`);
  if (lsp.onSave !== undefined && !(Array.isArray(lsp.onSave) && lsp.onSave.every((s) => ON_SAVE.includes(s)) && new Set(lsp.onSave).size === lsp.onSave.length)) {
    throw bad(`"lsp.onSave" must be a list of ${ON_SAVE.map((s) => `"${s}"`).join(', ')}, each at most once`);
  }
  const exclude = data.exclude ?? [];
  if (!strings(exclude)) throw bad('"exclude" must be a list of globs, such as ["drafts/**"]');
  return { lint: data.lint ?? lint, exclude, format, budget, lsp };
}

/**
 * `opts` with the config's lint choices filled in where no flag gave one: --ignore or --only
 * on the command line replaces both of the file's rule lists, --max-words its maxWords and
 * --max-sentence-words its maxSentenceWords. Its terms
 * and headingCase are taken as they are, as no flag gives them.
 */
export function withLint(opts, config) {
  if (!config) return opts;
  const out = { ...opts };
  if (opts.ignore === undefined && opts.only === undefined) {
    if (config.lint.ignore) out.ignore = config.lint.ignore.join(',');
    if (config.lint.only) out.only = config.lint.only.join(',');
  }
  if (opts.maxWords === undefined && config.lint.maxWords !== undefined) out.maxWords = String(config.lint.maxWords);
  if (opts.maxSentenceWords === undefined && config.lint.maxSentenceWords !== undefined) out.maxSentenceWords = String(config.lint.maxSentenceWords);
  if (config.lint.terms) out.terms = config.lint.terms;
  if (config.lint.headingCase) out.headingCase = config.lint.headingCase;
  return out;
}

/**
 * Whether a walked file is left out by the config's exclude globs, held against its path from the
 * config's folder: a glob matching the path, or one of the folders on it, leaves it out.
 */
export function excluder(config) {
  if (!config?.exclude.length) return () => false;
  const globs = config.exclude.map((g) => globRegex(g.replace(/^\.\//, '').replace(/\/+$/, '')));
  return (file) => {
    const at = path.join(fs.realpathSync(path.dirname(path.resolve(file))), path.basename(file));
    const rel = path.relative(config.dir, at).split(path.sep).join('/');
    if (rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) return false;
    const parts = rel.split('/');
    return parts.some((_, i) => globs.some((g) => g.test(parts.slice(0, i + 1).join('/'))));
  };
}
