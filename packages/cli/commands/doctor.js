// SPDX-License-Identifier: Apache-2.0
// `portable-doc doctor`: check a repo's setup in one run (Node, portable-doc.json, the pre-commit hook, the
// editor schema setting, the React build and the docs folder), each ok or a problem with the command that fixes it.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { CONFIG_FILE, excluder, readConfig } from '../config.js';
import { UsageError, htmlMissing, parseArgs, readUtf8 } from '../shared.js';
import { shown } from '../words.js';
import { hookFile, isOurs } from './hook.js';

export const order = 1.2;
export const synopsis = '[folder] [--docs <folder>]';
export const summary = "check a repo's setup: Node, portable-doc.json, the hook, the editor schema setting, the React build and the docs";
export const usage = `Usage: portable-doc doctor [folder] [--docs <folder>] [--json]

Checks the folder's setup (default the working one) and prints one line per check: ok, or the
problem and the command that fixes it.
  node     the Node running it is at or above the engines field
  config   portable-doc.json is found, from the folder up to the git root, and the reader takes it
  hook     the git pre-commit hook is ours, as "hook status" reports it
  editor   when a .vscode folder is there, its settings.json maps *.pdoc.json or the docs folder
           to the schema in json.schemas
  react    @portable-doc/react is built, as render needs it for html, slides, book and feed
  docs     the docs folder is there; how many docs it holds and how many fail validate,
           counting at most its first 10,000 .json files
  --docs <folder>   the docs folder, from the folder (default docs)
  --json            print { checks: [{ name, ok, detail, fix }] }, fix null for a check that passed
Exit: 0 every check passed, 1 a check failed, 2 usage error.`;

export const flags = { '--docs': 'docs=', '--json': 'json' };

export const MAX_FILES = 10000;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const ENGINES = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).engines?.node ?? '>=0';

/** Whether Node `version` ("22.11.0") meets an engines range given as ">=22", ">=22.3" or ">=22.3.1". */
export function nodeMeets(version, range) {
  const want = /^\s*>=\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?\s*$/.exec(range);
  if (!want) return true;
  const have = version.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const w = Number(want[i + 1] ?? 0);
    if ((have[i] ?? 0) !== w) return (have[i] ?? 0) > w;
  }
  return true;
}

function nodeCheck() {
  const major = /\d+/.exec(ENGINES)?.[0] ?? '22';
  if (nodeMeets(process.versions.node, ENGINES)) return { ok: true, detail: `Node ${process.versions.node} meets ${ENGINES}` };
  return { ok: false, detail: `Node ${process.versions.node} is below ${ENGINES}`, fix: `nvm install ${major}` };
}

function configCheck(dir, cmd) {
  let config;
  try {
    config = readConfig(dir);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    return { ok: false, detail: error.message, fix: `fix what it names, or ${cmd('portable-doc init --yes --no-hook --no-editor')} to start from the defaults` };
  }
  if (!config) return { ok: false, detail: `no ${CONFIG_FILE} from the folder up to the git root`, fix: cmd('portable-doc init --no-hook --no-editor') };
  return { ok: true, detail: shown(path.relative(process.cwd(), config.file) || config.file) };
}

function hookCheck(dir, cmd) {
  const file = hookFile(dir);
  if (file === undefined) return { ok: false, detail: 'not in a git checkout', fix: cmd('git init && portable-doc hook install') };
  const name = shown(path.relative(process.cwd(), file) || file);
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  if (isOurs(text)) return { ok: true, detail: `installed: ${name}` };
  if (text === undefined) return { ok: false, detail: `not installed: ${name}`, fix: cmd('portable-doc hook install') };
  return { ok: false, detail: `foreign: ${name} does not call portable-doc`, fix: cmd('portable-doc hook install --append') };
}

function editorCheck(dir, docs, cmd) {
  if (!fs.existsSync(path.join(dir, '.vscode'))) return { ok: true, detail: 'no .vscode folder; nothing to check' };
  const file = path.join(dir, '.vscode', 'settings.json');
  const fix = cmd(`portable-doc init --no-hook --docs ${docs}`);
  if (!fs.existsSync(file)) return { ok: false, detail: '.vscode/settings.json is missing', fix };
  let settings;
  try {
    settings = JSON.parse(readUtf8(file));
  } catch {
    return { ok: false, detail: '.vscode/settings.json is not plain JSON (comments or trailing commas?)', fix: `add { "fileMatch": ["${docs}/**/*.json"], "url": "./portable-doc.schema.json" } to its json.schemas by hand` };
  }
  const list = isMap(settings) && Array.isArray(settings['json.schemas']) ? settings['json.schemas'] : [];
  const maps = (glob) => typeof glob === 'string' && (glob.endsWith('.pdoc.json') || glob.replace(/^(?:\*\*\/|\.?\/)/, '').startsWith(`${docs}/`));
  if (list.some((e) => isMap(e) && typeof e.url === 'string' && Array.isArray(e.fileMatch) && e.fileMatch.some(maps))) return { ok: true, detail: `.vscode/settings.json maps the docs to the schema` };
  return { ok: false, detail: `.vscode/settings.json has no json.schemas entry for *.pdoc.json or ${docs}/`, fix };
}

function reactCheck() {
  const missing = htmlMissing();
  if (!missing) return { ok: true, detail: '@portable-doc/react is built' };
  return { ok: false, detail: missing.replace(/; run "[^"]*" in the repo$/, ''), fix: /"([^"]+)"/.exec(missing)?.[1] ?? 'npm run react:build' };
}

/** The .json files under `folder` as validate walks it, at most `max`: { files, more }, more true when the walk stopped early. */
export function someDocs(folder, config, max = MAX_FILES) {
  const files = [];
  const excluded = excluder(config);
  const walk = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (files.length >= max) return true;
      const full = path.join(at, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && e.name !== 'node_modules' && walk(full)) return true;
      } else if (e.isFile() && e.name.endsWith('.json') && e.name !== CONFIG_FILE && !excluded(full)) files.push(full);
    }
    return false;
  };
  const stopped = walk(folder);
  return { files, more: stopped };
}

function docsCheck(dir, docs, cmd) {
  const folder = path.resolve(dir, docs);
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) return { ok: false, detail: `no docs folder ${shown(docs)}`, fix: cmd(`portable-doc init --no-hook --no-editor --docs ${docs}`) };
  let config = null;
  try {
    config = readConfig(dir);
  } catch {
    // the config check names it; walk without its exclude globs
  }
  const { files, more } = someDocs(folder, config);
  let failing = 0;
  for (const file of files) {
    try {
      if (!validate(JSON.parse(readUtf8(file))).ok) failing++;
    } catch {
      failing++;
    }
  }
  const counted = `${files.length}${more ? ` (the first 10,000 looked at)` : ''} ${files.length === 1 ? 'doc' : 'docs'} in ${shown(docs)}`;
  if (!failing) return { ok: true, detail: `${counted}, all valid` };
  return { ok: false, detail: `${counted}, ${failing} ${failing === 1 ? 'fails' : 'fail'} validate`, fix: `${cmd(`portable-doc explain ${docs}`)}, then fix each error it names` };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('doctor takes one folder');
  if (files[0] === '-') throw new UsageError('doctor checks a folder; it does not read stdin');
  const dir = path.resolve(files[0] ?? '.');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new UsageError(`${shown(files[0])} is not a folder`);
  const docs = path.relative(dir, path.resolve(dir, opts.docs ?? 'docs')).split(path.sep).join('/');
  if (docs === '' || docs === '..' || docs.startsWith('../') || path.isAbsolute(docs)) throw new UsageError('--docs names a folder inside the folder checked');
  const rel = path.relative(process.cwd(), dir);
  // A fix runs in the folder checked: from elsewhere, it goes there first.
  const cmd = (command) => (rel === '' ? command : `cd ${shown(rel)} && ${command}`);
  const checks = [
    ['node', () => nodeCheck()],
    ['config', () => configCheck(dir, cmd)],
    ['hook', () => hookCheck(dir, cmd)],
    ['editor', () => editorCheck(dir, docs, cmd)],
    ['react', () => reactCheck()],
    ['docs', () => docsCheck(dir, docs, cmd)],
  ].map(([name, check]) => {
    const r = check();
    return { name, ok: r.ok, detail: r.detail, fix: r.ok ? null : r.fix };
  });
  if (opts.json) io.stdout(`${JSON.stringify({ checks }, null, 2)}\n`);
  else for (const c of checks) io.stdout(`${c.name}: ${c.ok ? `ok (${c.detail})` : `${c.detail}; fix: ${c.fix}`}\n`);
  return checks.every((c) => c.ok) ? 0 : 1;
}

export const readme = `## Doctor

\`\`\`console
$ npx portable-doc doctor
node: ok (Node 22.11.0 meets >=22)
config: no portable-doc.json from the folder up to the git root; fix: portable-doc init --no-hook --no-editor
hook: not installed: .git/hooks/pre-commit; fix: portable-doc hook install
editor: ok (no .vscode folder; nothing to check)
react: ok (@portable-doc/react is built)
docs: ok (12 docs in docs, all valid)
\`\`\`

Checks a repo's setup in one run and prints one line per check: \`ok\`, or the
problem and the exact command that fixes it. \`node\`: the Node running it is
at or above the CLI's engines field. \`config\`: a \`portable-doc.json\` is
found, from the folder up to the git root, and the strict reader takes it (an
unknown key or a wrong value is named, as every command would name it; see
[A config file](#a-config-file)). \`hook\`: the git pre-commit hook calls
portable-doc, as \`hook status\` reports it (see [Hook](#hook)). \`editor\`:
when the folder has a \`.vscode\` folder, its \`settings.json\` maps
\`*.pdoc.json\` or the docs folder to the schema in \`json.schemas\`, as
\`init\` writes it. \`react\`: \`@portable-doc/react\` is built, as render needs
it for html, slides, book and feed. \`docs\`: the docs folder is there, with
how many docs it holds and how many fail validate; only its first 10,000
\`.json\` files are counted, so a huge repo stays fast.

A folder argument checks that folder instead of the working one, and each fix
then starts with \`cd\` to it. \`--docs <folder>\` names the docs folder
(default \`docs\`). \`--json\` prints \`{ checks: [{ name, ok, detail, fix }] }\`,
\`fix\` null for a check that passed. Exit 0 when every check passes, 1
otherwise.`;
