// SPDX-License-Identifier: Apache-2.0
// `portable-doc doctor`: check a repo's setup in one run (Node, portable-doc.json, the pre-commit hook, the editor's
// schema setting, the React build and the docs folder), one line each: ok, or the problem and the command that fixes it.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { CONFIG_FILE, excluder, findConfig, readConfig } from '../config.js';
import { UsageError, htmlMissing, parseArgs, parseDoc, stylesheet } from '../shared.js';
import { shown } from '../words.js';
import { arg, fail, fileChecks, pass } from '../doctor-files.js';
import { FIX_STEPS, fixSetup } from '../doctor-fix.js';
import { hookFile, isOurs } from './hook.js';

export const order = 1.2;
export const synopsis = '[folder] [--docs <folder>] [--fix [--dry-run] [--only <step>] [--yes]] [--json]';
export const summary = "check a repo's setup: Node, portable-doc.json, the hook, the editor schema, the React build and the docs";
export const usage = `Usage: portable-doc doctor [folder] [--docs <folder>] [--fix [--dry-run] [--only <step>] [--yes]] [--json]

Checks the folder's setup (default the working one) and prints one line per check: ok, or the
problem and the command that fixes it. Without --fix it writes nothing.
  node     the Node running it is at or above the version portable-doc's engines field asks
  config   portable-doc.json is found and its reader takes it
  hook     the git pre-commit hook is installed and runs portable-doc, as "hook status" reports
  editor   with a .vscode folder: its settings.json maps *.pdoc.json or the docs folder to a schema
  react    @portable-doc/react is built, as render --format html and slides need it
  docs     the docs folder is there; how many docs it holds and how many fail validate, counting
           at most its first 10,000 files
Then one check for each of these portable-doc.json names, read as the command that uses it reads it:
  baseline      check's baseline file is there and is a baseline
  cache         with .portable-doc-cache.json beside it: check can read it, and git ignores it
  templates     the templates folder is there and each template in it passes validate
  dictionaries  each lint.dictionaries file is there, under the repo, all of them 50 MB at most
  index         the search index is current with the docs folder's docs, or it is stale
  lsp           the lsp settings are known and in range
  --docs <folder>   the docs folder, inside the folder (default docs)
  --fix             repair what the checks find, by the code of the command that owns it, one
                    line a step: wrote, skipped (and why) or refused. config: init's default
                    portable-doc.json when there is none; an unknown key or rule in one is kept,
                    shown with the closest known name. hook: what "hook install --check" writes.
                    editor: init's json.schemas entry and schema file. doc: init's starter doc
                    in a missing or empty docs folder. baseline: "check --write-baseline" to the
                    configured file. templates, journal: the configured folder, made
  --dry-run         with --fix, print the steps without writing anything
  --only <step>     with --fix, run only this step: ${FIX_STEPS.join(', ')}
  --yes             with --fix, add our lines to a pre-commit hook not ours and write over a
                    baseline file that is not one; without it both are refused
  --json            print { checks: [{ name, ok, detail, fix }] }, fix null when ok; with --fix
                    also steps: [{ step, file, done, why }], the checks then as they are after
Exit: 0 every check passed (with --fix: no step was refused), 1 some check failed (with --fix: a
step was refused), 2 usage error or a file that cannot be written.`;

export const flags = { '--docs': 'docs=', '--fix': 'fix', '--dry-run': 'dryRun', '--only': 'only=', '--yes': 'yes', '--json': 'json' };

const MAX_FILES = 10_000;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

function nodeCheck() {
  const engines = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).engines?.node;
  const want = /^>=\s*(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(engines ?? '');
  if (!want) return pass(`${process.version}; no engines version to hold it to`);
  const need = want.slice(1).map((n) => Number(n ?? 0));
  const have = process.versions.node.split('.').map(Number);
  const at = need.findIndex((n, i) => n !== have[i]);
  const ok = at === -1 || have[at] > need[at];
  return ok ? pass(`${process.version}, portable-doc needs ${engines}`) : fail(`${process.version} is older than portable-doc needs, ${engines}`, `nvm install ${want[1]}`);
}

function configCheck(dir, init) {
  const file = findConfig(dir);
  if (!file) return fail(`no ${CONFIG_FILE} in the folder or above it`, init);
  try {
    readConfig(dir);
    return pass(shown(path.relative(process.cwd(), file) || file));
  } catch (error) {
    return fail(error.message, `edit ${shown(path.relative(process.cwd(), file) || file)} as the message says`);
  }
}

function hookCheck(dir, cd) {
  const file = hookFile(dir);
  if (file === undefined) return fail('not in a git checkout', `${cd}git init && npx portable-doc hook install`);
  const name = shown(path.relative(process.cwd(), file) || file);
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  if (isOurs(text)) return pass(`installed: ${name}`);
  if (text === undefined) return fail(`not installed: ${name}`, `${cd}npx portable-doc hook install`);
  return fail(`foreign: ${name} is a pre-commit hook that does not run portable-doc`, `${cd}npx portable-doc hook install --append`);
}

function editorCheck(dir, docs, init) {
  if (!fs.existsSync(path.join(dir, '.vscode'))) return pass('no .vscode folder, nothing to check');
  const file = path.join(dir, '.vscode', 'settings.json');
  if (!fs.existsSync(file)) return fail('.vscode/settings.json is missing, so VS Code maps no doc to the schema', init);
  let settings;
  try {
    settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fail('.vscode/settings.json is not plain JSON (comments or trailing commas?)', `add { "fileMatch": ["${shown(docs)}/**/*.json"], "url": "./portable-doc.schema.json" } to its json.schemas by hand`);
  }
  const ours = (p) => typeof p === 'string' && (p.endsWith('.pdoc.json') || p.replace(/^\.?\//, '').startsWith(`${docs}/`));
  const entry = (isMap(settings) && Array.isArray(settings['json.schemas']) ? settings['json.schemas'] : []).find((e) => isMap(e) && typeof e.url === 'string' && Array.isArray(e.fileMatch) && e.fileMatch.some(ours));
  if (entry) return pass(`.vscode/settings.json maps ${shown(entry.fileMatch.find(ours))} to ${shown(entry.url)}`);
  return fail(`.vscode/settings.json maps neither *.pdoc.json nor ${shown(docs)}/ to a schema`, init);
}

/** Why html and slides cannot render here (the renderer or its stylesheet missing), or null when they can. */
export const reactMissing = () => htmlMissing() ?? (stylesheet() === null ? 'html needs @portable-doc/react built; run "npm run react:build" in the repo' : null);

function reactCheck() {
  const missing = reactMissing();
  if (!missing) return pass('@portable-doc/react is built');
  return fail(`${missing.replace(/; run .*$/, '')}: render --format html and slides, book, feed and preview stop without it`, `${/run "([^"]+)"/.exec(missing)?.[1] ?? 'npm ci'} in the repo`);
}

/** The .json files under `folder` as validate takes them (dot folders, node_modules, portable-doc.json and excluded files left out), looking at no more than MAX_FILES files: { files, capped }. */
function docFiles(folder, skip) {
  const files = [];
  let seen = 0;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (seen >= MAX_FILES) return;
      const at = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && e.name !== 'node_modules') walk(at);
      } else if (e.isFile()) {
        seen++;
        if (e.name.endsWith('.json') && e.name !== CONFIG_FILE && !skip(at)) files.push(at);
      }
    }
  };
  walk(folder);
  return { files, capped: seen >= MAX_FILES };
}

function docsCheck(dir, docs, init) {
  const folder = path.resolve(dir, docs);
  const name = shown(path.relative(process.cwd(), folder) || '.');
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) return fail(`no docs folder ${name}`, init);
  let config = null;
  try {
    config = readConfig(dir);
  } catch {
    // The config check reports it; the docs are counted without its excludes.
  }
  const { files, capped } = docFiles(folder, excluder(config));
  const within = capped ? ` (its first ${MAX_FILES.toLocaleString('en')} files only)` : '';
  if (!files.length) return fail(`no doc in ${name}${within}`, `npx portable-doc new ${arg(path.join(name, 'index.json'))}`);
  let failing = 0;
  for (const file of files) {
    let input;
    try {
      input = parseDoc(file, fs.readFileSync(file, 'utf8'));
    } catch {
      input = { failure: true };
    }
    if (input.failure || !validate(input.doc).ok) failing++;
  }
  const count = `${files.length} ${files.length === 1 ? 'doc' : 'docs'} in ${name}${within}`;
  if (!failing) return pass(`${count}, none fails validate`);
  return fail(`${count}, ${failing} ${failing === 1 ? 'fails' : 'fail'} validate`, `npx portable-doc validate ${arg(name)}`);
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('doctor takes one folder');
  if (files[0] === '-') throw new UsageError('doctor checks a folder; it does not read stdin');
  const loose = [['dryRun', '--dry-run'], ['only', '--only'], ['yes', '--yes']].find(([k]) => opts[k] !== undefined && !opts.fix);
  if (loose) throw new UsageError(`${loose[1]} goes with --fix`);
  if (opts.only !== undefined && !FIX_STEPS.includes(opts.only)) throw new UsageError(`--only names a step: ${FIX_STEPS.join(', ')}`);
  const dir = path.resolve(files[0] ?? '.');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new UsageError(`${shown(files[0])} is not a folder`);
  const docs = path.relative(dir, path.resolve(dir, opts.docs ?? 'docs')).split(path.sep).join('/');
  if (docs === '' || docs === '..' || docs.startsWith('../') || path.isAbsolute(docs)) throw new UsageError('--docs names a folder inside the folder checked');
  const rel = path.relative(process.cwd(), dir);
  const init = `npx portable-doc init${rel ? ` ${arg(rel)}` : ''}${docs === 'docs' ? '' : ` --docs ${arg(docs)}`}`;
  const cd = rel ? `cd ${arg(rel)} && ` : '';
  const find = () => [
    ['node', () => nodeCheck()],
    ['config', () => configCheck(dir, init)],
    ['hook', () => hookCheck(dir, cd)],
    ['editor', () => editorCheck(dir, docs, init)],
    ['react', () => reactCheck()],
    ['docs', () => docsCheck(dir, docs, init)],
    ...fileChecks(dir, docs),
  ].map(([name, check]) => {
    try {
      return { name, ...check() };
    } catch (error) {
      return { name, ...fail(`cannot be checked: ${shown(error?.message ?? String(error))}`, 'fix what the message names and run doctor again') };
    }
  });
  if (opts.fix) return fixSetup({ dir, docs, find, dryRun: opts.dryRun, only: opts.only, yes: opts.yes, json: opts.json }, io);
  const checks = find();
  if (opts.json) io.stdout(`${JSON.stringify({ checks }, null, 2)}\n`);
  else for (const c of checks) io.stdout(c.ok ? `${c.name}: ok, ${c.detail}\n` : `${c.name}: ${c.detail}; fix: ${c.fix}\n`);
  return checks.every((c) => c.ok) ? 0 : 1;
}

export const readme = `## Doctor

\`\`\`console
$ npx portable-doc doctor
node: ok, v22.12.0, portable-doc needs >=22
config: no portable-doc.json in the folder or above it; fix: npx portable-doc init
hook: not installed: .git/hooks/pre-commit; fix: npx portable-doc hook install
editor: ok, no .vscode folder, nothing to check
react: ok, @portable-doc/react is built
docs: ok, 12 docs in docs, none fails validate
\`\`\`

Checks a repo's setup in one run, one line per check: \`ok\`, or the problem
and the command that fixes it; without \`--fix\` it writes nothing. The checks are listed in
\`portable-doc doctor --help\`. A bad \`portable-doc.json\` is shown with the
config reader's own message (see [A config file](#a-config-file)); the hook is
judged as \`hook status\` judges it (see [Hook](#hook)). Most fixes are
\`portable-doc init\` (see [Init](#init)), which writes only what is missing.
The docs count looks at no more than 10,000 files, so a huge repo stays fast.
\`--docs <folder>\` names the docs folder (default \`docs\`); \`--json\` prints
\`{ checks: [{ name, ok, detail, fix }] }\`. Exit 0 when every check passes, 1
when any fails.

\`--fix\` repairs what the checks find, each by the code of the command that
owns it, and prints one line a step: \`wrote\`, \`skipped\` (and why) or
\`refused\`. A missing \`portable-doc.json\` gets init's default one, a missing
hook what \`hook install --check\` writes, a missing editor setting init's
\`json.schemas\` entry and schema file, an empty docs folder init's starter
doc, a missing baseline \`check --write-baseline\` to the configured file, and
a missing templates or journal folder is made. An unknown key in
\`portable-doc.json\` is never removed: the step is refused, naming the closest
known key. A pre-commit hook not ours, or a baseline file that is not one, is
refused without \`--yes\`. \`--dry-run\` prints the steps and writes nothing;
\`--only <step>\` runs one of them. With \`--json\` the output also holds
\`steps: [{ step, file, done, why }]\`, and the checks are as they are after
the repairs. Exit 1 when a step was refused.`;
