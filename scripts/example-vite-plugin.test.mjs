import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { portableDoc } from '../examples/vite-plugin/src/plugin.mjs';

// The Vite plugin example's transform, called as Vite calls it, against the workspace packages so
// the example cannot rot. Its output goes on to Vite's JSON step, so here it is imported as JSON
// from a data: URL, as that step would make it the module's default export.

const plugin = portableDoc();
const sample = fs.readFileSync(new URL('../examples/vite-plugin/src/intro.pdoc.json', import.meta.url), 'utf8');
const ctx = { error(msg) { throw new Error(msg); } };
const asModule = async (out) =>
  (await import(`data:application/json,${encodeURIComponent(out.code)}`, { with: { type: 'json' } })).default;

test('a .pdoc.json import becomes html with heading ids, plain text, headings and a title', async () => {
  assert.equal(plugin.name, 'portable-doc');
  assert.equal(plugin.enforce, 'pre', 'runs before Vite parses the JSON itself');
  const doc = await asModule(plugin.transform.call(ctx, sample, '/app/src/x.pdoc.json'));
  assert.equal(doc.title, 'Docs in the bundle');
  assert.match(doc.html, /<h1[^>]* id="docs-in-the-bundle"/);
  assert.match(doc.text, /How it works/);
  assert.match(doc.text, /rendered when the app was built/);
  assert.doesNotMatch(doc.text, /<[a-z]/);
  assert.deepEqual(doc.headings, [
    { level: 1, text: 'Docs in the bundle', id: 'docs-in-the-bundle' },
    { level: 2, text: 'How it works', id: 'how-it-works' },
  ]);
  for (const { id } of doc.headings) assert.ok(doc.html.includes(`id="${id}"`), `#${id} is in the html`);
});

test('a query after the id still counts; other .json files are left to Vite', async () => {
  assert.ok(plugin.transform.call(ctx, sample, '/app/src/x.pdoc.json?import'));
  assert.equal(plugin.transform.call(ctx, sample, '/app/src/x.json'), null);
  assert.equal(plugin.transform.call(ctx, sample, '/app/src/x.pdoc.json.js'), null);
});

test('without a title, the first heading names the doc', async () => {
  const doc = await asModule(plugin.transform.call(ctx, JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Only' }] }), 'x.pdoc.json'));
  assert.equal(doc.title, 'Only');
});

test('a doc failing validate stops the build through this.error, naming its code and path', () => {
  const bad = JSON.stringify({ blocks: [{ type: 'paragraph', text: 'ok' }, { type: 'no-such-block' }] });
  assert.throws(() => plugin.transform.call(ctx, bad, 'x.pdoc.json'), /x\.pdoc\.json fails validate: unknown_block_type at \/blocks\/1/);
  assert.throws(() => plugin.transform.call(ctx, '{ nope', 'x.pdoc.json'), /x\.pdoc\.json is not JSON/);
});
