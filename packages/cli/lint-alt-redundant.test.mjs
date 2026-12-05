// SPDX-License-Identifier: Apache-2.0
// lint's alt-redundant: image alt opening "image of", "screenshot of" and the like, or only "image", named; lint --fix
// takes the opening off and capitalises what is left, alt that would be empty left; captions never checked; off until
// lint.altRedundant, on under the strict profile; lint.altRedundantAdd and lint.altRedundantRemove change the openings;
// the same rows from MCP lint and the playground.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { lintFixOf, lintOf } from '../../scripts/playground/lint.js';
import { lintOptionsOf, readSettings } from '../../scripts/playground/settings.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-alt-redundant-')));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const image = (alt, caption) => ({ type: 'image', src: 'deploy.png', alt, ...(caption ? { caption } : {}) });
const hits = (blocks, options = {}, meta) => lint(blocks, String, { altRedundant: true, meta, ...options }).filter((p) => p.rule === 'alt-redundant');
const fixed = (alt, options = {}) => {
  const blocks = [image(alt)];
  const out = fixDoc(blocks, new Set(), undefined, undefined, false, undefined, { altRedundant: true, ...options });
  return { alt: blocks[0].alt, fixes: out.fixes.filter((f) => f.rule === 'alt-redundant'), left: out.left };
};

async function call(args, cwd) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(cwd);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

test('"Image of the deploy dashboard" is named and fixed to "The deploy dashboard"; "screenshot of settings" becomes "Settings"', () => {
  assert.deepEqual(hits([image('Image of the deploy dashboard')]), [
    { rule: 'alt-redundant', path: '/blocks/0', message: 'the alt text opens "Image of", which a screen reader says already before it; start with what the image shows' },
  ]);
  assert.deepEqual(fixed('Image of the deploy dashboard'), { alt: 'The deploy dashboard', fixes: [{ rule: 'alt-redundant', path: '/blocks/0', message: 'Image of the deploy dashboard -> The deploy dashboard' }], left: [] });
  assert.equal(fixed('screenshot of settings').alt, 'Settings');
  assert.equal(fixed('  A SCREENSHOT OF  the iOS app ').alt, 'The iOS app', 'case and spaces aside, the rest kept');
  assert.equal(fixed('An image of a chart').alt, 'A chart', 'the longer opening first');
  for (const alt of ['picture of', 'photo of', 'photograph of', 'graphic of', 'icon of', 'a picture of']) assert.equal(hits([image(`${alt} a ferry`)]).length, 1, alt);
  for (const alt of ['Imagery of the coast', 'Images of boats', 'The image of a ferry', 'Photos from the trip']) assert.deepEqual(hits([image(alt)]), [], alt);
});

test('alt that is only "image", or would be empty, is named as image-alt names it and lint --fix leaves it', () => {
  const left = { rule: 'alt-redundant', path: '/blocks/0', message: 'the alt text image says only that it is an image, which a screen reader says already; say what it shows in alt' };
  assert.deepEqual(hits([image('image')]), [left]);
  assert.deepEqual(fixed('image'), { alt: 'image', fixes: [], left: [left] });
  assert.equal(fixed('Screenshot of').alt, 'Screenshot of');
  assert.equal(hits([image(' Picture ')]).length, 1);
  assert.deepEqual(hits([image('')]), [], 'no alt is image-alt\'s');
});

test('a caption starting "Image of" is not checked; nested images are', () => {
  assert.deepEqual(hits([image('Fishing boats at dawn', 'Image of the harbour at dawn')]), []);
  const nested = [{ id: 'box', type: 'callout', slots: { body: [image('Photo of the quay')] } }];
  assert.deepEqual(hits(nested).map((p) => p.path), ['/blocks/0/slots/body/0']);
});

test('lint.altRedundantAdd names more openings, lint.altRedundantRemove leaves some alone; a doc not in English uses only the added', () => {
  assert.equal(hits([image('Diagram of the build')], { altRedundantAdd: ['diagram of'] }).length, 1);
  assert.equal(fixed('Diagram of the build', { altRedundantAdd: ['Diagram  of'] }).alt, 'The build');
  assert.deepEqual(hits([image('Icon of a gear')], { altRedundantRemove: ['icon of'] }), []);
  assert.deepEqual(hits([image('image')], { altRedundantRemove: ['Image'] }), []);
  assert.deepEqual(hits([image('Image of a ferry')], {}, { lang: 'nb' }), []);
  assert.equal(hits([image('Bilde av en ferje')], { altRedundantAdd: ['bilde av'] }, { lang: 'nb' }).length, 1);
  assert.equal(hits([image('Image of a ferry')], {}, { lang: 'en-GB' }).length, 1);
});

test('off until lint.altRedundant; the strict profile turns it on; lint --fix writes the fix; MCP lint and the playground give the same rows', async () => {
  const doc = { blocks: [image('Image of the deploy dashboard'), image('screenshot', 'Image of the settings page')] };
  assert.deepEqual(lint(doc.blocks, String).filter((p) => p.rule === 'alt-redundant'), []);
  assert.equal(LINT_FIXABLE.has('alt-redundant'), true);
  const dir = path.join(tmp, 'strict');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  const plain = await call(['lint', '--json', 'doc.json'], dir);
  assert.deepEqual(JSON.parse(plain.stdout), [], plain.stderr);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ extends: 'strict' }));
  const strict = await call(['lint', '--json', 'doc.json'], dir);
  assert.equal(strict.status, 1, strict.stderr);
  const rows = JSON.parse(strict.stdout);
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['alt-redundant', '/blocks/0'], ['alt-redundant', '/blocks/1']]);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { altRedundant: 'yes' } }));
  assert.match((await call(['lint', 'doc.json'], dir)).stderr, /"lint\.altRedundant" must be true or false/);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { altRedundant: true, altRedundantAdd: 'diagram of' } }));
  assert.match((await call(['lint', 'doc.json'], dir)).stderr, /"lint\.altRedundantAdd" must be a list of phrases/);

  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message });
  const viaProfile = (await callTool({}, 'lint', { doc, profile: 'strict' })).structuredContent.problems;
  assert.deepEqual(viaProfile.map(strip), rows.map(strip));
  const config = { lint: { altRedundant: true } };
  assert.deepEqual((await callTool({}, 'lint', { doc, config })).structuredContent.problems.map(strip), rows.map(strip));
  assert.deepEqual((await callTool({}, 'lint', { doc })).structuredContent.problems, []);
  const options = lintOptionsOf(readSettings(JSON.stringify(config)).config);
  assert.deepEqual(lintOf(doc, 1000, options).list.map(strip), rows.map(strip));

  const mcpFixed = (await callTool({}, 'lint', { doc, config, fix: true })).structuredContent;
  assert.equal(mcpFixed.doc.blocks[0].alt, 'The deploy dashboard');
  assert.equal(lintFixOf(doc, options).doc.blocks[0].alt, 'The deploy dashboard');
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ extends: 'strict' }));
  const fix = await call(['lint', '--fix', '--write', 'doc.json'], dir);
  assert.match(fix.stderr, /doc\.json: fixed alt-redundant at \/blocks\/0: Image of the deploy dashboard -> The deploy dashboard\n/);
  assert.match(fix.stderr, /doc\.json: left alt-redundant at \/blocks\/1: the alt text screenshot says only that it is an image/);
  const written = JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8'));
  assert.deepEqual(written.blocks.map((b) => [b.alt, b.caption]), [['The deploy dashboard', undefined], ['screenshot', 'Image of the settings page']]);
});
