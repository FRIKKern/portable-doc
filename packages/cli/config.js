// SPDX-License-Identifier: Apache-2.0
// portable-doc.json: a team's lint choices and folders to skip, read once from the nearest file
// between the working folder and the git root, so they need not be typed on every run.

import fs from 'node:fs';
import path from 'node:path';
import { PROFILES, withExtends } from './config-extends.js';
import { parseConfig as parseWith } from './config-parse.js';
import { dictionaryWords, spellingSet } from './lint-spelling.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

export const CONFIG_FILE = 'portable-doc.json';
export { DEBOUNCE_MAX, FORMAT_KEYS, KEYS, LINT_KEYS, LSP_KEYS, ON_SAVE, OVERDUE_SETTINGS, SEVERITIES } from './config-parse.js';

/** The nearest portable-doc.json from `from` up to the git root (the file system's root outside git), or null. */
export function findConfig(from = process.cwd()) {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    const file = path.join(dir, CONFIG_FILE);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
    if (fs.existsSync(path.join(dir, '.git')) || path.dirname(dir) === dir) return null;
  }
}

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

const isFile = (file) => fs.existsSync(file) && fs.statSync(file).isFile();

/**
 * The config in effect from `from`: { file, dir, lint: { ignore?, only?, maxWords?, maxSentenceWords?, terms?, headingCase?, dictionaries?, words?, severity?, tags?, domains? }, exclude: [glob], format: { canonical? }, budget, lsp: { onSave?, overdue?, debounceMs?, maxProblems? }, baseline }, or null
 * when there is no file. lint.terms is the team's words, given as { "e-mail": "email" } or as the path, from the
 * file's folder, of a JSON file holding them; it comes back as the words. budget is check's size limits
 * ({ docWords?, docMinutes?, sectionWords?, sectionMinutes?, paths? }, as budget.js reads them), null when unset.
 * lsp.onSave is what portable-doc lsp does to a doc as it is saved: any of "format", "toc" and "fix". baseline is the path,
 * from the file's folder, of the baseline check reads as --baseline, null when unset. templates is the
 * folder of the team's own templates for `new --template NAME`, resolved from the file's folder, null when unset. index is the
 * index file search reads as --index, resolved from the file's folder, null when unset. references is the
 * doc whose block ids check's links check resolves [@key] citations against, resolved from the file's folder, null when unset. journal is the
 * folder new --daily writes the day's note into, resolved from the file's folder, null when unset. extends, a profile or a shared
 * file (sharedConfig), is merged under the file's own keys first, so every reader gets the merged settings. Checked strictly: bad JSON, an unknown key or rule, or a wrong value is a usage error naming the file.
 * `file` (--config) is read in place of the one found; `profile` (--config-profile), strict, relaxed or a shared file's path from
 * the working folder, is merged under the whole chain, and with no file is the config alone (file null, dir `from`). A file
 * that cannot be read or an unknown profile is a usage error.
 */
export function readConfig(from = process.cwd(), { file: given, profile } = {}) {
  if (profile !== undefined && !Object.hasOwn(PROFILES, profile) && !isFile(path.resolve(profile))) throw new UsageError(`--config-profile ${shown(profile)} is neither ${Object.keys(PROFILES).join(' nor ')} nor a portable-doc.json that can be read`);
  if (given !== undefined && !isFile(path.resolve(given))) throw new UsageError(`--config ${shown(given)} cannot be read: no such file`);
  const file = given === undefined ? findConfig(from) : path.resolve(given);
  if (!file && profile === undefined) return null;
  // --config-profile with no portable-doc.json: the profile alone, read as a file in the folder the search started from.
  const real = file ? fs.realpathSync(file) : path.join(fs.realpathSync(from), CONFIG_FILE);
  const name = file ? shown(path.relative(process.cwd(), file) || file) : '--config-profile';
  let data = {};
  if (file) {
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new UsageError(`${name}: cannot be read as JSON (${error.message})`);
    }
  }
  const load = sharedConfig(repoRoot(path.dirname(real)), path.dirname(real));
  let merged = withExtends(data, real, name, load);
  // --config-profile: merged under the whole chain, as an extends at its top would be, so the file's own keys win.
  if (profile !== undefined) merged = withExtends({ ...merged, extends: Object.hasOwn(PROFILES, profile) ? profile : path.relative(path.dirname(real), path.resolve(profile)) }, real, name, load);
  const parsed = parseConfig(merged, name, file);
  const base = path.dirname(file ?? real);
  const fromBase = (p) => (p === null ? null : path.resolve(base, p));
  return { file, dir: file ? fs.realpathSync(base) : base, ...parsed, templates: fromBase(parsed.templates), index: fromBase(parsed.index), references: fromBase(parsed.references), journal: fromBase(parsed.journal), profile: profile ?? null };
}

/** The flags check, lint, watch and report read portable-doc.json by, parsed one way for all four. */
export const CONFIG_FLAGS = { '--no-config': 'noConfig', '--config': 'config=', '--config-profile': 'configProfile=' };

/** Their option lines, the same in the four commands' usage. */
export const CONFIG_USAGE = `  --config <file>  for this run, read this portable-doc.json instead of the one found above the docs,
           its extends followed and its paths read from its own folder
  --config-profile <profile>  for this run, merge strict, relaxed or a shared portable-doc.json under the
           config in effect, as an extends at the top of its chain would be: the file's own keys win`;

/** The config a run of check, lint, watch or report reads from `from`: none with --no-config, else readConfig with --config and --config-profile. */
export function configFor(opts, from = process.cwd()) {
  const other = opts.config !== undefined ? '--config' : opts.configProfile !== undefined ? '--config-profile' : null;
  if (opts.noConfig && other) throw new UsageError(`${other} cannot go with --no-config, which leaves portable-doc.json out`);
  return opts.noConfig ? null : readConfig(from, { file: opts.config, profile: opts.configProfile });
}

/** Whether `rel`, a path.relative from the repo root, leaves it: ..team.json is a file inside. */
const outside = (rel) => rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);

/** The folder at or above `dir` holding .git, the repo's root; `dir` itself outside git. */
function repoRoot(dir) {
  let root = dir;
  while (!fs.existsSync(path.join(root, '.git')) && path.dirname(root) !== root) root = path.dirname(root);
  return fs.existsSync(path.join(root, '.git')) ? root : dir;
}

// The keys holding a path from their file's folder: a shared config's are moved to the folder of the file extending it.
const PATH_KEYS = ['baseline', 'templates', 'index', 'references', 'journal'];

/**
 * extends' loader for withExtends: a relative path, from the naming file's folder, to a portable-doc.json under
 * `root`, read and checked strictly. Nothing is fetched. Its paths come back from `dir` (the repo config's folder)
 * and its lint.terms as the words.
 */
function sharedConfig(root, dir) {
  const nameOf = (file) => shown(path.relative(process.cwd(), file) || file);
  return (value, from) => {
    const refuse = (why) => new UsageError(`${nameOf(from)}: extends ${shown(value)} ${why}`);
    if (path.isAbsolute(value) || /^[a-z][a-z\d+.-]*:/i.test(value)) throw refuse('must be "strict", "relaxed" or a path from this file\'s folder; nothing is fetched');
    let real;
    try {
      real = fs.realpathSync(path.resolve(path.dirname(from), value));
    } catch (error) {
      throw refuse(`cannot be read (${error.code ?? error.message})`);
    }
    const rel = path.relative(root, real);
    if (outside(rel)) throw refuse('is outside the repo');
    if (!fs.statSync(real).isFile()) throw refuse('is not a file');
    const name = nameOf(real);
    let data;
    try {
      data = JSON.parse(fs.readFileSync(real, 'utf8'));
    } catch (error) {
      throw new UsageError(`${name}: cannot be read as JSON (${error.message})`);
    }
    const { lint } = parseConfig(data, name, real);
    const moved = (p) => path.relative(dir, path.resolve(path.dirname(real), p)) || '.';
    const out = { ...data };
    for (const key of PATH_KEYS) if (typeof out[key] === 'string') out[key] = moved(out[key]);
    if (out.lint?.terms !== undefined || out.lint?.dictionaries !== undefined) {
      out.lint = { ...out.lint, ...(lint.terms === undefined ? {} : { terms: lint.terms }) };
      if (out.lint.dictionaries) out.lint.dictionaries = out.lint.dictionaries.map((d) => (typeof d === 'string' ? moved(d) : d));
    }
    return { file: real, name, data: out };
  };
}

/**
 * A portable-doc.json already parsed, `data`, checked as readConfig checks the file (config-parse.js):
 * { lint, exclude, format, budget, lsp, baseline, templates, index, references, journal }, or a UsageError starting `name: ` with `at` and `near` as there.
 * A lint.terms path is read from `file`'s folder; with no `file` it must be the words.
 */
export function parseConfig(data, name = 'config', file = null) {
  const readTerms = file ? (terms) => JSON.parse(fs.readFileSync(path.resolve(path.dirname(file), terms), 'utf8')) : null;
  return parseWith(data, name, readTerms);
}

/**
 * `opts` with the config's lint choices filled in where no flag gave one: --ignore or --only
 * on the command line replaces both of the file's rule lists, --max-words its maxWords and
 * --max-sentence-words its maxSentenceWords. Its terms
 * and headingCase are taken as they are, as no flag gives them, and so are severity (lint.severity), tags (lint.tags) and domains (lint.domains).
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
  if (config.lint.dictionaries) Object.assign(out, dictionaryOf(config));
  if (config.lint.severity) out.severity = config.lint.severity;
  if (config.lint.tags) out.tags = config.lint.tags;
  if (config.lint.domains) out.domains = config.lint.domains;
  return out;
}

/** The most bytes lint.dictionaries' files may hold in all. */
export const MAX_DICTIONARY_BYTES = 50 * 1024 * 1024;
let loaded = { key: null, dictionary: null };

/**
 * The config's lint.dictionaries (files from its folder, under the git root, or lists of words) and
 * lint.words as { dictionary: one Set of folded words, dictionaryKey: what it was read from }. A run
 * reads the files once: the last Set is kept while the files, their sizes and times are the same.
 */
export function dictionaryOf(config) {
  const name = config.file ? shown(path.relative(process.cwd(), config.file) || config.file) : '--config-profile';
  const root = repoRoot(config.dir);
  const files = config.lint.dictionaries.map((d) => {
    if (typeof d !== 'string') return null;
    let real;
    try {
      real = fs.realpathSync(path.resolve(config.dir, d));
    } catch (error) {
      throw new UsageError(`${name}: lint.dictionaries file ${shown(d)} cannot be read (${error.code ?? error.message})`);
    }
    const rel = path.relative(root, real);
    if (outside(rel)) throw new UsageError(`${name}: lint.dictionaries file ${shown(d)} is not under the repo`);
    const stat = fs.statSync(real);
    if (!stat.isFile()) throw new UsageError(`${name}: lint.dictionaries file ${shown(d)} is not a file`);
    return { d, real, size: stat.size, time: stat.mtimeMs };
  });
  const key = JSON.stringify([files.map((f) => f && [f.real, f.size, f.time]), config.lint.dictionaries.filter((d) => typeof d !== 'string'), config.lint.words ?? []]);
  if (loaded.key === key) return { dictionary: loaded.dictionary, dictionaryKey: key };
  const bytes = files.reduce((sum, f) => sum + (f?.size ?? 0), 0);
  if (bytes > MAX_DICTIONARY_BYTES) throw new UsageError(`${name}: lint.dictionaries hold ${bytes} bytes, more than the ${MAX_DICTIONARY_BYTES} (50 MB) lint reads`);
  const lists = config.lint.dictionaries.map((d, i) => (typeof d === 'string' ? dictionaryWords(fs.readFileSync(files[i].real, 'utf8')) : d));
  loaded = { key, dictionary: spellingSet(lists, config.lint.words) };
  return { dictionary: loaded.dictionary, dictionaryKey: key };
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
