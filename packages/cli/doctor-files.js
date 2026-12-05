// SPDX-License-Identifier: Apache-2.0
// doctor's checks of what portable-doc.json names: the baseline, the check cache, the templates folder, the lint
// dictionaries, the search index and the lsp settings. Each is read by its own feature's reader, and each key is
// parsed alone, so one wrong key does not hide the others. A key the file leaves out gets no check.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { docsAndNotes } from './check.js';
import { readBaseline } from './check-baseline.js';
import { CACHE_FILE, readCache } from './check-cache.js';
import { dictionaryOf, findConfig, parseConfig, readConfig } from './config.js';
import { parseJsonc } from './config-jsonc.js';
import { isCurrent } from './commands/index.js';
import { INDEX_FORMAT } from './search-reader.js';
import { sameFile } from './shared.js';
import { teamTemplates, tooBig } from './team-templates.js';
import { fromTemplateFile } from './template-file.js';
import { shown } from './words.js';

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A word as a shell takes it: quoted when it holds anything but letters, digits and ./_- */
export const arg = (s) => (/^[\w./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
export const pass = (detail) => ({ ok: true, detail, fix: null });
export const fail = (detail, fix) => ({ ok: false, detail, fix });
const rel = (file) => path.relative(process.cwd(), file) || '.';

/**
 * The checks, as [name, check], for what the portable-doc.json in effect from `dir` names; none when there is no
 * file or it is not a JSON object (the config check reports that). `docs` is the docs folder, from `dir`.
 */
export function fileChecks(dir, docs) {
  const file = findConfig(dir);
  let raw;
  try {
    raw = file && parseJsonc(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
  if (!isMap(raw)) return [];
  const name = shown(rel(file));
  const from = path.dirname(file);
  const edit = `edit ${name} as the message says`;
  // One key of the file, parsed as readConfig parses it: the parsed value, or the failed check.
  const part = (data) => {
    try {
      return { parsed: parseConfig(data, name, file) };
    } catch (error) {
      return { failed: fail(error.message, edit) };
    }
  };
  const docsName = rel(path.resolve(dir, docs));
  const checks = [];
  if (raw.baseline !== undefined) checks.push(['baseline', () => baselineCheck(part({ baseline: raw.baseline }), from, docsName, name)]);
  if (fs.existsSync(path.join(from, CACHE_FILE))) checks.push(['cache', () => cacheCheck(path.join(from, CACHE_FILE))]);
  if (raw.templates !== undefined) checks.push(['templates', () => templatesCheck(part({ templates: raw.templates }), from, name)]);
  if (isMap(raw.lint) && raw.lint.dictionaries !== undefined) {
    const lint = { dictionaries: raw.lint.dictionaries, ...(raw.lint.words === undefined ? {} : { words: raw.lint.words }) };
    checks.push(['dictionaries', () => dictionariesCheck(part({ lint }), file, name)]);
  }
  if (raw.index !== undefined) checks.push(['index', () => indexCheck(part({ index: raw.index }), from, docsName)]);
  if (raw.lsp !== undefined) checks.push(['lsp', () => lspCheck(part({ lsp: raw.lsp }))]);
  return checks;
}

function baselineCheck({ parsed, failed }, from, docsName, name) {
  if (failed) return failed;
  const at = path.join(from, parsed.baseline);
  const read = readBaseline(at);
  if (read.error) return fail(read.error, `npx portable-doc check ${arg(docsName)} --write-baseline ${arg(rel(at))}, or edit "baseline" in ${name}`);
  return pass(`${shown(rel(at))} holds ${read.entries.length} ${read.entries.length === 1 ? 'problem' : 'problems'}`);
}

function cacheCheck(at) {
  const name = shown(rel(at));
  let why = '';
  readCache(at, null, { stderr: (line) => (why = line.replace(/; checking every doc\n$/, '').slice(`${shown(at)}: `.length)) });
  if (why.startsWith('is not')) return fail(`${name} ${why}`, `delete ${name}; check --cache writes a new one`);
  const git = spawnSync('git', ['-C', path.dirname(at), 'check-ignore', '-q', CACHE_FILE], { encoding: 'utf8' });
  const ignore = shown(rel(path.join(path.dirname(at), '.gitignore')));
  if (git.status === 1) return fail(`${name} is not git-ignored, so each check --cache run changes the checkout`, `add the line ${CACHE_FILE} to ${ignore}`);
  const kept = why ? `${why}, so check ignores it and writes it again` : 'check reads it';
  return pass(`${name}: ${kept}${git.status === 0 ? '; git-ignored' : ''}`);
}

function templatesCheck({ parsed, failed }, from, name) {
  if (failed) return failed;
  const folder = path.resolve(from, parsed.templates);
  const { templates, error } = teamTemplates({ templates: folder });
  if (error) return fail(error, `mkdir -p ${arg(rel(folder))}, or edit "templates" in ${name}`);
  const bad = [...templates.values()].map((f) => tooBig(f) ?? fromTemplateFile(rel(f)).error).filter(Boolean);
  const count = `${templates.size} ${templates.size === 1 ? 'template' : 'templates'} in ${shown(rel(folder))}`;
  if (!bad.length) return pass(`${count}, each passes validate`);
  return fail(`${count}, ${bad.length} new cannot use: ${bad[0].split('\n')[0]}`, `fix ${bad.length === 1 ? 'it' : 'each'} until npx portable-doc validate passes it, or move it out of ${shown(rel(folder))}`);
}

function dictionariesCheck({ parsed, failed }, file, name) {
  if (failed) return failed;
  try {
    const { dictionary } = dictionaryOf({ file, dir: fs.realpathSync(path.dirname(file)), lint: parsed.lint });
    return pass(`${parsed.lint.dictionaries.length} ${parsed.lint.dictionaries.length === 1 ? 'dictionary' : 'dictionaries'}, ${dictionary.size} words`);
  } catch (error) {
    return fail(error.message, `edit lint.dictionaries in ${name}: each file there, under the repo, and 50 MB at most in all`);
  }
}

function indexCheck({ parsed, failed }, from, docsName) {
  if (failed) return failed;
  const at = path.resolve(from, parsed.index);
  const fix = `npx portable-doc index ${arg(docsName)} -o ${arg(rel(at))}`;
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(at, 'utf8'));
  } catch (error) {
    return fail(`${shown(rel(at))}: cannot be read as an index (${error.code ?? shown(error.message)}), so search reads every doc`, fix);
  }
  if (saved?.format !== INDEX_FORMAT) return fail(`${shown(rel(at))} is not an index portable-doc index wrote`, fix);
  let config = null;
  try {
    config = readConfig(from);
  } catch {}
  const docs = docsAndNotes(docsName, config).filter((f) => !sameFile(f, at));
  if (!isCurrent(saved, docs)) return fail(`${shown(rel(at))} is stale: it was not written from the ${docs.length} docs in ${shown(docsName)} as they are now, so search reads every doc`, fix);
  return pass(`${shown(rel(at))} is current with the ${docs.length} docs in ${shown(docsName)}`);
}

function lspCheck({ parsed, failed }) {
  if (failed) return failed;
  const set = Object.entries(parsed.lsp).map(([k, v]) => `${k} ${Array.isArray(v) ? v.join(',') || 'none' : v}`);
  return pass(set.length ? `lsp.${set.join(', lsp.')}, each in range` : 'no lsp settings, the defaults hold');
}
