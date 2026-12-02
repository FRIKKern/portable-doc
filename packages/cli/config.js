// SPDX-License-Identifier: Apache-2.0
// portable-doc.json: a team's lint choices and folders to skip, read once from the nearest file
// between the working folder and the git root, so they need not be typed on every run.

import fs from 'node:fs';
import path from 'node:path';
import { budgetWrong } from './budget.js';
import { HEADING_CASES } from './lint-case.js';
import { RULES } from './lint-core.js';
import { termsWrong } from './lint-terms.js';
import { UsageError, closest } from './shared.js';
import { shown } from './words.js';

export const CONFIG_FILE = 'portable-doc.json';
/** The keys the reader takes, at the top, in lint and in format; config-schema.js builds the file's JSON Schema from them. */
export const KEYS = ['lint', 'exclude', 'format', 'budget'];
export const LINT_KEYS = ['ignore', 'only', 'maxWords', 'maxSentenceWords', 'terms', 'headingCase'];
export const FORMAT_KEYS = ['canonical'];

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
 * The config in effect from `from`: { file, dir, lint: { ignore?, only?, maxWords?, maxSentenceWords?, terms?, headingCase? }, exclude: [glob], format: { canonical? }, budget }, or null
 * when there is no file. lint.terms is the team's words, given as { "e-mail": "email" } or as the path, from the
 * file's folder, of a JSON file holding them; it comes back as the words. budget is check's size limits
 * ({ docWords?, docMinutes?, sectionWords?, sectionMinutes?, paths? }, as budget.js reads them), null when unset. Checked strictly: bad JSON, an unknown key or rule, or a wrong value is a usage error naming the file.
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
  return { file, dir: fs.realpathSync(path.dirname(file)), ...parseConfig(data, name, file) };
}

/**
 * A portable-doc.json already parsed, `data`, checked as readConfig checks the file: { lint, exclude, format, budget },
 * or a UsageError starting `name: `. A lint.terms path is read from `file`'s folder; with no `file` it must be the words.
 * The error's `at` is the path of keys to the value at fault (deepest known), and `near`, for an unknown key, the closest one.
 */
export function parseConfig(data, name = 'config', file = null) {
  const bad = (what, at = [], near) => Object.assign(new UsageError(`${name}: ${what}`), { at, near });
  const unknown = (key, at, keys) => bad(`unknown key "${[...at, shown(key)].join('.')}"; the ${at.length ? `${at[0]} ` : ''}keys: ${keys.join(', ')}`, [...at, key], closest(key, keys));
  if (!isMap(data)) throw bad('must be an object such as { "lint": { "ignore": [] }, "exclude": [] }');
  for (const key of Object.keys(data)) if (!KEYS.includes(key)) throw unknown(key, [], KEYS);
  const lint = data.lint ?? {};
  if (!isMap(lint)) throw bad('"lint" must be an object', ['lint']);
  for (const key of Object.keys(lint)) if (!LINT_KEYS.includes(key)) throw unknown(key, ['lint'], LINT_KEYS);
  for (const key of ['ignore', 'only']) {
    if (lint[key] === undefined) continue;
    if (!strings(lint[key])) throw bad(`"lint.${key}" must be a list of rule names`, ['lint', key]);
    lint[key].forEach((rule, i) => {
      if (!RULES.includes(rule)) throw bad(`unknown rule "${shown(rule)}" in lint.${key}; the rules: ${RULES.join(', ')}`, ['lint', key, String(i)], closest(rule, RULES));
    });
  }
  if (lint.ignore !== undefined && lint.only !== undefined) throw bad('give lint.ignore or lint.only, not both', ['lint', 'only']);
  if (lint.maxWords !== undefined && !(Number.isInteger(lint.maxWords) && lint.maxWords >= 20)) throw bad('"lint.maxWords" must be a whole number from 20', ['lint', 'maxWords']);
  if (lint.maxSentenceWords !== undefined && !(Number.isInteger(lint.maxSentenceWords) && lint.maxSentenceWords >= 10)) throw bad('"lint.maxSentenceWords" must be a whole number from 10', ['lint', 'maxSentenceWords']);
  if (lint.headingCase !== undefined && !HEADING_CASES.includes(lint.headingCase)) throw bad('"lint.headingCase" must be "sentence" or "title"', ['lint', 'headingCase']);
  if (lint.terms !== undefined) {
    let terms = lint.terms;
    if (typeof terms === 'string' && file) {
      try {
        terms = JSON.parse(fs.readFileSync(path.resolve(path.dirname(file), terms), 'utf8'));
      } catch (error) {
        throw bad(`lint.terms file ${shown(lint.terms)} cannot be read as JSON (${error.message})`, ['lint', 'terms']);
      }
    }
    const wrong = termsWrong(terms);
    if (wrong) throw bad(shown(`"lint.terms" ${wrong}`), ['lint', 'terms']);
    data = { ...data, lint: { ...lint, terms } };
  }
  const format = data.format ?? {};
  if (!isMap(format)) throw bad('"format" must be an object such as { "canonical": true }', ['format']);
  for (const key of Object.keys(format)) if (!FORMAT_KEYS.includes(key)) throw unknown(key, ['format'], FORMAT_KEYS);
  if (format.canonical !== undefined && typeof format.canonical !== 'boolean') throw bad('"format.canonical" must be true or false', ['format', 'canonical']);
  const budget = data.budget ?? null;
  const budgetBad = budget === null ? null : budgetWrong(budget, true);
  if (budgetBad) throw bad(shown(budgetBad), budgetAt(budget, budgetBad));
  const exclude = data.exclude ?? [];
  if (!strings(exclude)) throw bad('"exclude" must be a list of globs, such as ["drafts/**"]', ['exclude']);
  return { lint: data.lint ?? lint, exclude, format, budget };
}

// The keys to what budgetWrong found at fault in `budget`: the first quoted "budget..." it names, walked down
// the budget's own keys (a paths folder may hold dots); as deep as they reach.
function budgetAt(budget, wrong) {
  const named = /"(budget(?:\.[^"]*)?)"/.exec(wrong)?.[1] ?? 'budget';
  const at = ['budget'];
  let rest = named.slice('budget'.length);
  for (let node = budget; rest.startsWith('.') && isMap(node); ) {
    const key = Object.keys(node).filter((k) => rest === `.${k}` || rest.startsWith(`.${k}.`)).sort((a, b) => b.length - a.length)[0];
    if (key === undefined) break;
    at.push(key);
    rest = rest.slice(key.length + 1);
    node = node[key];
  }
  return at;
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
