// SPDX-License-Identifier: Apache-2.0
// lint's alt-redundant: alt text opening on "Image of", "Screenshot of" and the like, or only "image", which
// screen readers already announce; off until lint.altRedundant, on under the strict profile; lint.altRedundantAdd
// and lint.altRedundantRemove change the phrases. lint --fix takes the phrase off and capitalises what is left,
// keeping an alt that would be left empty; captions are not checked; MCP lint gives the same rows and fix.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { fixRedundantAlts } from './lint-alt-redundant.js';
import { lint } from './lint-core.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-alt-redundant-')));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const img = (alt, more = {}) => ({ type: 'image', src: 'shot.png', alt, ...more });
const on = (blocks, more = {}) => lint(blocks, String, { altRedundant: true, ...more }).filter((p) => p.rule === 'alt-redundant');
const fixed = (alt, more = {}) => {
  const blocks = [img(alt)];
  const result = fixRedundantAlts(blocks, { altRedundant: true, ...more });
  return { alt: blocks[0].alt, ...result };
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

test('alt opening on "Image of" or the like, or only "image", is named; other alt, captions and the rule off are not', () => {
  assert.deepEqual(on([img('Image of the deploy dashboard')]), [
    { rule: 'alt-redundant', path: '/blocks/0', message: 'the alt text opens on "Image of", which screen readers already announce; write "The deploy dashboard"' },
  ]);
  for (const alt of ['  screenshot of settings', 'A picture of the harbour', 'PHOTO OF a boat', 'Photograph of a pier', 'an image of a map', 'Icon of a gear', 'Graphic of: sales'])
    assert.equal(on([img(alt)]).length, 1, alt);
  assert.deepEqual(on([img('image')]), [
    { rule: 'alt-redundant', path: '/blocks/0', message: 'the alt text "image" says only what screen readers already announce; say what the image shows in alt' },
  ]);
  for (const alt of ['Imagery of the coast', 'The image of a ship', 'Pictures from the trip', 'Screenshots'])
    assert.deepEqual(on([img(alt)]), [], alt);
  const captioned = { type: 'figure', caption: 'Image of the deploy dashboard', child: img('The deploy dashboard') };
  assert.deepEqual(on([captioned, img('Harbour at dawn', { caption: 'Picture of the harbour' })]), [], 'captions are visible text');
  assert.deepEqual(lint([img('Image of the deploy dashboard')]), [], 'off until lint.altRedundant');
  assert.equal(on([img('Diagram of the flow')], { altRedundantAdd: ['Diagram of'] }).length, 1, 'altRedundantAdd');
  assert.deepEqual(on([img('Icon of a gear')], { altRedundantRemove: ['icon of'] }), [], 'altRedundantRemove');
  assert.ok(LINT_FIXABLE.has('alt-redundant'));
});

test('the fix takes the phrase off and capitalises what is left, and keeps an alt that would be left empty', () => {
  assert.deepEqual(fixed('Image of the deploy dashboard'), { alt: 'The deploy dashboard', fixes: [{ rule: 'alt-redundant', path: '/blocks/0', message: 'Image of the deploy dashboard -> The deploy dashboard' }], left: [] });
  assert.equal(fixed('screenshot of settings').alt, 'Settings');
  assert.equal(fixed('A screenshot of: the "Save" button').alt, 'The "Save" button', 'longest phrase first, a colon off');
  assert.deepEqual(fixed('image'), { alt: 'image', fixes: [], left: [{ rule: 'alt-redundant', path: '/blocks/0', message: 'kept, as the alt would be left empty; say what the image shows' }] });
  assert.equal(fixed('Image of').alt, 'Image of', 'nothing after the phrase: kept');
  assert.equal(fixed('Diagram of the flow', { altRedundantAdd: ['diagram of'] }).alt, 'The flow');
  const off = [img('Image of a boat')];
  assert.deepEqual(fixRedundantAlts(off, {}), { fixes: [], left: [] });
  assert.equal(off[0].alt, 'Image of a boat');
});

test('lint --fix rewrites the alt; strict turns it on; lint.severity and bad keys apply; MCP lint matches', async () => {
  const dir = path.join(tmp, 'folder');
  fs.mkdirSync(dir);
  const write = (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  const doc = { blocks: [img('Image of the deploy dashboard'), img('image', { src: 'other.png' }), { type: 'figure', caption: 'Image of the build page', child: img('The build page', { src: 'build.png' }) }] };
  write('shots.json', doc);
  const rules = (out) => JSON.parse(out).filter((p) => p.rule === 'alt-redundant');
  assert.deepEqual(rules((await call(['lint', '--json', 'shots.json'], dir)).stdout), [], 'off by default');

  write('portable-doc.json', { extends: 'strict' });
  const strict = await call(['lint', '--json', 'shots.json'], dir);
  const rows = rules(strict.stdout);
  assert.deepEqual(rows.map((p) => p.path), ['/blocks/0', '/blocks/1'], strict.stderr);
  write('portable-doc.json', { lint: { altRedundant: true, severity: { 'alt-redundant': 'error' } } });
  assert.deepEqual(rules((await call(['lint', '--json', 'shots.json'], dir)).stdout).map((p) => p.severity), ['error', 'error'], 'lint.severity applies');
  write('portable-doc.json', { lint: { altRedundant: 'yes' } });
  assert.match((await call(['lint', 'shots.json'], dir)).stderr, /"lint\.altRedundant" must be true or false/);
  write('portable-doc.json', { lint: { altRedundant: true, altRedundantAdd: 'diagram of' } });
  assert.match((await call(['lint', 'shots.json'], dir)).stderr, /"lint\.altRedundantAdd" must be a list of phrases/);

  write('portable-doc.json', { lint: { altRedundant: true } });
  const fix = await call(['lint', '--fix', '--write', 'shots.json'], dir);
  assert.match(fix.stderr, /shots\.json: fixed alt-redundant at \/blocks\/0: Image of the deploy dashboard -> The deploy dashboard/);
  assert.match(fix.stderr, /shots\.json: left alt-redundant at \/blocks\/1: kept, as the alt would be left empty/);
  const written = JSON.parse(fs.readFileSync(path.join(dir, 'shots.json'), 'utf8'));
  assert.deepEqual(written.blocks.map((b) => b.alt ?? b.child.alt), ['The deploy dashboard', 'image', 'The build page']);
  assert.equal(written.blocks[2].caption, 'Image of the build page', 'the caption is left');

  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message });
  const mcpRows = (args) => callTool({}, 'lint', { doc, ...args }).then((r) => r.structuredContent.problems.filter((p) => p.rule === 'alt-redundant').map(strip));
  assert.deepEqual(await mcpRows({ profile: 'strict' }), rows.map(strip));
  assert.deepEqual(await mcpRows({ config: { lint: { altRedundant: true } } }), rows.map(strip));
  assert.deepEqual(await mcpRows({}), []);
  const viaFix = (await callTool({}, 'lint', { doc, config: { lint: { altRedundant: true } }, fix: true })).structuredContent;
  assert.equal(viaFix.doc.blocks[0].alt, 'The deploy dashboard');
  assert.deepEqual(viaFix.fixed.filter((f) => f.rule === 'alt-redundant'), [{ rule: 'alt-redundant', path: '/blocks/0', before: 'Image of the deploy dashboard', after: 'The deploy dashboard' }]);
});
