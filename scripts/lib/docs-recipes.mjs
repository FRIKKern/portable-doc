// SPDX-License-Identifier: Apache-2.0
// The docs site's Recipes page: short task-first walk-throughs from docs/recipes/recipes.json, each a
// goal and its commands in order. They run when the site is built, through the CLI's own main() in a
// fresh copy of the recipe's sample folder (docs/recipes/<id>/), colours off, nothing fetched and the
// site's fixed day as today (docs-site-clock.mjs), so the page shows what each command prints. A step
// names its exit code (`exit`, default 0) and lines its output must hold (`shows`); one that exits
// otherwise, prints otherwise or throws fails the build, naming the recipe. A step with `mcp` runs the MCP server's bin with those arguments (its config
// lines; no server starts). main() answers with a promise and the build is synchronous, so writeRecipes
// runs this file as a child, as the Command line page's examples run.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../../packages/cli/index.js';
import { cut } from './docs-cli-examples.mjs';
import { withSiteClock } from './docs-site-clock.mjs';
import { siteEnv } from './docs-site-env.mjs';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const RECIPES_DIR = path.join(root, 'docs', 'recipes');
const MCP_BIN = 'packages/mcp/bin/portable-doc-mcp.mjs';
const folderUrl = 'https://github.com/FRIKKern/portable-doc/tree/main/docs/recipes/';

const escapeHtml = (value) => String(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');
const inline = (text) => escapeHtml(text).replace(/`([^`]+)`/g, '<code>$1</code>');
const argvOf = (line) => [...line.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)].map(([, single, double, bare]) => single ?? double ?? bare);
const without = (text, folders) => [...folders].reduce((out, folder) => out.split(`${folder}${path.sep}`).join('').split(folder).join('.'), text);

/** The recipes of `dir`/recipes.json, in page order. */
export const readRecipes = (dir = RECIPES_DIR) => JSON.parse(fs.readFileSync(path.join(dir, 'recipes.json'), 'utf8'));

// One step in the working folder: { line, output, code }.
async function runStep(step) {
  if (step.mcp !== undefined) {
    const child = spawnSync(process.execPath, [path.join(root, MCP_BIN), ...argvOf(step.mcp)], { cwd: root, encoding: 'utf8' });
    return { line: `$ node ${MCP_BIN} ${step.mcp}`, output: without(`${child.stderr}${child.stdout}`, new Set([root, fs.realpathSync(root)])), code: child.status ?? 1 };
  }
  let output = '';
  const write = (text) => { output += text; };
  const refuse = () => Promise.reject(new Error('no network while the docs site builds'));
  const code = await withSiteClock(() => main(argvOf(step.run), { stdout: write, stderr: write, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false, fetch: refuse }));
  return { line: `$ portable-doc ${step.run}`, output, code };
}

/** Runs `recipe`'s steps in order in a fresh copy of its folder: [{ say, line, output, code }]. Throws naming the recipe when a step fails. */
export async function runRecipe(recipe, dir = RECIPES_DIR) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-recipe-'));
  const was = process.cwd();
  const names = ['NO_COLOR', 'PORTABLE_DOC_WEBHOOK', 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM'];
  const env = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  const runs = [];
  try {
    fs.cpSync(path.join(dir, recipe.id), work, { recursive: true });
    process.chdir(work);
    Object.assign(process.env, { NO_COLOR: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' });
    delete process.env.PORTABLE_DOC_WEBHOOK;
    if (recipe.git && spawnSync('git', ['init', '-q'], { cwd: work, stdio: 'ignore' }).status !== 0) throw new Error('git init failed');
    for (const step of recipe.steps) {
      const run = await runStep(step);
      run.output = without(run.output, new Set([fs.realpathSync(work), work])).replace(/\n+$/, '');
      const missing = (step.shows ?? []).find((text) => !run.output.includes(text));
      if (run.code !== (step.exit ?? 0)) throw new Error(`${run.line} exited ${run.code}, not ${step.exit ?? 0}: ${run.output.split('\n')[0]}`);
      if (missing !== undefined) throw new Error(`${run.line} no longer prints "${missing}"`);
      runs.push({ say: step.say ?? '', ...run });
    }
    return runs;
  } catch (error) {
    throw new Error(`Recipe "${recipe.title}" (docs/recipes/${recipe.id}): ${error?.message ?? String(error)}`, { cause: error });
  } finally {
    process.chdir(was);
    for (const [name, value] of Object.entries(env)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/** What the page shows for one step: the command line, its output cut, then its exit code when not 0. */
export const shownStep = ({ line, output, code }) => `${line}\n${cut(output || '(no output)')}${code === 0 ? '' : `\n(exit ${code})`}`;

/** The page body: a contents list, then one section per recipe with its steps as they ran. */
export function recipesBody(recipes, runs) {
  const contents = recipes.map(({ id, title }) => `<li><a href="#${escapeHtml(id)}">${escapeHtml(title)}</a></li>`).join('');
  const sections = recipes.map((recipe, i) => {
    const id = escapeHtml(recipe.id);
    const steps = runs[i].map((run) => `<li>${run.say ? `<p>${inline(run.say)}</p>` : ''}<pre class="source recipe-run"><code>${escapeHtml(shownStep(run))}</code></pre></li>`).join('');
    return `<section class="recipe" id="${id}"><h2><a href="#${id}">${escapeHtml(recipe.title)}</a></h2><p>${inline(recipe.goal)}</p><ol>${steps}</ol>${recipe.then ? `<p>${inline(recipe.then)}</p>` : ''}<p class="stamp">Sample folder: <a href="${folderUrl}${encodeURIComponent(recipe.id)}">docs/recipes/${id}</a></p></section>`;
  }).join('');
  return `<h1>Recipes</h1><p class="lede">Start from a task, not a command name. Each recipe is a goal and its commands in order, run when this site was built in a small sample folder, with what they printed.</p><ul class="recipes">${contents}</ul>${sections}`;
}

/** Runs every recipe of `dir` in a child, writes recipes.html into `staging` with the site's `page` layout and returns its manifest entry. */
export function writeRecipes(staging, page, stamp, dir = RECIPES_DIR) {
  const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), dir], { cwd: root, env: siteEnv(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (child.status !== 0) throw new Error((child.stderr || child.error?.message || `recipes exited ${child.status}`).trim().split('\n').at(-1));
  const recipes = readRecipes(dir);
  fs.writeFileSync(path.join(staging, 'recipes.html'), page('Recipes', stamp, recipesBody(recipes, JSON.parse(child.stdout))));
  return { page: 'recipes.html', recipes: recipes.map(({ id }) => id) };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const dir = process.argv[2] ?? RECIPES_DIR;
    const runs = [];
    for (const recipe of readRecipes(dir)) runs.push(await runRecipe(recipe, dir));
    process.stdout.write(JSON.stringify(runs));
  } catch (error) {
    process.stderr.write(`${String(error?.message ?? error).split('\n')[0]}\n`);
    process.exitCode = 1;
  }
}
