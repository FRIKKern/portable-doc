// SPDX-License-Identifier: Apache-2.0
// `portable-doc translations [folder]`: a docs folder kept in several languages (guide.json beside
// guide.nb.json, or en/ beside nb/), each source doc paired with its translations: the ones missing,
// the sections a translation lacks or has extra, and (from git, run with no shell) the stale ones.
// translationsReport is shared with the MCP translations tool, which has no git.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { isHeading, levelOf } from '../block-walk.js';
import { docsAndNotes, isFolder } from '../check.js';
import { readConfig } from '../config.js';
import { parseJson } from '../json.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs, utf8Text } from '../shared.js';
import { shown } from '../words.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './rename.js';
import { LANG } from './strings.js';

export const order = 7.656;
export const synopsis = '[folder]';
export const summary = 'list the translations of a docs folder that are missing, lack sections or are older than their source';
export const usage = `Usage: portable-doc translations [folder] [--source <lang>] [--json] [--check]

Pairs each source doc of the folder (default the working one) with its translations: guide.nb.json
and guide.de.json beside guide.json, or nb/guide.json beside en/guide.json when the folder holds a
folder named by the source language and others named by language tags. translations.layout in
portable-doc.json ("suffix" or "folders") says which. Prints a table per language with its done,
missing, incomplete and stale counts, then each problem: a translation missing for a language that
has others; the sections a translation lacks or has extra, headings matched by id, else by place
among the headings of the same level; and a stale translation, whose source has a commit after the
translation's newest commit that changed the source's words (git; skipped outside a git repository).
  --source <lang>  the source language (default en)
  --json           print { languages: [{ lang, done, missing, incomplete, stale }],
                   problems: [{ kind, lang, source, translation, lacks, extra, commit }] }
  --check          exit 1 when there is any problem
Exit: 0 listed, 1 --check found a problem, 2 usage error, unreadable folder, bad JSON or
not a doc.`;

export const flags = { '--source': 'source=', '--json': 'json', '--check': 'check' };
export const LAYOUTS = ['suffix', 'folders'];

const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const SUFFIX = /^(.*)\.([A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*)\.json$/;
const blocksOf = (doc) => (Array.isArray(doc) ? doc : isMap(doc) && Array.isArray(doc.blocks) ? doc.blocks : []);
const textOf = (blocks) => {
  try {
    return toPlainText(blocks).trim();
  } catch {
    return '';
  }
};

/** Which docs of `given` (relative, / between folders) are sources and which their translations, sources in name order: { langs, sources: [{ name, translations: { lang: name } }] }. */
export function pairsOf(given, source = 'en', layout = undefined) {
  const names = [...given].sort();
  const top = (n) => n.split('/')[0];
  const rest = (n) => n.slice(n.indexOf('/') + 1);
  const inSource = names.filter((n) => n.includes('/') && top(n) === source);
  const mirrored = new Set(inSource.map(rest));
  const folders = [...new Set(names.filter((n) => n.includes('/')).map(top))].filter((t) => t !== source && LANG.test(t) && names.some((n) => top(n) === t && mirrored.has(rest(n))));
  if (layout === 'folders' || (layout === undefined && folders.length)) {
    const langs = folders.sort();
    return { langs, sources: inSource.map((name) => ({ name, translations: Object.fromEntries(langs.map((l) => [l, `${l}/${rest(name)}`])) })) };
  }
  const have = new Set(names);
  const found = names.map((n) => SUFFIX.exec(n)).filter((m) => m && m[2] !== source && (have.has(`${m[1]}.json`) || have.has(`${m[1]}.${source}.json`)));
  const translated = new Set(found.map((m) => m[0]));
  const langs = [...new Set(found.map((m) => m[2]))].sort();
  const sources = new Map();
  for (const name of names.filter((n) => !translated.has(n))) {
    const m = SUFFIX.exec(name);
    const key = m && m[2] === source ? m[1] : name.slice(0, -'.json'.length);
    if (!sources.has(key) || name === `${key}.json`) sources.set(key, name);
  }
  return { langs, sources: [...sources].map(([key, name]) => ({ name, translations: Object.fromEntries(langs.map((l) => [l, `${key}.${l}.json`])) })) };
}

/** A doc's headings in reading order, those inside section blocks too: [{ id, level, text }]. */
function headingsOf(blocks, out = [], depth = 0) {
  for (const b of blocks) {
    if (!isMap(b) || typeof b.type !== 'string') continue;
    if (isHeading(b)) out.push({ id: typeof b.id === 'string' ? b.id : null, level: levelOf(b), text: textOf([b]) });
    else if (Array.isArray(b.blocks) && depth < 50) headingsOf(b.blocks, out, depth + 1);
  }
  return out;
}

/** The headings of `source` the translation lacks and those it has extra: matched by id, the rest by place among the headings of their level. */
export function sectionGaps(source, translation) {
  const [a, b] = [headingsOf(blocksOf(source)), headingsOf(blocksOf(translation))];
  const ids = (list) => new Set(list.map((h) => h.id).filter(Boolean));
  const [inA, inB] = [ids(a), ids(b)];
  const restA = a.filter((h) => !(h.id && inB.has(h.id)));
  const restB = b.filter((h) => !(h.id && inA.has(h.id)));
  const lacks = new Set();
  const extra = new Set();
  for (const level of new Set([...restA, ...restB].map((h) => h.level))) {
    const [x, y] = [restA.filter((h) => h.level === level), restB.filter((h) => h.level === level)];
    x.slice(y.length).forEach((h) => lacks.add(h));
    y.slice(x.length).forEach((h) => extra.add(h));
  }
  return { lacks: a.filter((h) => lacks.has(h)), extra: b.filter((h) => extra.has(h)) };
}

/**
 * { languages, problems } for `docs`, a Map of name to doc (relative names, / between folders), as
 * translations --json gives them. `staleOf(source, translation)` gives the commit that left a
 * translation behind, or null; the MCP tool has none.
 */
export function translationsReport(docs, { source = 'en', layout, staleOf = () => null } = {}) {
  const { langs, sources } = pairsOf([...docs.keys()], source, layout);
  const rows = new Map(langs.map((lang) => [lang, { lang, done: 0, missing: 0, incomplete: 0, stale: 0 }]));
  const problems = [];
  for (const { name, translations } of sources) {
    for (const lang of langs) {
      const row = rows.get(lang);
      const translation = translations[lang];
      if (!docs.has(translation)) {
        row.missing++;
        problems.push({ kind: 'missing', lang, source: name, translation });
        continue;
      }
      const { lacks, extra } = sectionGaps(docs.get(name), docs.get(translation));
      if (lacks.length || extra.length) problems.push({ kind: 'incomplete', lang, source: name, translation, lacks, extra });
      const commit = staleOf(name, translation);
      if (commit) problems.push({ kind: 'stale', lang, source: name, translation, commit });
      row.incomplete += lacks.length || extra.length ? 1 : 0;
      row.stale += commit ? 1 : 0;
      row.done += !(lacks.length || extra.length || commit) ? 1 : 0;
    }
  }
  return { languages: [...rows.values()], problems };
}

// git's stdout, or null when git fails, is not installed or the folder is no repository.
function git(args, cwd) {
  try {
    return execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 });
  } catch {
    return null;
  }
}

/** The words of `file` at commit `rev` (its title and blocks as plain text), or null where it is not there or not a doc. */
function wordsAt(rev, file) {
  const bytes = git(['cat-file', 'blob', `${rev}:./${path.basename(file)}`], path.dirname(file));
  if (bytes === null || bytes.length > MAX_DOC_BYTES) return null;
  try {
    const parsed = parseJson(utf8Text(bytes).replace(/^﻿/, ''));
    return parsed.ok ? `${isMap(parsed.value) && typeof parsed.value.title === 'string' ? parsed.value.title : ''}\n${textOf(blocksOf(parsed.value))}` : null;
  } catch {
    return null;
  }
}

/** The short hash of the newest commit to `source`, after `translation`'s newest, that changed its words; null when none or outside git. */
function staleOf(source, translation) {
  const last = git(['log', '-1', '--format=%H', '--', `./${path.basename(translation)}`], path.dirname(translation))?.toString().trim();
  if (!last) return null;
  const newer = git(['log', '--format=%H %h', `${last}..HEAD`, '--', `./${path.basename(source)}`], path.dirname(source));
  for (const line of (newer?.toString() ?? '').split('\n').filter(Boolean).slice(0, 100)) {
    const [commit, short] = line.split(' ');
    if (wordsAt(commit, source) !== wordsAt(`${commit}^`, source)) return short;
  }
  return null;
}

const named = (h) => `"${shown(h.text || h.id || '')}" (level ${h.level})`;
function problemLine(p) {
  if (p.kind === 'missing') return `missing     ${p.lang}  ${shown(p.translation)}: no translation of ${shown(p.source)}`;
  if (p.kind === 'stale') return `stale       ${p.lang}  ${shown(p.translation)}: ${shown(p.source)} changed in ${p.commit} after it`;
  const parts = [p.lacks.length ? `lacks ${p.lacks.map(named).join(', ')}` : '', p.extra.length ? `has extra ${p.extra.map(named).join(', ')}` : ''];
  return `incomplete  ${p.lang}  ${shown(p.translation)} ${parts.filter(Boolean).join('; ')}`;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('give one folder');
  const folder = files[0] ?? '.';
  if (folder === '-') throw new UsageError('translations reads a folder, not stdin');
  if (fs.existsSync(folder) && !isFolder(folder)) throw new UsageError(`${shown(folder)} is a file; give the folder holding the docs and their translations`);
  const source = opts.source ?? 'en';
  if (!LANG.test(source)) throw new UsageError(`--source takes a language tag such as en or pt-BR, not "${shown(source)}"`);
  const config = readConfig(path.resolve(folder));
  const found = docsAndNotes(folder, config, []);
  if (found.length > MAX_DOCS) throw new UsageError(`${found.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  const nameOf = new Map(found.map((f) => [path.relative(folder, f).split(path.sep).join('/'), f]));
  const { langs, sources } = pairsOf([...nameOf.keys()], source, config?.translations?.layout);
  // Only the docs that have a translation, and their translations, are read.
  const wanted = new Set(langs.length ? sources.flatMap((s) => [s.name, ...Object.values(s.translations)]) : []);
  const docs = new Map();
  let failed = false;
  for (const [name, file] of nameOf) {
    if (!wanted.has(name)) continue;
    if (fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(file)} is over 32 MiB; give a folder without it`);
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
    } else docs.set(name, input.doc);
  }
  if (failed) return 2;
  const report = translationsReport(docs, { source, layout: config?.translations?.layout, staleOf: (s, t) => staleOf(nameOf.get(s), nameOf.get(t)) });
  if (opts.json) io.stdout(jsonText(report));
  else if (!report.languages.length) io.stdout(`no translations in ${shown(folder)}: no guide.<lang>.json beside a guide.json, and no language folder beside ${shown(source)}/\n`);
  else {
    const head = ['language', 'done', 'missing', 'incomplete', 'stale'];
    const rows = report.languages.map((l) => [l.lang, l.done, l.missing, l.incomplete, l.stale].map(String));
    const width = head.map((h, i) => rows.reduce((most, r) => Math.max(most, r[i].length), h.length));
    const line = (r) => `${r.map((c, i) => (i ? c.padStart(width[i]) : c.padEnd(width[i]))).join('  ')}\n`;
    io.stdout([head, ...rows].map(line).join('') + (report.problems.length ? `\n${report.problems.map((p) => `${problemLine(p)}\n`).join('')}` : ''));
  }
  return opts.check && report.problems.length ? 1 : 0;
}

export const readme = `## Translations

\`\`\`console
$ npx portable-doc translations docs
language  done  missing  incomplete  stale
de           1        1           0      0
nb           0        0           1      1

missing     de  setup.de.json: no translation of setup.json
incomplete  nb  guide.nb.json lacks "Tides" (level 2)
stale       nb  setup.nb.json: setup.json changed in 4f2a9c1 after it
\`\`\`

Teams keep docs in several languages, as \`guide.json\` beside \`guide.nb.json\`
and \`guide.de.json\`, or as \`en/\`, \`nb/\` and \`de/\` folders, and the
translations fall behind without anyone seeing it. \`translations\` pairs each
source doc with its translations, the layout found from the names (a folder
named by \`--source\`, default \`en\`, beside folders named by language tags, else
the \`.<lang>.json\` suffix) or set by \`translations.layout\` in
\`portable-doc.json\` (\`"suffix"\` or \`"folders"\`). It prints a table per
language, then each problem: a translation missing for a language other docs
have; the sections a translation lacks or has extra, headings matched by id,
else by place among the headings of the same level; and a stale translation,
whose source has a commit after the translation's newest one that changed the
source's words (a change of key order or spacing does not count; git runs with
no shell, and outside a git repository nothing is stale). \`--json\` prints
\`{ languages, problems }\`; \`--check\` exits 1 on any problem, for CI.`;
