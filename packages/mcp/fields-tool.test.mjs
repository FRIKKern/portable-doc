// SPDX-License-Identifier: Apache-2.0
// The fields tool gives what portable-doc fields --json and --schema print, and fills answers as
// fields --set does, from the same shared functions. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const DOC = {
  title: 'Release checklist',
  blocks: [
    { type: 'field-string', id: 'version', label: 'Version', value: '1.4.0' },
    { type: 'field-number', id: 'blockers', label: 'Open blockers', required: true },
    { type: 'field-select', label: 'Channel', options: [{ value: 'beta' }, { value: 'stable' }] },
    { type: 'field-color', id: 'badge', label: 'Badge' },
  ],
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fields-tool-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const FILE = path.join(tmp, 'release.json');
fs.writeFileSync(FILE, JSON.stringify(DOC));

async function cli(args) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: true };
  assert.equal(await main(['fields', ...args], io), 0);
  return JSON.parse(stdout);
}

test('fields gives the rows and the schema portable-doc fields prints', async () => {
  const reply = await callTool({}, 'fields', { doc: DOC });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, { fields: await cli([FILE, '--json']), schema: await cli([FILE, '--schema']) });
  const { fields, schema } = reply.structuredContent;
  assert.deepEqual(fields.map((f) => f.id), ['version', 'blockers', 'channel', 'badge']);
  assert.deepEqual(schema.properties.channel.enum, ['beta', 'stable']);
  assert.equal(schema.properties.badge.pattern, '^#[0-9a-fA-F]{6}$');
  assert.deepEqual(schema.required, ['blockers']);
});

test('fields fills checked answers as --set does, and names each refused one', async () => {
  const answers = { blockers: 0, channel: 'stable', badge: '#1a7f37' };
  fs.writeFileSync(path.join(tmp, 'answers.json'), JSON.stringify(answers));
  const filled = await callTool({}, 'fields', { doc: DOC, answers });
  assert.deepEqual(filled.structuredContent, { doc: await cli([FILE, '--set', path.join(tmp, 'answers.json')]), problems: [] });
  assert.equal(DOC.blocks[1].value, undefined, 'the doc sent is left as it is');
  const refused = await callTool({}, 'fields', { doc: DOC, answers: { blockers: 'none', channel: 'nightly', badge: 'green', owner: 'Ann' } });
  assert.equal(refused.structuredContent.doc, null);
  assert.deepEqual(refused.structuredContent.problems.map((p) => p.field), ['blockers', 'channel', 'badge', 'owner']);
  const missing = await callTool({}, 'fields', { doc: DOC, answers: {} });
  assert.deepEqual(missing.structuredContent.problems, [{ field: 'blockers', message: 'is required and has no value' }]);
});
