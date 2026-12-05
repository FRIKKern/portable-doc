// SPDX-License-Identifier: Apache-2.0
// `portable-doc translations [folder]`: a docs folder kept in several languages, as guide.json beside
// guide.nb.json or as en/, nb/ and de/ folders, checked for translations that are missing, lack or add
// sections, or are older than their source's words (git, run with no shell). MCP translations gives the
// same report from translationReport, without the git part.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { toPlainText } from '@portable-doc/text';
import { eachBlock, isHeading, levelOf } from '../block-walk.js';
import { isFolder, jsonFiles } from '../check.js';
import { readConfig } from '../config.js';
import { loadDoc } from '../load-doc.js';
import { UsageError, jsonText, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { fromTop } from './anchors.js';
import { MAX_DOCS, MAX_DOC_BYTES } from './rename.js';

export const order = 7.656;
export const synopsis = '[folder] [--source <lang>] [--json] [--check]';
export const summary = 'check a docs folder kept in several languages for missing, incomplete and stale translations';
export const usage = `Usage: portable-doc translations [folder] [--source <lang>] [--json] [--check]

Reads the .json docs under the folder (default the working one), kept in several languages either
as guide.json beside guide.nb.json and guide.de.json, or as top-level folders named by language
tags (en/, nb/, de/); portable-doc.json's translations.layout, "suffix" or "folders", overrides
the guess. Each source doc is paired with its translations, and for each language that has any:
missing, a source doc with no translation; incomplete, a translation lacking sections the source
has or holding extra ones (headings matched by id, else by place among headings of their level);
stale, a translation whose newest commit is older than the source's newest commit that changed
its words (git runs without a shell; skipped outside git). Prints a row per language with its
done, missing, incomplete and stale counts, then each problem. At most ${MAX_DOCS} docs.
  --source <lang>  the language the others are translated from (default en)
  --json   print { languages: [{ lang, done, missing, incomplete, stale }], problems: [{ kind, lang,
           source, translation, lacks?, extra?, commit? }] }
  --check  exit 1 on any problem
Exit: 0 listed, 1 a translation is missing, incomplete or stale under --check, 2 usage error,
unreadable file, bad JSON or not a doc.`;

export const flags = { '--source': 'source=', '--json': 'json', '--check': 'check' };

// A language tag as BCP 47 writes the common ones: en, nb, pt-BR, zh-Hant-TW.
const TAG = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;
const SUFFIX = /^(.+)\.([a-z]{2,3}(?:-[a-z0-9]{2,8})*)\.json$/i;
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The layout of `names` (paths from the folder, / between parts): folders when two or more top-level folders are language tags, the source's among them; else suffix. */
export function layoutOf(names, source) {
  const tops = new Set(names.filter((n) => n.includes('/')).map((n) => n.split('/')[0]).filter((t) => TAG.test(t)));
  return tops.size >= 2 && [...tops].some((t) => same(t, source)) ? 'folders' : 'suffix';
}

/** { sources: Map(key → name), langs: Map(lang → Map(key → name)) }: each source doc and each translation of it, by a key both share. */
function pairUp(names, source, layout) {
  const sources = new Map();
  const langs = new Map();
  const add = (lang, key, name) => (langs.get(lang) ?? langs.set(lang, new Map()).get(lang)).set(key, name);
  if (layout === 'folders') {
    for (const name of names) {
      const [top, ...rest] = name.split('/');
      if (!rest.length || !TAG.test(top)) continue;
      if (same(top, source)) sources.set(rest.join('/'), name);
      else add(top, rest.join('/'), name);
    }
    return { sources, langs };
  }
  // guide.json, or guide.en.json when en is the source, is the source; guide.nb.json a translation of it.
  for (const name of names) {
    const m = SUFFIX.exec(name);
    if (!m) sources.set(name.replace(/\.json$/i, ''), name);
    else if (same(m[2], source)) sources.set(m[1], name);
  }
  for (const name of names) {
    const m = SUFFIX.exec(name);
    if (m && !same(m[2], source) && sources.has(m[1])) add(m[2], m[1], name);
  }
  return { sources, langs };
}

/** Every language version of the doc `name` among `names`, paired as translationReport pairs them: [{ lang, name }], the source first, then the rest by language; [] when it has no translation. */
export function languageVersions(names, name, source = 'en', layout = null) {
  const { sources, langs } = pairUp(names, source, layout ?? layoutOf(names, source));
  const key = [...sources].find(([, n]) => n === name)?.[0] ?? [...langs.values()].flatMap((got) => [...got].filter(([, n]) => n === name).map(([k]) => k))[0];
  if (key === undefined || !sources.has(key)) return [];
  const others = [...langs.keys()].sort(byText).filter((lang) => langs.get(lang).has(key)).map((lang) => ({ lang, name: langs.get(lang).get(key) }));
  return others.length ? [{ lang: source, name: sources.get(key) }, ...others] : [];
}

function titleOf(block) {
  try {
    return toPlainText([block]).trim() || '(untitled)';
  } catch {
    return '(untitled)';
  }
}

/** A doc's headings, nested ones too, in order: [{ id, level, title }]. */
function headingsOf(doc) {
  const out = [];
  eachBlock(Array.isArray(doc) ? doc : doc?.blocks, (b) => {
    if (isHeading(b)) out.push({ id: typeof b.id === 'string' && b.id !== '' ? b.id : null, level: levelOf(b), title: titleOf(b) });
  });
  return out;
}

/** The sections `translation` lacks and has extra against `source`, by heading title: headings matched by id, then the rest by place among the unmatched headings of their level. */
export function sectionGaps(source, translation) {
  const [a, b] = [headingsOf(source), headingsOf(translation)];
  const [fromA, fromB] = [new Set(), new Set()];
  const ids = new Map();
  b.forEach((h, j) => h.id !== null && !ids.has(h.id) && ids.set(h.id, j));
  a.forEach((h, i) => {
    const j = h.id === null ? undefined : ids.get(h.id);
    if (j !== undefined && !fromB.has(j)) fromA.add(i), fromB.add(j);
  });
  const levels = (list, taken) => {
    const by = new Map();
    list.forEach((h, i) => taken.has(i) || (by.get(h.level) ?? by.set(h.level, []).get(h.level)).push(i));
    return by;
  };
  const rest = levels(b, fromB);
  for (const [level, is] of levels(a, fromA)) {
    const js = rest.get(level) ?? [];
    is.forEach((i, k) => k < js.length && (fromA.add(i), fromB.add(js[k])));
  }
  return { lacks: a.filter((_, i) => !fromA.has(i)).map((h) => h.title), extra: b.filter((_, j) => !fromB.has(j)).map((h) => h.title) };
}

/**
 * The translations of `docs` ([{ name, doc }], names paths from the folder) from the `source` language, in `layout`
 * (null: guessed by layoutOf): { layout, languages: [{ lang, done, missing, incomplete, stale }], problems }. Each
 * problem is { kind, lang, source, translation }: missing, incomplete with lacks and extra (section titles), or
 * stale with commit, from `staleOf(source, translation)` (a commit, or null when not stale or not known).
 */
export function translationReport(docs, source = 'en', layout = null, staleOf = () => null) {
  const names = docs.map((d) => d.name);
  const doc = new Map(docs.map((d) => [d.name, d.doc]));
  const used = layout ?? layoutOf(names, source);
  const { sources, langs } = pairUp(names, source, used);
  const keys = [...sources.keys()].sort(byText);
  const languages = [];
  const problems = [];
  for (const lang of [...langs.keys()].sort(byText)) {
    const row = { lang, done: 0, missing: 0, incomplete: 0, stale: 0 };
    const got = langs.get(lang);
    for (const key of keys) {
      const [from, name] = [sources.get(key), got.get(key)];
      if (name === undefined) {
        row.missing++;
        problems.push({ kind: 'missing', lang, source: from, translation: used === 'folders' ? `${lang}/${key}` : `${key}.${lang}.json` });
        continue;
      }
      const gaps = sectionGaps(doc.get(from), doc.get(name));
      const incomplete = gaps.lacks.length > 0 || gaps.extra.length > 0;
      if (incomplete) row.incomplete++, problems.push({ kind: 'incomplete', lang, source: from, translation: name, ...gaps });
      const commit = staleOf(from, name);
      if (commit) row.stale++, problems.push({ kind: 'stale', lang, source: from, translation: name, commit });
      if (!incomplete && !commit) row.done++;
    }
    languages.push(row);
  }
  return { layout: used, languages, problems };
}

// git's stdout as text, run in `cwd` with no shell; null when git fails or is not installed.
function git(args, cwd) {
  try {
    return execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 30 }).toString('utf8');
  } catch {
    return null;
  }
}

// How far back a source's history is read for its last change of words.
const MAX_COMMITS = 200;

/** staleOf for translationReport over the files under `folder`, read from git; null outside a git repository. */
function gitStaleness(folder) {
  const top = git(['rev-parse', '--show-toplevel'], folder)?.trim();
  if (!top) return null;
  const rel = (name) => fromTop(top, path.join(folder, name));
  const wordsAt = (commit, file) => {
    const text = git(['show', `${commit}:${file}`], top);
    try {
      const doc = JSON.parse(text);
      return toPlainText(Array.isArray(doc) ? doc : doc.blocks).split(/\s+/).filter(Boolean).join(' ');
    } catch {
      return null;
    }
  };
  const changed = new Map();
  // The newest commit that changed a source's words: a key-order or layout change is not one.
  const wordsCommit = (file) => {
    if (changed.has(file)) return changed.get(file);
    const log = (git(['log', `--max-count=${MAX_COMMITS}`, '--format=%H', '--', file], top) ?? '').split('\n').filter(Boolean);
    let found = log.at(-1) ?? null;
    for (let i = 0; i + 1 < log.length; i++) {
      if (wordsAt(log[i], file) !== wordsAt(log[i + 1], file)) {
        found = log[i];
        break;
      }
    }
    changed.set(file, found);
    return found;
  };
  return (from, name) => {
    const words = wordsCommit(rel(from));
    const last = git(['log', '-1', '--format=%H', '--', rel(name)], top)?.trim();
    if (!words || !last) return null;
    return git(['merge-base', '--is-ancestor', words, last], top) === null ? words.slice(0, 7) : null;
  };
}

function reportText(report, source) {
  if (!report.languages.length) return `no translations found (layout ${report.layout}, source ${shown(source)})\n`;
  const head = ['lang', 'done', 'missing', 'incomplete', 'stale'];
  const rows = report.languages.map((l) => [shown(l.lang), `${l.done}`, `${l.missing}`, `${l.incomplete}`, `${l.stale}`]);
  const widths = head.map((h, i) => rows.reduce((w, r) => Math.max(w, r[i].length), h.length));
  const line = (cells) => `${cells.map((c, i) => (i === cells.length - 1 ? c : c.padEnd(widths[i]))).join('  ')}\n`;
  const list = (titles) => titles.map((t) => `"${shown(t)}"`).join(', ');
  const detail = (p) =>
    p.kind === 'missing' ? `no translation of ${shown(p.source)}`
      : p.kind === 'stale' ? `${shown(p.source)} changed its words in ${p.commit}`
        : [p.lacks.length ? `lacks ${list(p.lacks)}` : '', p.extra.length ? `extra ${list(p.extra)}` : ''].filter(Boolean).join('; ');
  const problems = report.problems.map((p) => `${p.kind.padEnd(10)}  ${shown(p.lang)}  ${shown(p.translation)}  ${detail(p)}\n`);
  return `layout ${report.layout}, source ${shown(source)}\n${line(head)}${rows.map(line).join('')}${problems.length ? `\n${problems.join('')}` : ''}`;
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('translations takes one folder');
  const folder = files[0] ?? '.';
  if (folder === '-' || !isFolder(folder)) throw new UsageError(`${shown(folder)} is not a folder; translations reads a folder of docs`);
  const source = opts.source ?? 'en';
  if (!TAG.test(source)) throw new UsageError(`--source ${shown(source)} is not a language tag such as en or pt-BR`);
  const config = readConfig(path.resolve(folder));
  const inputs = jsonFiles(folder, config);
  if (inputs.length > MAX_DOCS) throw new UsageError(`${inputs.length} docs, more than ${MAX_DOCS}; give a smaller folder`);
  const docs = [];
  let failed = false;
  for (const file of inputs) {
    if (fs.statSync(file).size > MAX_DOC_BYTES) throw new UsageError(`${shown(file)} is over 32 MiB; give a folder without it`);
    const input = await loadDoc(file, io);
    if (input.failure) {
      failed = true;
      io.stderr(`${input.name}: ${input.failure.message}\n`);
      continue;
    }
    docs.push({ name: path.relative(folder, file).split(path.sep).join('/'), doc: input.doc });
  }
  const staleOf = gitStaleness(folder);
  if (!staleOf) io.stderr(`${shown(folder)} is not in a git repository: stale translations not checked\n`);
  // portable-doc.json's translations.layout, checked by its reader, wins over the guess.
  const report = translationReport(docs, source, config?.translations?.layout ?? null, staleOf ?? undefined);
  io.stdout(opts.json ? jsonText({ languages: report.languages, problems: report.problems }) : reportText(report, source));
  if (failed) return 2;
  return opts.check && report.problems.length ? 1 : 0;
}

export const readme = `## Translations

\`\`\`console
$ npx portable-doc translations docs
layout suffix, source en
lang  done  missing  incomplete  stale
de    0     1        0           1
nb    1     0        1           0

missing     de  faq.de.json  no translation of faq.json
stale       de  guide.de.json  guide.json changed its words in 3f2a9c1
incomplete  nb  guide.nb.json  lacks "Upgrading"
\`\`\`

Docs kept in several languages fall behind quietly. \`translations\` reads a
folder kept as \`guide.json\` beside \`guide.nb.json\` and \`guide.de.json\`, or as
top-level \`en/\`, \`nb/\` and \`de/\` folders named by language tags (\`portable-doc.json\`'s
\`translations.layout\`, \`"suffix"\` or \`"folders"\`, overrides the guess), pairs
each source doc (\`--source\`, default \`en\`) with its translations and, for each
language that has any, names the source docs with no translation, the
translations lacking sections the source has or holding extra ones (headings
matched by id, else by place among the headings of their level), and, in a git
repository, the translations whose newest commit is older than the source's
newest commit that changed its words; a commit that only reorders keys or
re-indents does not count. git runs without a shell.

\`--check\` exits 1 on any problem, for CI. \`--json\` prints \`{ languages, problems }\`;
the MCP \`translations\` tool gives the same for docs sent to it, without the git part.`;
