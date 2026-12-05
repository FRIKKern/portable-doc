// SPDX-License-Identifier: Apache-2.0
// lint's alt-redundant: alt text starting "image of", "screenshot of" and the like, or only "image", which screen
// readers already say; off until lint.altRedundant, on under the strict profile; --fix takes the phrase off and
// capitalises what is left, alt left empty stays; captions are not read; the same rows and fixes from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';

const ON = { lint: { altRedundant: true } };
const image = (alt, extra = {}) => ({ type: 'image', src: 'dashboard.png', alt, ...extra });
const ours = (problems) => problems.filter((p) => p.rule === 'alt-redundant');
const row = ({ rule, path, message }) => ({ rule, path, message });

/** `portable-doc lint doc.json` with `args` on the doc `blocks`, `config` as its portable-doc.json, in a temp git root. */
async function cli(blocks, config, args = ['--json']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alt-redundant-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'doc.json'), JSON.stringify({ blocks }));
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', 'doc.json', ...args], io);
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  assert.ok(r.status < 2, r.stderr);
  return r;
}
const problems = async (blocks, config) => ours(JSON.parse((await cli(blocks, config)).stdout));
const fixed = async (blocks, config) => {
  const r = await cli(blocks, config, ['--fix']);
  return { blocks: JSON.parse(r.stdout).blocks, stderr: r.stderr };
};
const mcp = async (blocks, config) => ours((await callTool({}, 'lint', { doc: { blocks }, ...(config ? { config } : {}) })).structuredContent.problems);

test('"Image of the deploy dashboard" is named and lint --fix makes it "The deploy dashboard"; "screenshot of settings" becomes "Settings"', async () => {
  const blocks = [image('Image of the deploy dashboard'), image('screenshot of settings'), image('The deploy dashboard')];
  const found = await problems(blocks, ON);
  assert.deepEqual(found.map((p) => p.path), ['/blocks/0', '/blocks/1']);
  assert.match(found[0].message, /^the alt text "Image of the deploy dashboard" starts with words screen readers already say, .*: "The deploy dashboard"$/);
  const r = await fixed(blocks, ON);
  assert.deepEqual(r.blocks.map((b) => b.alt), ['The deploy dashboard', 'Settings', 'The deploy dashboard']);
  assert.match(r.stderr, /doc\.json: fixed alt-redundant at \/blocks\/0: Image of the deploy dashboard -> The deploy dashboard\n/);
  assert.deepEqual(ours(lint(structuredClone(r.blocks), String, { altRedundant: true })), []);
});

test('the longer phrase goes whole, case and spacing aside, and phrases in a row all go', () => {
  const blocks = [image('An image of  a harbour'), image('PHOTOGRAPH OF boats'), image('a screenshot of an image of the editor'), image('Imagery of the coast'), image('Icon of a gear')];
  const { fixes } = fixDoc(blocks, new Set(), undefined, undefined, false, undefined, { altRedundant: true });
  assert.deepEqual(fixes.map((f) => f.path), ['/blocks/0', '/blocks/1', '/blocks/2', '/blocks/4']);
  assert.deepEqual(blocks.map((b) => b.alt), ['A harbour', 'Boats', 'The editor', 'Imagery of the coast', 'A gear']);
});

test('alt that is only "image", "Picture." or "Screenshot of" is named as image-alt would and not emptied', async () => {
  const blocks = [image('image'), image('Picture.'), image('Screenshot of')];
  const found = await problems(blocks, ON);
  assert.deepEqual(found.map((p) => p.path), ['/blocks/0', '/blocks/1', '/blocks/2']);
  for (const p of found) assert.match(p.message, /says only that it is an image, which screen readers already say; say what it shows in alt$/);
  const r = await fixed(blocks, ON);
  assert.deepEqual(r.blocks.map((b) => b.alt), ['image', 'Picture.', 'Screenshot of']);
  assert.doesNotMatch(r.stderr, /fixed alt-redundant/);
  assert.match(r.stderr, /left alt-redundant at \/blocks\/0: the alt text "image" says only/);
});

test('a caption starting "Image of" is not checked; nor is empty alt, which is image-alt\'s', async () => {
  const blocks = [image('Boats in the harbour', { caption: 'Image of the harbour at dawn' }), image('', { caption: 'Image of the harbour' })];
  assert.deepEqual(await problems(blocks, ON), []);
  const r = await fixed([blocks[0]], ON);
  assert.equal(r.blocks[0].caption, 'Image of the harbour at dawn');
});

test('off by default and with lint.altRedundant false; lint.altRedundantAdd and lint.altRedundantRemove change the phrases', async () => {
  const blocks = [image('Image of the dashboard'), image('Drawing of a boat'), image('Icon of a gear')];
  assert.deepEqual(await problems(blocks), []);
  assert.deepEqual(await problems(blocks, { lint: { altRedundant: false } }), []);
  assert.deepEqual(await mcp(blocks), []);
  const own = { lint: { altRedundant: true, altRedundantAdd: ['Drawing  of'], altRedundantRemove: ['icon of'] } };
  assert.deepEqual((await problems(blocks, own)).map((p) => p.path), ['/blocks/0', '/blocks/1']);
  assert.deepEqual((await fixed(blocks, own)).blocks.map((b) => b.alt), ['The dashboard', 'A boat', 'Icon of a gear']);
  for (const [config, message] of [[{ lint: { altRedundant: 'yes' } }, /"lint\.altRedundant" must be true or false/], [{ lint: { altRedundantAdd: 'drawing of' } }, /"lint\.altRedundantAdd" must be a list of phrases/]]) {
    const e = await callTool({}, 'lint', { doc: { blocks: [] }, config }).then(() => null, (err) => err);
    assert.match(e?.message ?? '', message);
  }
});

test('the strict profile turns it on, and lint.severity off silences it', async () => {
  const blocks = [image('Photo of the team')];
  assert.deepEqual((await problems(blocks, { extends: 'strict' })).map((p) => p.path), ['/blocks/0']);
  assert.deepEqual(await problems(blocks, { extends: 'strict', lint: { severity: { 'alt-redundant': 'off' } } }), []);
  assert.deepEqual((await callTool({}, 'lint', { doc: { blocks }, profile: 'strict' })).structuredContent.problems.filter((p) => p.rule === 'alt-redundant').map((p) => p.path), ['/blocks/0']);
});

test('MCP lint gives the CLI\'s rows, and its fix the CLI\'s alt text', async () => {
  const blocks = [image('Image of the deploy dashboard'), image('image'), { type: 'callout', tone: 'info', slots: { body: [image('graphic of a tide chart')] } }];
  const fromCli = await problems(blocks, ON);
  assert.deepEqual(fromCli.map((p) => p.path), ['/blocks/0', '/blocks/1', '/blocks/2/slots/body/0']);
  assert.deepEqual((await mcp(blocks, ON)).map(row), fromCli.map(row));
  const reply = (await callTool({}, 'lint', { doc: { blocks }, config: ON, fix: true })).structuredContent;
  assert.deepEqual(reply.fixed.filter((f) => f.rule === 'alt-redundant').map((f) => f.after), ['The deploy dashboard', 'A tide chart']);
  assert.deepEqual(reply.doc.blocks.map((b) => b.alt ?? b.slots.body[0].alt), (await fixed(blocks, ON)).blocks.map((b) => b.alt ?? b.slots.body[0].alt));
});
