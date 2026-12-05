// SPDX-License-Identifier: Apache-2.0
// MCP lint with suggest_config: true gives the lint section portable-doc lint --suggest-config
// proposes for a folder of the same docs, from the same suggestion(), with each rule's count, and
// writes nothing: no problems an error, up to max a warning, more off. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
// 152 words in sentences of 8: long-paragraph at the default 150, never long-sentence.
const long = (n) => ({ type: 'paragraph', content: text(Array.from({ length: 19 }, () => `Boat ${n} rests by the quiet pier at dawn.`).join(' ')) });
const image = (n) => ({ type: 'image', src: `https://example.com/dock-${n}.jpg` });
const docs = [
  { name: 'dock.json', doc: { title: 'Dock', blocks: [{ type: 'heading', level: 1, content: text('Dock') }, image(1), image(2), image(3)] } },
  { name: 'moorings.json', doc: { title: 'Moorings', blocks: Array.from({ length: 20 }, (_, i) => long(i)) } },
  { name: 'notes/tides.json', doc: { title: 'Tides', blocks: Array.from({ length: 20 }, (_, i) => long(20 + i)) } },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-lint-suggest-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
for (const d of docs) {
  fs.mkdirSync(path.dirname(path.join(tmp, d.name)), { recursive: true });
  fs.writeFileSync(path.join(tmp, d.name), JSON.stringify(d.doc));
}
const before = () => fs.readdirSync(tmp, { recursive: true }).sort();
const files = before();

const lint = async (args) => {
  const reply = await callTool({}, 'lint', args);
  assert.equal(reply.isError, undefined, reply.content[0].text);
  return reply.structuredContent;
};

/** lint --suggest-config on the folder: its lint section and the count of each rule its table lists. */
async function cli(...flags) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: true };
  assert.equal(await main(['lint', '--suggest-config', '--no-config', ...flags, tmp], io), 0);
  const [section, table] = stdout.split('\n\n');
  const counts = table.split('\n').slice(1).filter(Boolean).map((line) => line.match(/^(?:# | {2})(\S+)\s+(\d+) {2}/)).map(([, rule, n]) => ({ rule, problems: Number(n) }));
  return { ...JSON.parse(section), counts };
}

const count = (out, rule) => out.counts.find((c) => c.rule === rule).problems;

test('no problems is an error, up to max a warning, more off, as lint --suggest-config proposes for the folder', async () => {
  const out = await lint({ docs, suggest_config: true });
  assert.deepEqual([count(out, 'long-sentence'), count(out, 'image-alt'), count(out, 'long-paragraph')], [0, 3, 40]);
  assert.equal(out.lint.severity['long-sentence'], 'error');
  assert.equal(out.lint.severity['image-alt'], 'warning');
  assert.equal(out.lint.severity['long-paragraph'], 'off');
  // A rule with no setting to run on is left out of the section, but counted.
  assert.equal(Object.hasOwn(out.lint.severity, 'heading-case'), false);
  assert.ok(out.counts.some((c) => c.rule === 'heading-case'));
  assert.deepEqual(out, await cli());
  assert.deepEqual(before(), files, 'nothing written');
});

test('max 2 turns image-alt off, as --max 2 does', async () => {
  const out = await lint({ docs, suggest_config: true, max: 2 });
  assert.equal(out.lint.severity['image-alt'], 'off');
  assert.equal(out.lint.severity['long-sentence'], 'error');
  assert.deepEqual(out, await cli('--max', '2'));
});

test("config's ignore, only and off rules are still counted, and a setting it gives lets its rule be proposed", async () => {
  const plain = await lint({ docs, suggest_config: true });
  const out = await lint({ docs, suggest_config: true, config: { lint: { only: ['image-alt'], severity: { 'long-sentence': 'off' }, headingCase: 'sentence' } } });
  assert.deepEqual(out.counts.find((c) => c.rule === 'long-paragraph'), { rule: 'long-paragraph', problems: 40 });
  assert.equal(out.lint.severity['long-sentence'], 'error');
  assert.equal(out.lint.severity['heading-case'], 'error');
  assert.equal(Object.hasOwn(plain.lint.severity, 'heading-case'), false);
  // One doc alone: its own counts.
  const one = await lint({ doc: docs[0].doc, suggest_config: true });
  assert.equal(count(one, 'image-alt'), 3);
  assert.equal(count(one, 'long-paragraph'), 0);
});

test('max without suggest_config, a max out of range, and suggest_config with ignore or fix are InvalidParams', async () => {
  const invalid = (pattern) => (e) => (assert.equal(e.code, ErrorCode.InvalidParams, e.message), assert.match(e.message, pattern), true);
  await assert.rejects(callTool({}, 'lint', { docs, max: 2 }), invalid(/max .*suggest_config/));
  await assert.rejects(callTool({}, 'lint', { docs, suggest_config: true, max: 1001 }), invalid(/max must be a whole number from 0 to 1000/));
  await assert.rejects(callTool({}, 'lint', { docs, suggest_config: true, ignore: ['image-alt'] }), invalid(/cannot go with ignore/));
  await assert.rejects(callTool({}, 'lint', { docs, suggest_config: true, fix: true }), invalid(/cannot go with fix/));
  await assert.rejects(callTool({}, 'lint', { docs, suggest_config: 'yes' }), invalid(/suggest_config must be true or false/));
});
