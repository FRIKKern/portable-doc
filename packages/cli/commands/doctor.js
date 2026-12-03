// SPDX-License-Identifier: Apache-2.0
// `portable-doc doctor`: check a repo's setup in one run (Node, portable-doc.json, the pre-commit hook, the
// editor's schema setting, the React build and the docs folder), one line each: ok, or the problem and the command that fixes it.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { CONFIG_FILE, excluder, readConfig } from '../config.js';
import { UsageError, htmlMissing, parseArgs, parseDoc, readUtf8 } from '../shared.js';
import { shown } from '../words.js';
import { hookFile, isOurs } from './hook.js';

export const order = 1.15;
export const synopsis = '[folder] [--docs <folder>] [--json]';
export const summary = "check a repo's setup: Node, portable-doc.json, the hook, the editor schema, the React build and the docs";
export const usage = `Usage: portable-doc doctor [folder] [--docs <folder>] [--json]

Checks the folder (default the working one) and prints one line per check: ok, or the problem
and the command that fixes it, run from the working folder.
  node     the Node running this is at or above the CLI's engines field
  config   portable-doc.json found, from the folder up to the git root, and valid
  hook     the git pre-commit hook installed with our lines, as "hook status" reports
  editor   when a .vscode folder is there, its settings.json maps *.pdoc.json or the docs
           folder to the PortableDoc schema
  react    @portable-doc/react built, which render needs for html and slides
  docs     the docs folder there, with how many docs it holds and how many fail validate;
           only the first 10,000 files are read
  --docs <folder>   the docs folder, inside the folder (default docs)
  --json            print { checks: [{ name, ok, detail, fix }] }, fix null when ok
Exit: 0 every check passed, 1 a check failed, 2 usage error.`;

export const flags = { '--docs': 'docs=', '--json': 'json' };

export const MAX_FILES = 10000;
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const quote = (s) => (/^[\w./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
const ok = (detail) => ({ ok: true, detail, fix: null });
const fail = (detail, fix) => ({ ok: false, detail, fix });

function nodeCheck() {
  const wants = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).engines.node;
  const parts = (v) => v.split('.').map(Number);
  const need = parts(wants.replace(/^>=\s*/, ''));
  const have = parts(process.versions.node);
  const i = need.findIndex((n, k) => (have[k] ?? 0) !== n);
  const meets = i === -1 || (have[i] ?? 0) > need[i];
  return meets ? ok(`${process.versions.node}, the CLI needs ${wants}`) : fail(`${process.versions.node}, the CLI needs ${wants}`, `nvm install ${need[0]}`);
}

function configCheck(dir, cd) {
  try {
    const config = readConfig(dir);
    if (!config) return { ...fail(`no ${CONFIG_FILE} from the folder up to the git root`, `${cd}npx portable-doc init --no-hook --no-editor`), config };
    return { ...ok(shown(path.relative(process.cwd(), config.file) || config.file)), config };
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    return { ...fail(error.message, `fix it by hand, or reset it: ${cd}npx portable-doc init --yes --no-hook --no-editor`), config: null };
  }
}

function hookCheck(dir, cd) {
  const file = hookFile(dir);
  if (file === undefined) return fail('not in a git checkout', `${cd}git init && npx portable-doc hook install`);
  const name = shown(path.relative(process.cwd(), file) || file);
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  if (isOurs(text)) return ok(`installed: ${name}`);
  return text === undefined ? fail(`not installed: ${name}`, `${cd}npx portable-doc hook install`) : fail(`foreign: ${name} is a pre-commit hook without our lines`, `${cd}npx portable-doc hook install --append`);
}

function editorCheck(dir, docs, cd) {
  if (!fs.existsSync(path.join(dir, '.vscode'))) return ok('no .vscode folder');
  const file = path.join(dir, '.vscode', 'settings.json');
  let settings;
  try {
    settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fail('.vscode/settings.json is not there', `${cd}npx portable-doc init --no-hook`);
    return fail('.vscode/settings.json is not plain JSON (comments or trailing commas?)', 'add a json.schemas entry by hand, as examples/vscode shows');
  }
  const maps = (glob) => /(^|\/)\*\.pdoc\.json$/.test(glob) || glob.replace(/^\.?\//, '').startsWith(`${docs}/`);
  const list = isMap(settings) && Array.isArray(settings['json.schemas']) ? settings['json.schemas'] : [];
  const found = list.some((e) => isMap(e) && typeof e.url === 'string' && e.url.includes('portable-doc') && Array.isArray(e.fileMatch) && e.fileMatch.some((g) => typeof g === 'string' && maps(g)));
  return found ? ok('.vscode/settings.json maps the docs to the schema') : fail(`.vscode/settings.json maps neither *.pdoc.json nor ${docs}/ to the schema`, `${cd}npx portable-doc init --no-hook`);
}

function reactCheck() {
  const missing = htmlMissing();
  return missing ? fail(missing, /run "([^"]+)"/.exec(missing)?.[1] ?? 'npm ci') : ok('built');
}

/** The .json docs under `folder`, as validate walks it, reading at most MAX_FILES files: { files, capped }. */
function docFiles(folder, skip) {
  const files = [];
  let seen = 0;
  const walk = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (seen >= MAX_FILES) return;
      const file = path.join(at, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && e.name !== 'node_modules') walk(file);
        continue;
      }
      seen++;
      if (e.isFile() && e.name.endsWith('.json') && e.name !== CONFIG_FILE && !skip(file)) files.push(file);
    }
  };
  walk(folder);
  return { files, capped: seen >= MAX_FILES };
}

function docsCheck(dir, docs, config, cd) {
  const folder = path.join(dir, docs);
  const flag = docs === 'docs' ? '' : ` --docs ${quote(docs)}`;
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) return fail(`no ${docs}/ folder`, `${cd}npx portable-doc init --no-hook --no-editor${flag}`);
  const { files, capped } = docFiles(folder, excluder(config));
  const failing = files.filter((file) => {
    try {
      const { doc, failure } = parseDoc(file, readUtf8(file));
      return Boolean(failure) || !validate(doc).ok;
    } catch {
      return true;
    }
  }).length;
  const counted = `${files.length} ${files.length === 1 ? 'doc' : 'docs'} in ${docs}/, ${failing} failing validate${capped ? ` (the first ${MAX_FILES.toLocaleString('en')} files only)` : ''}`;
  if (!files.length) return fail(counted, `${cd}npx portable-doc init --no-hook --no-editor${flag}`);
  return failing ? fail(counted, `${cd}npx portable-doc validate --quiet ${quote(docs)}`) : ok(counted);
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('doctor takes one folder');
  if (files[0] === '-') throw new UsageError('doctor checks a folder; it does not read stdin');
  const dir = path.resolve(files[0] ?? '.');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new UsageError(`${shown(files[0])} is not a folder`);
  const docs = path.relative(dir, path.resolve(dir, opts.docs ?? 'docs')).split(path.sep).join('/');
  if (docs === '' || docs === '..' || docs.startsWith('../') || path.isAbsolute(docs)) throw new UsageError('--docs names a folder inside the folder checked');
  const here = path.relative(process.cwd(), dir);
  const cd = here ? `cd ${quote(here)} && ` : '';
  const { config, ...configResult } = configCheck(dir, cd);
  const checks = [
    { name: 'node', ...nodeCheck() },
    { name: 'config', ...configResult },
    { name: 'hook', ...hookCheck(dir, cd) },
    { name: 'editor', ...editorCheck(dir, docs, cd) },
    { name: 'react', ...reactCheck() },
    { name: 'docs', ...docsCheck(dir, docs, config, cd) },
  ];
  if (opts.json) io.stdout(`${JSON.stringify({ checks }, null, 2)}\n`);
  else for (const c of checks) io.stdout(c.ok ? `ok    ${c.name}: ${c.detail}\n` : `fail  ${c.name}: ${c.detail}; fix: ${c.fix}\n`);
  return checks.every((c) => c.ok) ? 0 : 1;
}

export const readme = `## Doctor

\`\`\`console
$ npx portable-doc doctor
ok    node: 22.12.0, the CLI needs >=22
fail  config: no portable-doc.json from the folder up to the git root; fix: npx portable-doc init --no-hook --no-editor
fail  hook: not installed: .git/hooks/pre-commit; fix: npx portable-doc hook install
ok    editor: no .vscode folder
ok    react: built
ok    docs: 12 docs in docs/, 0 failing validate
\`\`\`

Checks a repo's setup in one run and prints one line per check: \`ok\`, or
\`fail\`, the problem and the command that fixes it. The checks: the Node
running it is at or above the CLI's \`engines\` field; \`portable-doc.json\` is
found and valid, read as every command reads it (see [A config
file](#a-config-file)), so a bad one shows the same message; the pre-commit
hook holds our lines, as \`hook status\` reports (see [Hook](#hook)); when a
\`.vscode\` folder is there, its \`settings.json\` maps \`*.pdoc.json\` or the
docs folder to the schema, as [\`examples/vscode\`](../../examples/vscode/README.md)
shows; \`@portable-doc/react\` is built, which \`render\` needs for html and
slides; and the docs folder is there, with how many docs it holds and how
many fail \`validate\`. Only the first 10,000 files under it are read, so a
huge repo stays fast.

A folder argument checks that folder; its fix commands then start with \`cd\`
to it. \`--docs <folder>\` names the docs folder (default \`docs\`).
\`--json\` prints \`{ checks: [{ name, ok, detail, fix }] }\`. It exits 0 when
every check passes and 1 when any fails, so a CI step can run it.`;
