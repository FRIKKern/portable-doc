// SPDX-License-Identifier: Apache-2.0
// `portable-doc init`: set a repo up in one step: portable-doc.json, the pre-commit hook, the editor's
// schema setting and a starter doc. Each step says what it wrote or why it skipped; nothing is overwritten without --yes.

import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE } from '../config.js';
import { UsageError, jsonText, parseArgs, writeWords } from '../shared.js';
import { shown } from '../words.js';
import { hookFile, isOurs, writeHook } from './hook.js';
import { starter } from './new.js';
import { configSchema } from '../config-schema.js';
import { docSchema } from './schema.js';

export const order = 1.1;
export const synopsis = '[folder] [--docs <folder>] [--no-hook] [--no-editor] [--yes]';
export const summary = 'set a repo up: portable-doc.json, the pre-commit hook, the editor schema setting and a starter doc';
export const usage = `Usage: portable-doc init [folder] [--docs <folder>] [--no-hook] [--no-editor] [--yes] [--json]

Sets the folder (default the working one) up for PortableDoc, one step at a time; each prints
what it wrote, or why it skipped: already there.
  config   portable-doc.json with the default lint, exclude and format choices
  hook     the pre-commit hook "hook install --check" writes; outside git it skips
  schema   portable-doc.schema.json, what "portable-doc schema" prints
  config-schema   portable-doc.config.schema.json, what "portable-doc schema --config" prints
  editor   json.schemas entries in .vscode/settings.json mapping the docs' .json files and
           portable-doc.json to those schemas, kept beside the file's other keys; a file that
           is not plain JSON is refused
  doc      a starter doc, index.json, when the docs folder is missing or empty
  --docs <folder>   the docs folder, inside the folder (default docs)
  --no-hook         skip the hook
  --no-editor       skip the schemas and the editor setting
  --yes             overwrite portable-doc.json and the schema files, and add our lines to the
                    end of a pre-commit hook that is not ours
  --json            print { steps: [{ step, file, done, why }] }, done wrote, skipped or refused
Exit: 0 each step wrote or skipped, 1 a step was refused, 2 usage error or a file that cannot be written.`;

export const flags = { '--docs': 'docs=', '--no-hook': 'noHook', '--no-editor': 'noEditor', '--yes': 'yes', '--json': 'json' };

export const DEFAULTS = { lint: {}, exclude: [], format: { canonical: false } };
const SCHEMA_FILE = 'portable-doc.schema.json';
const CONFIG_SCHEMA_FILE = 'portable-doc.config.schema.json';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Write `text` to `file` unless it is there; with `yes`, overwrite it. */
function writeOnce(file, text, yes) {
  if (fs.existsSync(file) && !yes) return { done: 'skipped', why: 'already there; --yes overwrites it' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return { done: 'wrote' };
}

function hookStep(dir, yes) {
  const file = hookFile(dir);
  if (file === undefined) return { file: null, done: 'skipped', why: 'not in a git checkout' };
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  if (isOurs(text)) return { file, done: 'skipped', why: 'already there' };
  if (text !== undefined && !yes) return { file, done: 'skipped', why: 'a pre-commit hook not ours is there; --yes adds ours to its end' };
  writeHook(file, text, 'check');
  return { file, done: 'wrote' };
}

function editorStep(file, docs) {
  const entries = [{ fileMatch: [`${docs}/**/*.json`], url: `./${SCHEMA_FILE}` }, { fileMatch: [CONFIG_FILE], url: `./${CONFIG_SCHEMA_FILE}` }];
  let settings = {};
  if (fs.existsSync(file)) {
    try {
      settings = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return { done: 'refused', why: 'not plain JSON (comments or trailing commas?); add the json.schemas entry by hand' };
    }
    if (!isMap(settings) || !(settings['json.schemas'] === undefined || Array.isArray(settings['json.schemas']))) return { done: 'refused', why: 'not an object with a json.schemas list; add the entry by hand' };
  }
  const list = settings['json.schemas'] ?? [];
  const missing = entries.filter((entry) => !list.some((e) => isMap(e) && e.url === entry.url && Array.isArray(e.fileMatch) && e.fileMatch.includes(entry.fileMatch[0])));
  if (!missing.length) return { done: 'skipped', why: 'already there' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ ...settings, 'json.schemas': [...list, ...missing] }, null, 2)}\n`);
  return { done: 'wrote' };
}

function docStep(folder) {
  const file = path.join(folder, 'index.json');
  if (fs.existsSync(folder) && fs.readdirSync(folder).some((name) => !name.startsWith('.'))) return { file, done: 'skipped', why: 'the docs folder has files already' };
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(file, jsonText(starter('Welcome')), { flag: 'wx' });
  return { file, done: 'wrote' };
}

export async function run(args, io) {
  const { files, opts } = parseArgs(flags, args);
  if (files.length > 1) throw new UsageError('init takes one folder');
  if (files[0] === '-') throw new UsageError('init sets up a folder; it does not read stdin');
  const dir = path.resolve(files[0] ?? '.');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new UsageError(`${shown(files[0])} is not a folder`);
  const docs = path.relative(dir, path.resolve(dir, opts.docs ?? 'docs')).split(path.sep).join('/');
  if (docs === '' || docs === '..' || docs.startsWith('../') || path.isAbsolute(docs)) throw new UsageError('--docs names a folder inside the folder set up');
  const steps = [];
  const plan = [
    ['config', () => ({ file: path.join(dir, CONFIG_FILE), ...writeOnce(path.join(dir, CONFIG_FILE), jsonText(DEFAULTS), opts.yes) })],
    ...(opts.noHook ? [] : [['hook', () => hookStep(dir, opts.yes)]]),
    ...(opts.noEditor ? [] : [
      ['schema', () => ({ file: path.join(dir, SCHEMA_FILE), ...writeOnce(path.join(dir, SCHEMA_FILE), jsonText(docSchema()), opts.yes) })],
      ['config-schema', () => ({ file: path.join(dir, CONFIG_SCHEMA_FILE), ...writeOnce(path.join(dir, CONFIG_SCHEMA_FILE), jsonText(configSchema()), opts.yes) })],
      ['editor', () => ({ file: path.join(dir, '.vscode', 'settings.json'), ...editorStep(path.join(dir, '.vscode', 'settings.json'), docs) })],
    ]),
    ['doc', () => docStep(path.join(dir, docs))],
  ];
  const named = (file) => (file === null ? null : shown(path.relative(process.cwd(), file) || file));
  for (const [step, act] of plan) {
    let result;
    try {
      result = act();
    } catch (error) {
      io.stderr(`portable-doc init: ${step}: ${writeWords(error)}\n`);
      return 2;
    }
    steps.push({ step, file: named(result.file), done: result.done, why: result.why ?? null });
  }
  if (opts.json) io.stdout(`${JSON.stringify({ steps }, null, 2)}\n`);
  else for (const s of steps) (s.done === 'refused' ? io.stderr : io.stdout)(`${s.step}: ${s.done}${s.file === null ? '' : ` ${s.file}`}${s.why ? ` (${s.why})` : ''}\n`);
  return steps.some((s) => s.done === 'refused') ? 1 : 0;
}

export const readme = `## Init

\`\`\`console
$ npx portable-doc init
config: wrote portable-doc.json
hook: wrote .git/hooks/pre-commit
schema: wrote portable-doc.schema.json
config-schema: wrote portable-doc.config.schema.json
editor: wrote .vscode/settings.json
doc: wrote docs/index.json
\`\`\`

Sets a repo up in one step: a \`portable-doc.json\` with the default lint,
exclude and format choices (see [A config file](#a-config-file)); the
pre-commit hook \`hook install --check\` writes (see [Hook](#hook)); the
schema \`portable-doc schema\` prints, as \`portable-doc.schema.json\`, and the
one \`schema --config\` prints, as \`portable-doc.config.schema.json\`, with
\`json.schemas\` entries in \`.vscode/settings.json\` mapping every \`.json\` file
under the docs folder to the first and \`portable-doc.json\` to the second;
and a starter doc, \`index.json\`, as \`new\` writes, when the docs folder is
missing or empty. \`--docs <folder>\` names the
docs folder (default \`docs\`); a folder argument sets up that folder instead of
the working one.

Each step prints what it wrote, or why it skipped: a second run skips every
one. Nothing is overwritten without \`--yes\`, which rewrites
\`portable-doc.json\` and the schema files and adds our lines to the end of a
pre-commit hook that is not ours. An existing \`.vscode/settings.json\` keeps
its other keys; one that is not plain JSON (VS Code also reads comments) is
refused, saying so on stderr, and \`init\` exits 1. Outside git the hook step
skips. \`--no-hook\` and \`--no-editor\` leave those steps out; \`--json\`
prints \`{ steps: [{ step, file, done, why }] }\`.`;
