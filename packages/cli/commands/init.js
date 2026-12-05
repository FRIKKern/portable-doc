// SPDX-License-Identifier: Apache-2.0
// `portable-doc init`: set a repo up in one step: portable-doc.json, the pre-commit hook, the editor's
// schema setting and a starter doc, or with --template a docs repo's shape (init-templates.js). Each step says what it wrote or why it skipped; nothing is overwritten without --yes.

import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE, parseConfig } from '../config.js';
import { hasComments, parseJsonc } from '../config-jsonc.js';
import { PROFILES, loadProfile, mergeUnder, profileKeys } from '../profiles.js';
import { UsageError, closest, jsonText, parseArgs, writeWords } from '../shared.js';
import { TEMPLATES } from '../init-templates.js';
import { fillTemplate } from '../templates.js';
import { shown } from '../words.js';
import { hookFile, isOurs, writeHook } from './hook.js';
import { starter, takeSets } from './new.js';
import { docSchema } from './schema.js';

export const order = 1.1;
export const synopsis = '[folder] [--docs <folder>] [--profile <name>] [--template <name> [--set NAME=VALUE]...] [--force] [--no-hook] [--no-editor] [--yes]';
export const summary = 'set a repo up: portable-doc.json, the pre-commit hook, the editor schema setting and a starter doc';
export const usage = `Usage: portable-doc init [folder] [--docs <folder>] [--profile <name>] [--template <name> [--set NAME=VALUE]...] [--force] [--no-hook] [--no-editor] [--yes] [--json]

Sets the folder (default the working one) up for PortableDoc, one step at a time; each prints
what it wrote, or why it skipped: already there.
  config   portable-doc.json with the default lint, exclude and format choices
  hook     the pre-commit hook "hook install --check" writes; outside git it skips
  schema   portable-doc.schema.json, what "portable-doc schema" prints
  editor   a json.schemas entry in .vscode/settings.json mapping the docs' .json files to that
           schema, and portable-doc.json read as JSONC (comments allowed), kept beside the
           file's other keys; a file that is not plain JSON is refused
  doc      a starter doc, index.json, when the docs folder is missing or empty
  --docs <folder>   the docs folder, inside the folder (default docs)
  --profile <name>  config from a profile, merged under the keys a portable-doc.json there has,
                    then each key it sets and what that does: relaxed (the defaults, every lint
                    rule a warning), strict (heading-jump, image-alt, link-words and table-head as
                    errors, heading-case in sentence case and long-sentence as warnings, 800 words
                    a section, and a hook refusing only the problems a commit adds), or a team's
                    own profile file, a portable-doc.json the config reader takes
  --template <name>  a docs repo's shape in place of the doc step: under the docs folder its folders, an
                    index with cards, a guide with steps, a glossary and an FAQ or endpoint; portable-doc.json
                    from the strict profile with site settings (index search.json, root true); and the publish
                    step, package.json's docs:check and docs:publish scripts. The templates:
${Object.entries(TEMPLATES).map(([name, t]) => `                      ${name}: ${t.about}; publish --to ${t.publish}`).join('\n')}
  --set <NAME=VALUE>  with --template, fill each {{NAME}} in its docs; project defaults to the folder's name
  --force           with --profile, the profile's value wins over a key the file has
  --no-hook         skip the hook
  --no-editor       skip the schema and the editor setting
  --yes             overwrite portable-doc.json (with --profile it is merged instead), the
                    schema file and a template's files, and add our lines to the end of a pre-commit
                    hook that is not ours
  --json            print { steps: [{ step, file, done, why }] }, done wrote, skipped or refused;
                    with --profile also profile: { name, keys: [{ key, value, does }] }
Exit: 0 each step wrote or skipped, 1 a step was refused, 2 usage error or a file that cannot be written.`;

export const flags = { '--docs': 'docs=', '--profile': 'profile=', '--template': 'template=', '--set': 'set=', '--force': 'force', '--no-hook': 'noHook', '--no-editor': 'noEditor', '--yes': 'yes', '--json': 'json' };

export const DEFAULTS = PROFILES.relaxed.config;
export const SCHEMA_FILE = 'portable-doc.schema.json';
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Write `text` to `file` unless it is there; with `yes`, overwrite it. */
export function writeOnce(file, text, yes) {
  if (fs.existsSync(file) && !yes) return { done: 'skipped', why: 'already there; --yes overwrites it' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return { done: 'wrote' };
}

/** --profile's config step: the profile merged under the file's own keys (`force`: the profile's win), checked by the config reader. */
function profileStep(file, profile, force) {
  let own = {};
  let comments = false;
  if (fs.existsSync(file)) {
    try {
      const text = fs.readFileSync(file, 'utf8');
      own = parseJsonc(text);
      comments = hasComments(text);
    } catch {
      return { done: 'refused', why: 'not plain JSON; fix it, or merge the profile by hand' };
    }
    if (!isMap(own)) return { done: 'refused', why: 'not an object; fix it, or merge the profile by hand' };
  }
  const { config, kept } = mergeUnder(own, profile.config, force);
  try {
    parseConfig(config, CONFIG_FILE, file);
  } catch (error) {
    return { done: 'refused', why: `merged with the profile it would not be read: ${error.message}` };
  }
  const keptWhy = kept.length ? `kept its own ${kept.join(', ')}; --force takes the profile's` : null;
  if (fs.existsSync(file) && JSON.stringify(config) === JSON.stringify(own)) return { done: 'skipped', why: keptWhy ?? 'already there' };
  if (comments) return { done: 'refused', why: 'it has comments, which merging would lose; merge the profile by hand' };
  fs.writeFileSync(file, jsonText(config));
  return { done: 'wrote', why: keptWhy };
}

export function hookStep(dir, yes, newOnly = false) {
  const file = hookFile(dir);
  if (file === undefined) return { file: null, done: 'skipped', why: 'not in a git checkout' };
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  if (isOurs(text)) return { file, done: 'skipped', why: 'already there' };
  if (text !== undefined && !yes) return { file, done: 'skipped', why: 'a pre-commit hook not ours is there; --yes adds ours to its end' };
  writeHook(file, text, 'check', false, 'pre-commit', newOnly);
  return { file, done: 'wrote' };
}

export function editorStep(file, docs) {
  const entry = { fileMatch: [`${docs}/**/*.json`], url: `./${SCHEMA_FILE}` };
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
  const mapped = list.some((e) => isMap(e) && e.url === entry.url && Array.isArray(e.fileMatch) && e.fileMatch.includes(entry.fileMatch[0]));
  // VS Code reads portable-doc.json as JSONC, so its comments are not marked as errors; an association there is kept.
  const associations = settings['files.associations'] ?? {};
  const jsonc = !isMap(associations) || Object.hasOwn(associations, CONFIG_FILE);
  if (mapped && jsonc) return { done: 'skipped', why: 'already there' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const more = jsonc ? {} : { 'files.associations': { ...associations, [CONFIG_FILE]: 'jsonc' } };
  fs.writeFileSync(file, `${JSON.stringify({ ...settings, 'json.schemas': mapped ? list : [...list, entry], ...more }, null, 2)}\n`);
  return { done: 'wrote' };
}

export function docStep(folder) {
  const file = path.join(folder, 'index.json');
  if (fs.existsSync(folder) && fs.readdirSync(folder).some((name) => !name.startsWith('.'))) return { file, done: 'skipped', why: 'the docs folder has files already' };
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(file, jsonText(starter('Welcome')), { flag: 'wx' });
  return { file, done: 'wrote' };
}

/** `word` as one shell word in an npm script: bare when it is plain, else in double quotes. */
const shellWord = (word) => (/^[\w./-]+$/.test(word) ? word : `"${word.replace(/["$\`\\]/g, '\\$&')}"`);

/** The publish step: `scripts` added to package.json, its other keys and scripts kept; a script of ours it names differently is kept without `yes`. */
function scriptsStep(file, scripts, yes) {
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, jsonText({ private: true, scripts }));
    return { done: 'wrote' };
  }
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return { done: 'refused', why: 'not plain JSON; add the docs:check and docs:publish scripts by hand' };
  }
  if (!isMap(pkg) || !(pkg.scripts === undefined || isMap(pkg.scripts))) return { done: 'refused', why: 'not an object with a scripts object; add the scripts by hand' };
  const own = pkg.scripts ?? {};
  const kept = Object.keys(scripts).filter((name) => Object.hasOwn(own, name) && own[name] !== scripts[name] && !yes);
  const add = Object.fromEntries(Object.entries(scripts).filter(([name]) => !kept.includes(name)));
  const keptWhy = kept.length ? `kept its own ${kept.join(', ')}; --yes takes ours` : null;
  if (Object.entries(add).every(([name, value]) => own[name] === value)) return { done: 'skipped', why: keptWhy ?? 'already there' };
  fs.writeFileSync(file, jsonText({ ...pkg, scripts: { ...own, ...add } }));
  return { done: 'wrote', why: keptWhy };
}

/** --template's steps: its docs under `dir`/`docs`, `values` filled, then package.json's scripts; a UsageError naming the templates. */
function templateSteps(name, dir, docs, values, yes) {
  if (!Object.hasOwn(TEMPLATES, name)) {
    const near = closest(name, Object.keys(TEMPLATES));
    throw new UsageError(`no template ${shown(name)}${near ? `; did you mean ${near}?` : ''}; the templates: ${Object.keys(TEMPLATES).join(', ')}`);
  }
  const t = TEMPLATES[name];
  const write = (file, text) => () => ({ file, ...writeOnce(file, text, yes) });
  const folder = shellWord(docs);
  const scripts = { 'docs:check': `portable-doc check ${folder}`, 'docs:publish': `portable-doc publish ${folder} --to ${t.publish} -o site` };
  return [
    ...Object.entries(t.docs).map(([file, doc]) => ['doc', write(path.join(dir, docs, file), jsonText(fillTemplate(doc, values).doc))]),
    ['publish', () => { const file = path.join(dir, 'package.json'); return { file, ...scriptsStep(file, scripts, yes) }; }],
  ];
}

export async function run(args, io) {
  const { sets, rest } = takeSets(args);
  const { files, opts } = parseArgs(flags, rest);
  if (files.length > 1) throw new UsageError('init takes one folder');
  if (files[0] === '-') throw new UsageError('init sets up a folder; it does not read stdin');
  const dir = path.resolve(files[0] ?? '.');
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new UsageError(`${shown(files[0])} is not a folder`);
  const docs = path.relative(dir, path.resolve(dir, opts.docs ?? 'docs')).split(path.sep).join('/');
  if (docs === '' || docs === '..' || docs.startsWith('../') || path.isAbsolute(docs)) throw new UsageError('--docs names a folder inside the folder set up');
  if (opts.force && opts.profile === undefined) throw new UsageError('--force goes with --profile');
  if (opts.template !== undefined && opts.profile !== undefined) throw new UsageError('--template sets its own config; leave out --profile');
  if (sets.size && opts.template === undefined) throw new UsageError('--set goes with --template');
  const profile = opts.profile === undefined ? null : loadProfile(opts.profile);
  const shape = opts.template === undefined ? null : templateSteps(opts.template, dir, docs, { project: path.basename(dir), ...Object.fromEntries(sets) }, opts.yes);
  const config = shape ? { ...PROFILES.strict.config, index: 'search.json', root: true } : DEFAULTS;
  const configFile = path.join(dir, CONFIG_FILE);
  const steps = [];
  const plan = [
    ['config', () => ({ file: configFile, ...(profile ? profileStep(configFile, profile, opts.force) : writeOnce(configFile, jsonText(config), opts.yes)) })],
    ...(opts.noHook ? [] : [['hook', () => hookStep(dir, opts.yes, shape ? PROFILES.strict.newOnly : profile?.newOnly)]]),
    ...(opts.noEditor ? [] : [
      ['schema', () => ({ file: path.join(dir, SCHEMA_FILE), ...writeOnce(path.join(dir, SCHEMA_FILE), jsonText(docSchema()), opts.yes) })],
      ['editor', () => ({ file: path.join(dir, '.vscode', 'settings.json'), ...editorStep(path.join(dir, '.vscode', 'settings.json'), docs) })],
    ]),
    ...(shape ?? [['doc', () => docStep(path.join(dir, docs))]]),
  ];
  const named = (file) => (file === null ? null : shown(path.relative(process.cwd(), file) || file));
  for (const [step, act] of plan) {
    let result;
    try {
      result = act();
    } catch (error) {
      io.stderr(`portable-doc init: ${step}: ${error?.path ? `cannot write ${shown(error.path)}: ` : ''}${writeWords(error)}\n`);
      return 2;
    }
    steps.push({ step, file: named(result.file), done: result.done, why: result.why ?? null });
  }
  const keys = profile && [...profileKeys(profile.config), ...(profile.newOnly ? [{ key: 'hook', value: 'check --staged --new-since HEAD', does: 'The pre-commit hook refuses only the problems a commit adds.' }] : [])];
  if (opts.json) io.stdout(`${JSON.stringify({ steps, ...(profile ? { profile: { name: profile.name, keys } } : {}) }, null, 2)}\n`);
  else {
    for (const s of steps) (s.done === 'refused' ? io.stderr : io.stdout)(`${s.step}: ${s.done}${s.file === null ? '' : ` ${s.file}`}${s.why ? ` (${s.why})` : ''}\n`);
    if (profile) io.stdout(`profile ${shown(profile.name)} sets:\n${keys.map((k) => `  ${k.key} ${JSON.stringify(k.value)}${k.does ? `: ${k.does}` : ''}\n`).join('')}`);
  }
  return steps.some((s) => s.done === 'refused') ? 1 : 0;
}

export const readme = `## Init

\`\`\`console
$ npx portable-doc init
config: wrote portable-doc.json
hook: wrote .git/hooks/pre-commit
schema: wrote portable-doc.schema.json
editor: wrote .vscode/settings.json
doc: wrote docs/index.json
\`\`\`

Sets a repo up in one step: a \`portable-doc.json\` with the default lint,
exclude and format choices (see [A config file](#a-config-file)); the
pre-commit hook \`hook install --check\` writes (see [Hook](#hook)); the
schema \`portable-doc schema\` prints, as \`portable-doc.schema.json\`, and a
\`json.schemas\` entry in \`.vscode/settings.json\` mapping every \`.json\` file
under the docs folder to it; and a starter doc, \`index.json\`, as \`new\`
writes, when the docs folder is missing or empty. \`--docs <folder>\` names the
docs folder (default \`docs\`); a folder argument sets up that folder instead of
the working one.

Each step prints what it wrote, or why it skipped: a second run skips every
one. Nothing is overwritten without \`--yes\`, which rewrites
\`portable-doc.json\` and the schema file and adds our lines to the end of a
pre-commit hook that is not ours. An existing \`.vscode/settings.json\` keeps
its other keys; one that is not plain JSON (VS Code also reads comments) is
refused, saying so on stderr, and \`init\` exits 1. Outside git the hook step
skips. \`--no-hook\` and \`--no-editor\` leave those steps out; \`--json\`
prints \`{ steps: [{ step, file, done, why }] }\`.

\`--profile <name>\` starts the repo with a ready set of checks: the
profile's keys are merged under the ones a \`portable-doc.json\` there
already has, which are kept (\`--force\` lets the profile's win), the result
is checked by the config reader before it is written, and \`init\` then prints
each key the profile sets and what it does. \`relaxed\` is the defaults above,
every lint rule a warning. \`strict\` makes heading-jump, image-alt,
link-words and table-head errors, holds headings to sentence case
(heading-case, a warning) and long-sentence as a warning, sets a budget of 800
words a top-level section, and writes the pre-commit hook in its
\`--new-only\` form, refusing only the problems a commit adds; dead links fail
\`check\` as errors under both. A path names a team's own profile, a
\`portable-doc.json\` the config reader takes; an unknown key in it is a usage
error naming the key. \`--json\` then adds \`profile: { name, keys: [{ key,
value, does }] }\`.

\`--template <name>\` starts a docs repo from a working shape in place of the
starter doc: \`docs-site\` writes \`guides/\`, \`reference/\` and \`faq/\` under the
docs folder, an \`index.json\` whose cards link a guide with steps, a glossary
and an FAQ; \`handbook\` and \`api-reference\` do the same for a team handbook
and an API reference (with an \`api-endpoint\` doc). \`portable-doc.json\` gets
the strict profile and site settings (\`index\` and \`root\`), and
\`package.json\` \`docs:check\` and \`docs:publish\` scripts. \`--set NAME=VALUE\`
fills each \`{{NAME}}\` in the docs; \`project\` defaults to the folder's name.
No prompt is asked, an existing file is kept without \`--yes\`, an existing
\`package.json\` keeps its own keys and gains the two scripts, and the result
passes \`check\`. An unknown name lists the templates.`;
