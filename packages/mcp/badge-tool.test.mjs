// SPDX-License-Identifier: Apache-2.0
// The badge tool gives the same SVG bytes portable-doc badge writes for the same docs written as files. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-badge-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
// Three problems: guide holds a block type that does not validate; dock jumps from h1 to h4 and has an image with no alt.
const docs = [
  { name: 'guide.json', doc: { title: 'Guide', blocks: [{ type: 'heading', level: 1, text: 'Guide' }, { type: 'nope' }, para('Pack water before you sail.')] } },
  { name: 'dock.json', doc: { title: 'Dock', blocks: [{ type: 'heading', level: 1, text: 'Dock' }, { type: 'heading', level: 4, text: 'Fees' }, { type: 'image', src: 'https://example.com/dock.png' }] } },
];
for (const { name, doc } of docs) fs.writeFileSync(path.join(tmp, name), JSON.stringify(doc));

async function cli(args) {
  let stdout = '';
  let stderr = '';
  const io = { stdout: (t) => void (stdout += t), stderr: (t) => void (stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const status = await main(args, io);
  return { status, stdout, stderr };
}

const ariaLabel = (svg) => /aria-label="([^"]*)"/.exec(svg)?.[1];

test('metric problems on docs with three problems gives the bytes portable-doc badge --metric problems writes for a folder of them', async () => {
  const reply = await callTool({}, 'badge', { docs, metric: 'problems' });
  assert.equal(reply.isError, undefined, reply.content?.[0]?.text);
  const { status, stdout, stderr } = await cli(['badge', tmp, '--metric', 'problems']);
  assert.equal(status, 0, stderr);
  assert.equal(ariaLabel(stdout), 'problems: 3');
  assert.equal(reply.structuredContent.svg, stdout);
  // Amber: past ok (0), up to warn (10).
  assert.match(stdout, /fill="#a15c00"/);
  const strict = await callTool({}, 'badge', { docs, metric: 'problems', ok: 0, warn: 2 });
  const run = await cli(['badge', tmp, '--metric', 'problems', '--ok', '0', '--warn', '2']);
  assert.equal(strict.structuredContent.svg, run.stdout);
  assert.match(run.stdout, /fill="#c62828"/);
});

test('label changes the left text, as --label does', async () => {
  const reply = await callTool({}, 'badge', { docs, metric: 'problems', label: 'docs health' });
  assert.equal(ariaLabel(reply.structuredContent.svg), 'docs health: 3');
  assert.match(reply.structuredContent.svg, />docs health</);
  const { stdout } = await cli(['badge', tmp, '--metric', 'problems', '--label', 'docs health']);
  assert.equal(reply.structuredContent.svg, stdout);
});

test('an unknown metric, ok with a count, or ok past 100 for a11y is InvalidParams', async () => {
  for (const [args, words] of [
    [{ docs, metric: 'stars' }, /metric must be one of docs, words, problems, links, a11y/],
    [{ docs, metric: 'docs', ok: 1 }, /docs and words are counts/],
    [{ docs, metric: 'a11y', ok: 150 }, /ok takes a whole number from 0 to 100/],
  ]) {
    await assert.rejects(callTool({}, 'badge', args), (e) => e.code === ErrorCode.InvalidParams && words.test(e.message));
  }
});
