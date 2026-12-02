// SPDX-License-Identifier: Apache-2.0
// `portable-doc doctor`: check a repo's setup in one run (Node, portable-doc.json, the pre-commit hook,
// the editor schema, the React build, the docs folder), one line each, with the command that fixes a problem.

import fs from 'node:fs';
import path from 'node:path';
import { validate } from '@portable-doc/validate';
import { CONFIG_FILE, excluder, findConfig, readConfig } from '../config.js';
import { UsageError, htmlMissing, parseArgs, parseDoc, readUtf8, jsonText } from '../shared.js';
import { shown } from '../words.js';
import { hookFile, withoutOurs } from './hook.js';

export const order = 9.87;
export const synopsis = '[folder] [--json]';
export const summary = "check a repo's setup: Node, portable-doc.json, the hook, the editor schema, the React build and the docs";
export const usage = `Usage: portable-doc doctor [folder] [--json]

Checks the setup of the repo at the folder (default: the current one) and prints one line per check,
"ok <name>: ..." or "problem <name>: ...; fix: <command>", the command run from that folder:
  node     the Node running this is at or above the CLI's engines field
  config   portable-doc.json is found (from the folder up to the git root) and passes the strict reader
  hook     the git pre-commit hook is installed and calls portable-doc, as "hook status" says
  editor   with a .vscode folder: its settings.json maps *.pdoc.json or docs/ to a schema in json.schemas
  react    when a package.json script runs render, preview or book: @portable-doc/react is built
  docs     the docs folder (docs/ in the folder) is there; how many docs it holds and how many fail
           validate, reading at most its first 10,000 files
  --json   print { "checks": [{ "name", "ok", "detail", "fix" }] }, fix null for a check that passed
Exit: 0 every check passed, 1 some check found a problem, 2 usage error or a folder that is not there.`;

const flags = { '--json': 'json' };
const MAX_FILES = 10000;
const DOCS = 'docs';

const at = (version) => version.replace(/^v/, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
/** Whether `version` is at or above `min` (both "22", "22.6" or "22.6.0"). */
function atLeast(version, min) {
  const [a, b] = [at(version), at(min)];
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
}

function nodeCheck() {
  const engines = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).engines?.node ?? '';
  const min = /^>=\s*v?([\d.]+)$/.exec(engines.trim())?.[1];
  if (!min) return { ok: true, detail: `${process.version}; the CLI names no minimum` };
  if (atLeast(process.version, min)) return { ok: true, detail: `${process.version} (needs ${engines})` };
  return { ok: false, detail: `${process.version} is below ${engines}`, fix: `nvm install ${min.split('.')[0]}` };
}

function configCheck(dir) {
  try {
    const config = readConfig(dir);
    if (!config) return { ok: false, detail: `no ${CONFIG_FILE} from here up to the git root`, fix: `echo '{ "lint": {}, "exclude": [] }' > ${CONFIG_FILE}` };
    return { ok: true, detail: shown(path.relative(dir, config.file) || config.file), config };
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    return { ok: false, detail: error.message, fix: `edit ${shown(path.relative(dir, findConfig(dir)))} as the detail says` };
  }
}

function hookCheck(dir) {
  const file = hookFile(dir);
  if (file === undefined) return { ok: false, detail: 'not in a git checkout', fix: 'git init && npx portable-doc hook install' };
  const name = shown(path.relative(dir, file) || file);
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  if (text !== undefined && withoutOurs(text) !== undefined) return { ok: true, detail: `installed: ${name}` };
  if (text === undefined) return { ok: false, detail: `not installed: ${name}`, fix: 'npx portable-doc hook install' };
  return { ok: false, detail: `foreign: ${name} is a pre-commit hook that does not call portable-doc`, fix: 'npx portable-doc hook install --append' };
}

// settings.json is JSON with comments and trailing commas: drop both, leaving strings as they are.
const jsonc = (text) => JSON.parse(text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\/|,(?=\s*[}\]])/g, (m, s) => s ?? ''));
const EDITOR_FIX = `npx portable-doc schema -o portable-doc.schema.json, then add { "fileMatch": ["**/*.pdoc.json", "${DOCS}/**/*.json"], "url": "./portable-doc.schema.json" } to "json.schemas" in .vscode/settings.json`;

function editorCheck(dir) {
  if (!fs.existsSync(path.join(dir, '.vscode'))) return { ok: true, detail: 'no .vscode folder; not checked' };
  const file = path.join(dir, '.vscode', 'settings.json');
  let settings;
  try {
    settings = jsonc(readUtf8(file));
  } catch (error) {
    return { ok: false, detail: error.code === 'ENOENT' ? '.vscode/settings.json is not there' : `.vscode/settings.json cannot be read (${shown(error.message)})`, fix: EDITOR_FIX };
  }
  const ours = (match) => typeof match === 'string' && (match.includes('.pdoc.json') || new RegExp(`(^|/)${DOCS}(/|$)`).test(match));
  const schemas = Array.isArray(settings?.['json.schemas']) ? settings['json.schemas'] : [];
  const entry = schemas.find((s) => typeof s?.url === 'string' && [].concat(s.fileMatch ?? []).some(ours));
  if (entry) return { ok: true, detail: `.vscode/settings.json maps ${[].concat(entry.fileMatch).filter(ours).map(shown).join(', ')} to ${shown(entry.url)}` };
  return { ok: false, detail: '.vscode/settings.json maps neither *.pdoc.json nor docs/ to a schema', fix: EDITOR_FIX };
}

function reactCheck(dir) {
  let scripts = {};
  try {
    scripts = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).scripts ?? {};
  } catch {
    // no package.json, or one that is not JSON: no script runs render
  }
  const needs = Object.entries(scripts).find(([, line]) => typeof line === 'string' && /\bportable-doc\s+(?:render|preview|book)\b/.test(line));
  if (!needs) return { ok: true, detail: 'no package.json script runs render, preview or book; not needed' };
  const missing = htmlMissing();
  if (!missing) return { ok: true, detail: `built, as the script "${shown(needs[0])}" needs` };
  return { ok: false, detail: `the script "${shown(needs[0])}" needs it: ${missing.replace(/; run .*$/, '')}`, fix: /"([^"]+)"/.exec(missing)?.[1] ?? 'npm run react:build' };
}

function docsCheck(dir, config) {
  const folder = path.join(dir, DOCS);
  if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) return { ok: false, detail: `no ${DOCS}/ folder`, fix: `npx portable-doc new ${DOCS}/index.json` };
  const excluded = excluder(config);
  let seen = 0;
  let docs = 0;
  let failing = 0;
  const walk = (at) => {
    for (const e of fs.readdirSync(at, { withFileTypes: true })) {
      if (seen >= MAX_FILES) return;
      const file = path.join(at, e.name);
      if (e.isDirectory()) {
        if (!e.name.startsWith('.') && e.name !== 'node_modules') walk(file);
        continue;
      }
      seen++;
      if (!e.isFile() || !e.name.endsWith('.json') || e.name === CONFIG_FILE || excluded(file)) continue;
      docs++;
      let parsed;
      try {
        parsed = parseDoc(file, readUtf8(file));
      } catch {
        parsed = { failure: true };
      }
      if (parsed.failure || !validate(parsed.doc).ok) failing++;
    }
  };
  walk(folder);
  const capped = seen >= MAX_FILES ? ' (the first 10,000 files read)' : '';
  const counted = `${docs} ${docs === 1 ? 'doc' : 'docs'}, ${failing} failing validate${capped}`;
  if (!docs) return { ok: false, detail: `no doc in ${DOCS}/`, fix: `npx portable-doc new ${DOCS}/index.json` };
  if (failing) return { ok: false, detail: counted, fix: `npx portable-doc validate ${DOCS}` };
  return { ok: true, detail: counted };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError(`give one folder, not ${files.length}`);
  const dir = path.resolve(files[0] ?? '.');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    io.stderr(`portable-doc doctor: ${shown(files[0])} is not a folder\n`);
    return 2;
  }
  const config = configCheck(dir);
  const checks = [
    { name: 'node', ...nodeCheck() },
    { name: 'config', ...config },
    { name: 'hook', ...hookCheck(dir) },
    { name: 'editor', ...editorCheck(dir) },
    { name: 'react', ...reactCheck(dir) },
    { name: 'docs', ...docsCheck(dir, config.config ?? null) },
  ].map(({ name, ok, detail, fix }) => ({ name, ok, detail, fix: ok ? null : fix }));
  if (opts.json) io.stdout(jsonText({ checks }));
  else for (const c of checks) io.stdout(c.ok ? `ok ${c.name}: ${c.detail}\n` : `problem ${c.name}: ${c.detail}; fix: ${c.fix}\n`);
  return checks.every((c) => c.ok) ? 0 : 1;
}

export const readme = `## Doctor

\`\`\`console
$ npx portable-doc doctor
ok node: v22.12.0 (needs >=22)
problem config: no portable-doc.json from here up to the git root; fix: echo '{ "lint": {}, "exclude": [] }' > portable-doc.json
problem hook: not installed: .git/hooks/pre-commit; fix: npx portable-doc hook install
ok editor: no .vscode folder; not checked
ok react: no package.json script runs render, preview or book; not needed
ok docs: 12 docs, 0 failing validate
\`\`\`

Checks a repo's setup in one run, so a missing piece shows before a command
fails on it, and prints one line per check: \`ok\`, or \`problem\` with the
command that fixes it, run from the folder checked (the current one, or the
folder given). Node must be at or above the CLI's \`engines\` field;
\`portable-doc.json\` must be found and pass the same strict reader every
command uses, so an unknown key is named; the git pre-commit hook must be
installed and call portable-doc, as \`hook status\` reports. With a \`.vscode\`
folder, its \`settings.json\` must map \`*.pdoc.json\` or \`docs/\` to a schema
(see [examples/vscode](../../examples/vscode/README.md)). When a \`package.json\` script
runs render, preview or book, \`@portable-doc/react\` must be built. The
\`docs/\` folder must hold docs; doctor counts them and how many fail validate,
reading at most its first 10,000 files so a huge repo stays fast.

\`--json\` prints \`{ "checks": [{ "name", "ok", "detail", "fix" }] }\`, \`fix\`
null for a check that passed. Exit 0 when every check passes, 1 otherwise.`;
