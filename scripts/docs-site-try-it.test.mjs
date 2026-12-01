import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';
import { playgroundExamples } from './playground/examples.mjs';
import { opening } from './playground/ways-in.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-try-it-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('a block page links into the playground opened on its example, and the build manifest records the target', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const callout = fs.readFileSync(path.join(out, 'blocks', 'callout.html'), 'utf8');
  assert.match(callout, /<a class="try-it" href="\.\.\/playground\.html#example=block-callout">Try it in the playground<\/a>/);
  const build = JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json'), 'utf8'));
  const ids = new Set(build.playground.examples);
  for (const block of build.blocks) {
    if (block.golden === null) {
      assert.equal(block.playground, null, `${block.type}: no golden, so no example to link to`);
      assert.doesNotMatch(fs.readFileSync(path.join(out, 'blocks', `${block.type}.html`), 'utf8'), /Try it in the playground/);
    } else {
      assert.equal(block.playground, `playground.html#example=block-${block.type}`);
      assert.ok(ids.has(`block-${block.type}`), `${block.type}: the playground has no such example`);
    }
  }
});

test("#example=<id> opens that example with the menu on it; an unknown id with nothing close opens the starter and says so", async () => {
  const examples = playgroundExamples();
  const callout = examples.find((example) => example.id === 'block-callout');
  const opened = await opening(examples, '#example=block-callout');
  assert.equal(opened.text, JSON.stringify(callout.doc, null, 2));
  assert.equal(opened.exampleId, 'block-callout');
  assert.equal(opened.status, 'Loaded callout.');
  assert.equal(opened.broken, undefined);

  const unknown = await opening(examples, '#example=block-no-such-type');
  assert.equal(unknown.text, JSON.stringify(examples[0].doc, null, 2));
  assert.equal(unknown.exampleId, examples[0].id);
  assert.equal(unknown.status, `There is no example called "block-no-such-type". Showing ${examples[0].label} instead.`);
  assert.equal(unknown.broken, true);

  const cased = await opening(examples, '#example=Block-Callout');
  assert.equal(cased.exampleId, 'block-callout', 'a near id opens its closest example');
  assert.match(cased.status, /^There is no example called "Block-Callout"; did you mean/, 'ids match exactly, so it says so');
});
