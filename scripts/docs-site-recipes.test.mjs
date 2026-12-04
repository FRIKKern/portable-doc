// SPDX-License-Identifier: Apache-2.0
// The docs site's Recipes page: each recipe of docs/recipes/recipes.json with its commands and the
// output a fresh run in its sample folder gives; a broken sample fails the build naming the recipe;
// the page is linked from the home page, searchable and in llms.txt; two builds give the same bytes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';
import { RECIPES_DIR, readRecipes, runRecipe, shownStep, writeRecipes } from './lib/docs-recipes.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-recipes-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const unescape = (html) => html.replaceAll('&quot;', '"').replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&');
const page = (title, stamp, body) => `<title>${title}</title><main>${body}</main>\n`;

test('the built site has a Recipes page with each recipe, its commands and the output a fresh run gives', async () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const html = fs.readFileSync(path.join(out, 'recipes.html'), 'utf8');
  const recipes = readRecipes();
  assert.ok(recipes.length >= 5 && recipes.length <= 8, `${recipes.length} recipes`);
  for (const recipe of recipes) {
    const section = new RegExp(`<section class="recipe" id="${recipe.id}">([\\s\\S]*?)</section>`).exec(html)?.[1];
    assert.ok(section, `recipes.html: no section for ${recipe.id}`);
    const shown = [...section.matchAll(/<pre class="source recipe-run"><code>([\s\S]*?)<\/code><\/pre>/g)].map(([, code]) => unescape(code));
    const fresh = await runRecipe(recipe);
    assert.deepEqual(shown, fresh.map(shownStep), `${recipe.id}: the output shown is not what a fresh run gives`);
    assert.ok(fresh.some((run) => run.output !== ''), `${recipe.id}: no step printed anything`);
  }
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /<a href="recipes\.html">Recipes<\/a>/);
  assert.ok(JSON.parse(fs.readFileSync(path.join(out, 'search.json'), 'utf8')).entries.some((entry) => entry.page === 'recipes.html' && entry.anchor === 'team-words'), 'search.json holds no recipe');
  assert.match(fs.readFileSync(path.join(out, 'llms.txt'), 'utf8'), /^- \[Recipes\]\(recipes\.html\): /m);
});

test('a recipe whose sample is broken fails the build, naming the recipe', () => {
  const dir = path.join(tmp, 'broken');
  fs.cpSync(RECIPES_DIR, dir, { recursive: true });
  const file = path.join(dir, 'new-problems-only', 'pr', 'tides.md');
  fs.writeFileSync(file, '# Tides\n\n## High water\n\nTides turn twice a day.\n');
  const staging = fs.mkdtempSync(path.join(tmp, 'staging-'));
  assert.throws(() => writeRecipes(staging, page, 'stamp', dir), /Recipe "Gate a pull request on new problems only" \(docs\/recipes\/new-problems-only\): \$ portable-doc check docs\/ --baseline check-baseline\.json exited 0, not 1/);
  fs.writeFileSync(path.join(dir, 'team-words', 'docs', 'harbour.json'), '{ "blocks": [');
  fs.writeFileSync(file, fs.readFileSync(path.join(RECIPES_DIR, 'new-problems-only', 'pr', 'tides.md')));
  assert.throws(() => writeRecipes(staging, page, 'stamp', dir), /Recipe "Keep a team's words consistent"/);
});

test('two builds of the Recipes page give the same bytes', () => {
  const [a, b] = ['a', 'b'].map((name) => fs.mkdtempSync(path.join(tmp, `build-${name}-`)));
  assert.deepEqual(writeRecipes(a, page, 'stamp'), { page: 'recipes.html', recipes: readRecipes().map(({ id }) => id) });
  writeRecipes(b, page, 'stamp');
  assert.ok(fs.readFileSync(path.join(a, 'recipes.html')).equals(fs.readFileSync(path.join(b, 'recipes.html'))), 'two builds differ');
});
