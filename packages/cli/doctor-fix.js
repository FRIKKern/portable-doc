// SPDX-License-Identifier: Apache-2.0
// doctor --fix: each problem doctor finds that has a known repair, repaired by the owning command's own code (init's
// config, hook, editor and doc steps, check --write-baseline, a mkdir for the templates or journal folder), one step
// each: wrote, skipped (and why) or refused. A file there that is not ours is refused without --yes, a path outside the
// repo (real paths: links followed) is refused even with --yes, and an unknown config key is never removed: it is shown
// with the closest known key.

import fs from 'node:fs';
import path from 'node:path';
import { readBaseline } from './check-baseline.js';
import { CONFIG_FILE, findConfig, outside, readConfig, repoRoot } from './config.js';
import { jsonText, writeWords } from './shared.js';
import { shown } from './words.js';
import { run as check } from './commands/check.js';
import { hookFile, isOurs } from './commands/hook.js';
import { DEFAULTS, SCHEMA_FILE, docStep, editorStep, hookStep, writeOnce } from './commands/init.js';
import { docSchema } from './commands/schema.js';

/** The repairs doctor --fix knows, in the order it runs them; --only names one. */
export const FIX_STEPS = ['config', 'hook', 'editor', 'doc', 'baseline', 'templates', 'journal'];

const named = (file) => (file ? shown(path.relative(process.cwd(), file) || file) : null);
const failing = (checks, name) => checks.find((c) => c.name === name && !c.ok);

/** `file`'s real path: its nearest existing entry's links followed, the rest joined on; null when that entry is a link to nothing. */
function realOf(file) {
  const full = path.resolve(file);
  let at = full;
  while (!fs.lstatSync(at, { throwIfNoEntry: false }) && path.dirname(at) !== at) at = path.dirname(at);
  try {
    return path.join(fs.realpathSync(at), path.relative(at, full));
  } catch {
    return null;
  }
}

// The steps whose path portable-doc.json names: a refusal says which key to edit.
const CONFIG_PATHS = new Set(['baseline', 'templates', 'journal']);

/**
 * Why `step` does not write `file`: on real paths, it is not inside the repo `dir` is in (config.js's extends guard,
 * outside()), so `..`, an absolute path, or a link inside the repo to a folder outside it or to nothing is refused;
 * nor is anything in the repo's .git folder (its hooks and config) written.
 */
function escapes(dir, step, file) {
  const real = realOf(file);
  const rel = real === null ? null : path.relative(repoRoot(realOf(dir) ?? path.resolve(dir)), real);
  const where = rel === null || outside(rel) ? 'is outside the repo' : rel === '.git' || rel.startsWith(`.git${path.sep}`) ? "is in the repo's .git folder" : null;
  return where && `${where}; nothing is written there${CONFIG_PATHS.has(step) ? `: edit "${step}" in ${CONFIG_FILE}` : ''}`;
}

/** The steps for what `find()` reports now: [step, file, why refused or null, write() giving { done, why }]. */
function plan(dir, docs, find, yes, io) {
  const checks = find();
  const steps = [];
  if (failing(checks, 'config')) {
    const file = findConfig(dir);
    if (!file) steps.push(['config', path.join(dir, CONFIG_FILE), null, () => writeOnce(path.join(dir, CONFIG_FILE), jsonText(DEFAULTS), false)]);
    else steps.push(['config', file, configRefusal(dir), () => ({ done: 'skipped', why: 'already there' })]);
  }
  const hook = hookFile(dir);
  if (failing(checks, 'hook')) {
    const text = hook && fs.existsSync(hook) ? fs.readFileSync(hook, 'utf8') : undefined;
    if (hook === undefined) steps.push(['hook', null, null, () => ({ done: 'skipped', why: 'not in a git checkout; git init first' })]);
    else if (text !== undefined && !isOurs(text) && !yes) steps.push(['hook', hook, 'a pre-commit hook not ours is there; --yes adds ours to its end', null]);
    else steps.push(['hook', hook, null, () => hookStep(dir, true)]);
  }
  const editor = failing(checks, 'editor');
  if (editor) {
    const settings = path.join(dir, '.vscode', 'settings.json');
    const refused = editor.detail.includes('not plain JSON') ? 'not plain JSON (comments or trailing commas?); add the json.schemas entry by hand' : null;
    steps.push(['editor', settings, refused, () => {
      const schema = path.join(dir, SCHEMA_FILE);
      if (!fs.existsSync(schema)) writeOnce(schema, jsonText(docSchema()), false);
      return editorStep(settings, docs);
    }]);
  }
  const doc = failing(checks, 'docs');
  if (doc && /^no doc(s folder)? /.test(doc.detail)) steps.push(['doc', path.join(dir, docs, 'index.json'), null, () => docStep(path.join(dir, docs))]);
  let config = null;
  try {
    config = readConfig(dir);
  } catch {
    // The config step refuses it; nothing it names is repaired.
  }
  if (config?.baseline && failing(checks, 'baseline')) {
    const file = path.join(config.dir, config.baseline);
    const foreign = fs.existsSync(file) && !yes ? 'is there and is not a baseline; --yes writes one over it' : null;
    steps.push(['baseline', file, foreign, () => writeBaseline(dir, docs, config, file, io)]);
  }
  if (config?.templates && failing(checks, 'templates') && !fs.existsSync(config.templates)) steps.push(['templates', config.templates, null, () => made(config.templates)]);
  if (config?.journal && !fs.existsSync(config.journal)) steps.push(['journal', config.journal, null, () => made(config.journal)]);
  // Every path a step writes is held inside the repo, before any other reason (so --yes never writes outside it).
  // Not the hook's: git says where hooks go (a worktree's are in the main checkout's .git, or core.hooksPath).
  return steps.map(([step, file, refused, write]) => {
    if (step === 'hook' || !file) return [step, file, refused, write];
    const out = escapes(dir, step, file) ?? (step === 'editor' ? escapes(dir, step, path.join(dir, SCHEMA_FILE)) : null);
    return [step, file, out ?? refused, write];
  });
}

/** Why the config there is not rewritten: an unknown key or rule kept and shown with its closest known name, or the reader's message. */
function configRefusal(dir) {
  try {
    readConfig(dir);
    return null;
  } catch (error) {
    const unknown = /unknown (key|rule) "[^"]*"(?: in [\w.]+)?/.exec(error.message);
    if (unknown && error.near) return `${unknown[0]} is kept, never removed; the closest known ${unknown[1]} is "${shown(error.near)}": rename it by hand`;
    if (unknown) return `${unknown[0]} is kept, never removed; edit it by hand`;
    return `${error.message}; edit it by hand`;
  }
}

function made(folder) {
  fs.mkdirSync(folder, { recursive: true });
  return { done: 'wrote' };
}

/** check --write-baseline over the docs folder, with this config: wrote, or refused with check's own words. */
async function writeBaseline(dir, docs, config, file, io) {
  const err = [];
  try {
    await check([path.join(dir, docs), '--write-baseline', file, '--config', config.file], { ...io, stdout: () => {}, stderr: (t) => void err.push(t) });
  } catch (error) {
    return { done: 'refused', why: shown(error.message) };
  }
  const read = readBaseline(file);
  return read.error ? { done: 'refused', why: err.join('').trim().split('\n')[0] || read.error } : { done: 'wrote' };
}

/**
 * Run the repairs for what `find()` (doctor's checks) reports, printing one line a step; `only` limits it to one
 * step, `dryRun` writes nothing. Exit 1 when a step was refused, else 0; 2 when a file cannot be written.
 */
export async function fixSetup({ dir, docs, find, dryRun = false, only, yes = false, json = false }, io) {
  const steps = [];
  const seen = new Set();
  // Twice: a config written in the first pass names the baseline, templates and journal the second repairs.
  for (let pass = 0; pass < (dryRun ? 1 : 2); pass++) {
    for (const [step, file, refused, write] of plan(dir, docs, find, yes, io)) {
      if (seen.has(step)) continue;
      seen.add(step);
      let result;
      if (only !== undefined && only !== step) result = { done: 'skipped', why: `--only ${only}` };
      else if (refused) result = { done: 'refused', why: refused };
      else if (dryRun) result = { done: 'would write', why: null };
      else {
        try {
          result = await write();
        } catch (error) {
          io.stderr(`portable-doc doctor: ${step}: ${error?.path ? `cannot write ${shown(error.path)}: ` : ''}${writeWords(error)}\n`);
          return 2;
        }
      }
      steps.push({ step, file: named(result.file ?? file), done: result.done, why: result.why ?? null });
    }
  }
  if (json) io.stdout(`${JSON.stringify({ steps, checks: find() }, null, 2)}\n`);
  else if (!steps.length) io.stdout('nothing to fix: doctor finds no problem it has a repair for\n');
  else for (const s of steps) (s.done === 'refused' ? io.stderr : io.stdout)(`${s.step}: ${s.done}${s.file === null ? '' : ` ${s.file}`}${s.why ? ` (${s.why})` : ''}\n`);
  return steps.some((s) => s.done === 'refused') ? 1 : 0;
}
