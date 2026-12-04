// SPDX-License-Identifier: Apache-2.0
// The translations tool gives what portable-doc translations --json gives for the same docs written
// as files, from the same function, with no git (so nothing is stale).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-translations-tool-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const h = (id, level, text) => ({ ...(id ? { id } : {}), type: 'heading', level, text });
const p = (text) => ({ type: 'paragraph', text });
const doc = (title, ...blocks) => ({ title, blocks });
const GUIDE = doc('Guide', h('setup', 2, 'Setup'), p('Set it up.'), h('tides', 2, 'Tides'), p('Read the tides.'));
const DOCK = doc('Dock', h(null, 2, 'Fuel'), p('Diesel at six.'));
const DOCS = [
  { name: 'guide.json', doc: GUIDE },
  { name: 'guide.nb.json', doc: doc('Guide', h('setup', 2, 'Oppsett'), p('Sett det opp.')) },
  { name: 'dock.json', doc: DOCK },
  { name: 'dock.de.json', doc: doc('Dock', h(null, 2, 'Treibstoff')) },
  { name: 'dock.nb.json', doc: doc('Dock', h(null, 2, 'Drivstoff'), h(null, 3, 'Priser')) },
];

async function cli(dir, ...more) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const status = await main(['translations', dir, '--json', ...more], io);
  return { status, out: JSON.parse(stdout) };
}

const write = (dir, docs) => {
  for (const { name, doc: d } of docs) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(d));
  }
  return dir;
};

test('translations is a listed, local, read-only tool', () => {
  const tool = TOOLS.find((t) => t.name === 'translations');
  assert.ok(tool, 'no translations tool');
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.annotations.openWorldHint, false);
  assert.deepEqual(tool.inputSchema.required, ['docs']);
});

test('the tool gives what translations --json gives for the same docs: missing and incomplete, nothing stale', async () => {
  for (const [docs, args] of [
    [DOCS, {}],
    [DOCS.map((d) => ({ ...d, name: d.name.replace(/^(\w+)\.(\w\w)\.json$/, '$2/$1.json').replace(/^(\w+)\.json$/, 'en/$1.json') })), {}],
    [DOCS.map((d) => ({ ...d, name: `nb/${d.name}` })), { source: 'nb' }],
  ]) {
    const dir = write(fs.mkdtempSync(path.join(tmp, 'docs-')), docs);
    const { status, out } = await cli(args.source ? path.join(dir, 'nb') : dir, ...(args.source ? ['--source', args.source] : []));
    assert.equal(status, 0);
    const reply = await callTool({}, 'translations', { docs: args.source ? docs.map((d) => ({ ...d, name: d.name.slice(3) })) : docs, ...args });
    assert.equal(reply.isError, undefined, reply.content?.[0]?.text);
    assert.deepEqual(reply.structuredContent, out);
    assert.ok(out.problems.length > 0);
    assert.ok(out.problems.every((pr) => pr.kind !== 'stale'));
  }
  const reply = (await callTool({}, 'translations', { docs: DOCS })).structuredContent;
  assert.deepEqual(reply.problems.map((pr) => [pr.kind, pr.translation]), [['incomplete', 'dock.nb.json'], ['missing', 'guide.de.json'], ['incomplete', 'guide.nb.json']]);
  assert.deepEqual(reply.problems[2].lacks, [{ id: 'tides', level: 2, text: 'Tides' }]);
});

test('layout folders reads nb/ beside en/ even when names have suffixes', async () => {
  const docs = [{ name: 'en/guide.json', doc: GUIDE }, { name: 'nb/guide.json', doc: GUIDE }, { name: 'en/guide.de.json', doc: GUIDE }];
  assert.deepEqual((await callTool({}, 'translations', { docs })).structuredContent.languages.map((l) => l.lang), ['nb']);
  assert.deepEqual((await callTool({}, 'translations', { docs, layout: 'suffix' })).structuredContent.languages.map((l) => l.lang), ['de']);
});

test('a bad name, a name used twice, a bad source or layout is InvalidParams naming it', async () => {
  const invalid = (words) => (error) => error.code === ErrorCode.InvalidParams && words.test(error.message);
  await assert.rejects(callTool({}, 'translations', { docs: [{ name: '../guide.json', doc: GUIDE }] }), invalid(/docs\[0\]\.name must be a relative \.json path/));
  await assert.rejects(callTool({}, 'translations', { docs: [{ name: 'a.json', doc: GUIDE }, { name: 'a.json', doc: GUIDE }] }), invalid(/docs\[1\]\.name "a\.json" is already/));
  await assert.rejects(callTool({}, 'translations', { docs: DOCS, source: 'not a tag' }), invalid(/source must be a language tag/));
  await assert.rejects(callTool({}, 'translations', { docs: DOCS, layout: 'sideways' }), invalid(/layout|must be equal to one of/));
});
