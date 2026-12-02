// SPDX-License-Identifier: Apache-2.0
// `portable-doc doctor`: check a repo's setup in one run (Node, portable-doc.json, the pre-commit hook, the
// editor's schema setting, the React build and the docs folder), one line each, a problem with the command that fixes it.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { CONFIG_FILE, excluder, findConfig, readConfig } from '../config.js';
import { UsageError, htmlMissing, jsonText, parseArgs } from '../shared.js';
import { shown } from '../words.js';
import { hookFile, isOurs } from './hook.js';

export const order = 9.87;
export const synopsis = '[folder] [--docs <folder>] [--json]';
export const summary = 'check a repo\'s setup: Node, portable-doc.json, the hook, the editor schema, the React build and the docs';
export const usage = `Usage: portable-doc doctor [folder] [--docs <folder>] [--json]

Checks the folder's setup (default the working one) and prints one line per check: ok, or the
problem and the command that fixes it.
  node     Node at or above the engines field
  config   portable-doc.json found, and read as strictly as every command reads it
  hook     the pre-commit hook installed with our lines, as "hook status" reports it
  editor   when a .vscode folder is there, .vscode/settings.json mapping *.pdoc.json or the docs
           folder to the PortableDoc schema
  react    @portable-doc/react built, as render --format html needs it
  docs     the docs folder found, with how many docs and how many fail validate, counted over at
           most the first 10,000 files
  --docs <folder>   the docs folder, inside the folder (default docs)
  --json            print { checks: [{ name, ok, detail, fix }] }, fix null when ok
Exit: 0 every check passed, 1 some check failed, 2 usage error.`;

export const flags = { '--docs': 'docs=', '--json': 'json' };

const LIMIT = 10_000;
const LIMIT_WORDS = '10,000';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const quoted = (s) => (/^[\w./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

function nodeCheck() {
  const wanted = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).engines.node;
  const need = Number(/^>=\s*(\d+)/.exec(wanted)[1]);
  const have = process.versions.node;
  const ok = Number(have.split('.')[0]) >= need;
  return { ok, detail: `Node ${have}, the engines field asks ${wanted}`, fix: `nvm install ${need}` };
}

function configCheck(dir) {
  const file = findConfig(dir);
  if (!file) return { ok: false, config: null, detail: `no ${CONFIG_FILE} here or above it`, fix: 'npx portable-doc init --no-hook --no-editor' };
  try {
    return { ok: true, config: readConfig(dir), detail: shown(path.relative(process.cwd(), file) || file) };
  } catch (error) {
    return { ok: false, config: null, detail: error.message, fix: 'npx portable-doc init --yes --no-hook --no-editor' };
  }
}

function hookCheck(dir) {
  const file = hookFile(dir);
  if (file === undefined) return { ok: false, detail: 'not in a git checkout', fix: 'git init && npx portable-doc hook install' };
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  const name = shown(path.relative(process.cwd(), file) || file);
  if (isOurs(text)) return { ok: true, detail: `installed: ${name}` };
  if (text === undefined) return { ok: false, detail: `not installed: ${name}`, fix: 'npx portable-doc hook install' };
  return { ok: false, detail: `foreign: ${name} is a pre-commit hook without our lines`, fix: 'npx portable-doc hook install --append' };
}

function editorCheck(dir, docs) {
  if (!fs.existsSync(path.join(dir, '.vscode'))) return { ok: true, detail: 'no .vscode folder, so no editor setting to check' };
  const file = path.join(dir, '.vscode', 'settings.json');
  const fix = `npx portable-doc init --no-hook${docs === 'docs' ? '' : ` --docs ${quoted(docs)}`}`;
  let settings = {};
  if (fs.existsSync(file)) {
    try {
      settings = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return { ok: false, detail: '.vscode/settings.json is not plain JSON (comments or trailing commas?)', fix: `add { "fileMatch": ["${docs}/**/*.json"], "url": "./portable-doc.schema.json" } to its json.schemas by hand` };
    }
  }
  const list = isMap(settings) && Array.isArray(settings['json.schemas']) ? settings['json.schemas'] : [];
  const maps = (f) => typeof f === 'string' && (f.endsWith('.pdoc.json') || f.replace(/^\.?\//, '').startsWith(`${docs}/`));
  const found = list.some((e) => isMap(e) && typeof e.url === 'string' && e.url.includes('portable-doc') && Array.isArray(e.fileMatch) && e.fileMatch.some(maps));
  if (found) return { ok: true, detail: '.vscode/settings.json maps the docs to the schema' };
  return { ok: false, detail: `.vscode/settings.json maps neither *.pdoc.json nor ${docs}/ to the schema`, fix };
}

function reactCheck() {
  const missing = htmlMissing();
  if (missing === null) return { ok: true, detail: '@portable-doc/react is built, so render --format html can run' };
  const [what, how] = missing.split('; ');
  return { ok: false, detail: `render --format ${what}`, fix: /"(.+)"/.exec(how)?.[1] ?? how };
}

function docsCheck(dir, docs, config) {
  const folder = path.join(dir, docs);
  const init = `npx portable-doc init --no-hook --no-editor${docs === 'docs' ? '' : ` --docs ${quoted(docs)}`}`;
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) return { ok: false, detail: `no docs folder ${shown(docs)}`, fix: init };
  const skip = excluder(config);
  let seen = 0;
  let count = 0;
  let failing = 0;
  const walk = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      if (seen >= LIMIT) return;
      const file = path.join(at, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && e.name !== 'node_modules') walk(file);
        continue;
      }
      seen++;
      if (!e.isFile() || !e.name.endsWith('.json') || e.name === CONFIG_FILE || skip(file)) continue;
      count++;
      let ok = false;
      try {
        ok = validate(JSON.parse(fs.readFileSync(file, 'utf8'))).ok;
      } catch {
        // unreadable or bad JSON fails validate too
      }
      if (!ok) failing++;
    }
  };
  walk(folder);
  const more = seen >= LIMIT ? `, counted over the first ${LIMIT_WORDS} files` : '';
  const detail = `${shown(docs)}: ${count} ${count === 1 ? 'doc' : 'docs'}, ${failing} ${failing === 1 ? 'fails' : 'fail'} validate${more}`;
  if (!count) return { ok: false, detail, fix: `npx portable-doc new ${quoted(`${docs}/index.json`)}` };
  return failing ? { ok: false, detail, fix: `npx portable-doc validate ${quoted(docs)}` } : { ok: true, detail };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('doctor takes one folder');
  if (files[0] === '-') throw new UsageError('doctor checks a folder; it does not read stdin');
  const dir = path.resolve(files[0] ?? '.');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new UsageError(`${shown(files[0])} is not a folder`);
  const docs = path.relative(dir, path.resolve(dir, opts.docs ?? 'docs')).split(path.sep).join('/');
  if (docs === '' || docs === '..' || docs.startsWith('../') || path.isAbsolute(docs)) throw new UsageError('--docs names a folder inside the folder checked');
  const config = configCheck(dir);
  const results = [
    ['node', nodeCheck()],
    ['config', config],
    ['hook', hookCheck(dir)],
    ['editor', editorCheck(dir, docs)],
    ['react', reactCheck()],
    ['docs', docsCheck(dir, docs, config.config)],
  ];
  const rel = path.relative(process.cwd(), dir);
  const at = (fix) => (rel === '' || !/^(git|npx) /.test(fix) ? fix : `cd ${quoted(rel)} && ${fix}`);
  const checks = results.map(([name, r]) => ({ name, ok: r.ok, detail: r.detail, fix: r.ok ? null : at(r.fix) }));
  if (opts.json) io.stdout(jsonText({ checks }));
  else for (const c of checks) io.stdout(c.ok ? `ok       ${c.name}: ${c.detail}\n` : `problem  ${c.name}: ${c.detail}; fix: ${c.fix}\n`);
  return checks.every((c) => c.ok) ? 0 : 1;
}

export const readme = `## Doctor

\`\`\`console
$ npx portable-doc doctor
ok       node: Node 22.12.0, the engines field asks >=22
ok       config: portable-doc.json
problem  hook: not installed: .git/hooks/pre-commit; fix: npx portable-doc hook install
ok       editor: .vscode/settings.json maps the docs to the schema
ok       react: @portable-doc/react is built, so render --format html can run
ok       docs: docs: 12 docs, 0 fail validate
\`\`\`

Checks a repo's setup in one run, so a missing piece shows before a command
fails on it. Each check prints one line: \`ok\`, or \`problem\` with the command
that fixes it. \`node\` is Node at or above the engines field; \`config\` is
\`portable-doc.json\` found and read as strictly as every command reads it, its
message shown when it is wrong (the fix given puts the default file back);
\`hook\` is the pre-commit hook, as \`hook status\` reports it; \`editor\`, when
a \`.vscode\` folder is there, is a \`json.schemas\` entry in
\`.vscode/settings.json\` mapping \`*.pdoc.json\` or the docs folder to the
schema; \`react\` is \`@portable-doc/react\` built, as \`render --format html\`
needs it; \`docs\` is the docs folder (\`--docs\`, default \`docs\`), with how
many docs it holds and how many fail validate, counted over at most the first
10,000 files so a huge repo stays fast.

\`--json\` prints \`{ checks: [{ name, ok, detail, fix }] }\`, \`fix\` null when
the check passed. It exits 0 when every check passed, 1 when any failed.`;
