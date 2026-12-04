// SPDX-License-Identifier: Apache-2.0
// portable-doc.json: a team's lint choices and folders to skip, read once from the nearest file
// between the working folder and the git root, so they need not be typed on every run.

import fs from 'node:fs';
import path from 'node:path';
import { PROFILES, withSources } from './config-extends.js';
import { parseConfig as parseWith } from './config-parse.js';
import { dictionaryWords, spellingSet } from './lint-spelling.js';
import { limitsOf } from './lint-table-image.js';
import { UsageError } from './shared.js';
import { shown } from './words.js';

export const CONFIG_FILE = 'portable-doc.json';
export { DEBOUNCE_MAX, FORMAT_KEYS, KEYS, LINT_KEYS, LSP_KEYS, ON_SAVE, OVERDUE_SETTINGS, REDACT_KEYS, SEVERITIES, VERSIONS_KEYS } from './config-parse.js';

/** The nearest portable-doc.json from `from` up to the git root (the file system's root outside git), or null. */
export function findConfig(from = process.cwd()) {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    const file = path.join(dir, CONFIG_FILE);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
    if (fs.existsSync(path.join(dir, '.git')) || path.dirname(dir) === dir) return null;
  }
}

/** A glob as a RegExp over a /-separated path: ** any folders, * and ? within one name. */
export function globRegex(glob) {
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
 * The config in effect from `from`: { file, dir, lint: { ignore?, only?, maxWords?, maxSentenceWords?, terms?, headingCase?, dictionaries?, words?, severity?, tags?, domains?, headingMaxWords?, allowHosts?, dateFormat?, maxColumns?, maxCellWords?, maxKB? }, exclude: [glob], format: { canonical? }, budget, lsp: { onSave?, overdue?, debounceMs?, maxProblems? }, baseline }, or null
 * when there is no file. lint.terms is the team's words, given as { "e-mail": "email" } or as the path, from the
 * file's folder, of a JSON file holding them; it comes back as the words. budget is check's size limits
 * ({ docWords?, docMinutes?, sectionWords?, sectionMinutes?, paths? }, as budget.js reads them), null when unset.
 * lsp.onSave is what portable-doc lsp does to a doc as it is saved: any of "format", "toc" and "fix". baseline is the path,
 * from the file's folder, of the baseline check reads as --baseline, null when unset. templates is the
 * folder of the team's own templates for `new --template NAME`, resolved from the file's folder, null when unset. index is the
 * index file search reads as --index, resolved from the file's folder, null when unset. references is the
 * doc whose block ids check's links check resolves [@key] citations against, resolved from the file's folder, null when unset. journal is the
 * folder new --daily writes the day's note into, resolved from the file's folder, null when unset. versions is
 * { folders, latest }, the version folders from the file's folder (each must be one), oldest first, null when unset. extends, a profile or a shared
 * file (sharedConfig), is merged under the file's own keys first, so every reader gets the merged settings. Checked strictly: bad JSON, an unknown key or rule, or a wrong value is a usage error naming the file.
 * `choice`, a run's --config and --config-profile: `file` read in place of the nearest file, `profile` (strict, relaxed
 * or a shared file's path) merged under the end of its extends chain; with a profile and no file, the profile alone.
 */
export function readConfig(from = process.cwd(), choice = {}) {
  return readConfigSources(from, choice)?.config ?? null;
}

/** The vars of the portable-doc.json found from `file`'s folder (stdin, "-": the working folder), or null; output commands fill a doc's {{name}}s with them (vars.js). */
export const varsFor = (file) => readConfig(file === '-' ? process.cwd() : path.dirname(path.resolve(file)))?.vars ?? null;

/** The flags every command reading portable-doc.json takes, parsed one way: configOf reads what they ask for. */
export const CONFIG_FLAGS = { '--no-config': 'noConfig', '--config': 'configFile=', '--config-profile': 'configProfile=' };

/** --config's and --config-profile's two option lines, the same in each command's usage. */
export const CONFIG_HELP = `  --config <file>  for this run, read this portable-doc.json in place of the one found above the docs: its extends followed, its paths from its own folder
  --config-profile <profile>  for this run, strict, relaxed or a shared portable-doc.json merged under the config as an extends at the end of its chain: the config's own keys win`;

/** The config a command's `opts` ask for from `from` (readConfig's): null under --no-config, which --config and --config-profile cannot go with. */
export function configOf(opts, from = process.cwd()) {
  const given = opts.configFile !== undefined ? '--config' : opts.configProfile !== undefined ? '--config-profile' : null;
  if (!opts.noConfig) return readConfig(from, { file: opts.configFile, profile: opts.configProfile });
  if (given) throw new UsageError(`${given} cannot go with --no-config, which leaves portable-doc.json out`);
  return null;
}

/**
 * readConfig's { config } with, as `sources`, a Map from each dotted key its portable-doc.json or extends
 * chain set (lint.severity.heading-jump) to where: the file read, a shared file's real path, or profile:strict
 * or profile:relaxed. null when there is no file.
 */
export function readConfigSources(from = process.cwd(), { file: given, profile } = {}) {
  const file = given === undefined ? findConfig(from) : givenFile('--config', given);
  if (!file && profile === undefined) return null;
  const name = file ? shown(path.relative(process.cwd(), file) || file) : '--config-profile';
  let data = {};
  try {
    if (file) data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new UsageError(`${name}: cannot be read as JSON (${error.message})`);
  }
  // With no file, a --config-profile alone is the config, its paths from the folder it is read from.
  const real = file ? fs.realpathSync(file) : null;
  const dir = real ? path.dirname(real) : fs.existsSync(from) ? fs.realpathSync(from) : path.resolve(from);
  const load = sharedConfig(repoRoot(dir), dir);
  const base = profile === undefined ? null : Object.hasOwn(PROFILES, profile) ? { file: `profile:${profile}`, name: profile, data: PROFILES[profile].config } : load.read(givenFile('--config-profile', profile, ` is neither ${Object.keys(PROFILES).join(' nor ')} nor a file it can read`));
  const merged = withSources(data, real, name, load, base);
  const parsed = parseConfig(merged.data, name, file);
  const sources = new Map([...merged.sources].map(([key, from]) => [key, from === real ? file : from]));
  const at = (p) => (p === null ? null : path.resolve(file ? path.dirname(file) : dir, p));
  for (const folder of parsed.versions?.folders ?? []) {
    let stat = null;
    try {
      stat = fs.statSync(at(folder));
    } catch {
      /* not there */
    }
    if (!stat?.isDirectory()) throw Object.assign(new UsageError(`${name}: versions.folders names ${shown(folder)}, which is not a folder`), { at: ['versions', 'folders'] });
  }
  const config = { file, dir: file ? fs.realpathSync(path.dirname(file)) : dir, ...parsed, templates: at(parsed.templates), index: at(parsed.index), references: at(parsed.references), journal: at(parsed.journal), ...(profile === undefined ? {} : { profile }) };
  return { config, sources };
}

/**
 * `data`, a portable-doc.json's JSON as read (or typed) at `file`, shown as `name`, with its extends chain merged
 * as readConfig merges it: withSources' { data, sources } and `real`, the file's real path (its path when not on disk).
 */
export function configChain(data, file, name = shown(path.relative(process.cwd(), file) || file)) {
  let real;
  try {
    real = fs.realpathSync(file);
  } catch {
    real = path.resolve(file);
  }
  return { real, ...withSources(data, real, name, sharedConfig(repoRoot(path.dirname(real)), path.dirname(real))) };
}

/** The real path of the file `value` names for `flag`, from the working folder, or a UsageError saying why it cannot be read. */
function givenFile(flag, value, why = ' cannot be read') {
  let real;
  try {
    real = fs.realpathSync(path.resolve(value));
  } catch (error) {
    throw new UsageError(`${flag} ${shown(value)}${why} (${error.code ?? error.message})`);
  }
  if (!fs.statSync(real).isFile()) throw new UsageError(`${flag} ${shown(value)} is not a file`);
  return real;
}

/** Whether `rel`, a path.relative from the repo root, leaves it: ..team.json is a file inside. */
export const outside = (rel) => rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);

/** The folder at or above `dir` holding .git, the repo's root; `dir` itself outside git. */
export function repoRoot(dir) {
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
  const load = (value, from) => {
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
    return load.read(real);
  };
  // A shared file already found (`real`), read and checked, its paths moved to `dir`: also --config-profile's file.
  load.read = (real) => {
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
  return load;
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
 * and headingCase are taken as they are, as no flag gives them, and so are severity (lint.severity), tags (lint.tags), domains (lint.domains), headingMaxWords (lint.headingMaxWords), allowHosts (lint.allowHosts), table-wide's and image-heavy's limits (lint.maxColumns, lint.maxCellWords, lint.maxKB) and dateFormat (lint.dateFormat).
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
  if (config.lint.headingMaxWords !== undefined) out.headingMaxWords = config.lint.headingMaxWords;
  if (config.lint.allowHosts) out.allowHosts = config.lint.allowHosts;
  Object.assign(out, limitsOf(config.lint));
  if (config.lint.dateFormat) out.dateFormat = config.lint.dateFormat;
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
