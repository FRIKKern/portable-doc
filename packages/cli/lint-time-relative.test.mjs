// SPDX-License-Identifier: Apache-2.0
// lint's time-relative: words that go stale ("currently", "new", "next month") named so docs say a date instead,
// off until lint.timeRelative; a sentence with an ISO date or version is anchored; code, quotes, links' words and
// headings left alone; lint.timeRelativeAdd and lint.timeRelativeRemove change the list, a non-English doc uses the
// add list only; not fixable; the same rows from MCP lint.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const text = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const para = (...values) => ({ type: 'paragraph', content: values.map((v) => (typeof v === 'string' ? text(v) : v)) });
const ours = (problems) => problems.filter((p) => p.rule === 'time-relative');
const on = (more = {}) => ({ timeRelative: true, ...more });
const hits = (blocks, options = on(), meta) => ours(lint(blocks, String, { ...options, meta })).map((p) => p.message.match(/^"([^"]+)"/)[1]);
const row = ({ rule, path, message }) => ({ rule, path, message });

/** The CLI's `lint --json` on the doc, with `config` as its portable-doc.json, in a temp git root. */
async function cli(doc, config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'time-relative-'));
  fs.mkdirSync(path.join(root, '.git'));
  fs.writeFileSync(path.join(root, 'doc.json'), JSON.stringify(doc));
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(root);
  try {
    r.status = await main(['lint', 'doc.json', '--json'], io);
  } finally {
    process.chdir(back);
    fs.rmSync(root, { recursive: true });
  }
  assert.ok(r.status < 2, r.stderr);
  return ours(JSON.parse(r.stdout));
}
const mcp = async (doc, config) => ours((await callTool({}, 'lint', { doc, ...(config ? { config } : {}) })).structuredContent.problems);

test('"This is currently in beta" is named, with a message asking for a date or version; the rule is not fixable', async () => {
  const doc = { blocks: [para('This is currently in beta.')] };
  const problems = await cli(doc, { lint: { timeRelative: true } });
  assert.deepEqual(problems.map((p) => p.path), ['/blocks/0']);
  assert.match(problems[0].message, /^"currently" goes stale .*write the date or version/);
  assert.ok(!LINT_FIXABLE.has('time-relative'));
});

test('a sentence holding an ISO date or a version is anchored; the next sentence is not', () => {
  assert.deepEqual(hits([para('As of 2026-12-04, this is currently in beta.')]), []);
  assert.deepEqual(hits([para('Since v2.1 the export is new. Exports are currently slow.')]), ['currently']);
  assert.deepEqual(hits([para('As of ', text('2026-12', ['strong']), ', the API is new.')]), []);
});

test('"the new API" is named, and timeRelativeRemove ["new"] leaves it; timeRelativeAdd names more', () => {
  const blocks = [para('Read the new API guide; it is ready for now.')];
  assert.deepEqual(hits(blocks), ['new']);
  assert.deepEqual(hits(blocks, on({ timeRelativeRemove: ['new'] })), []);
  assert.deepEqual(hits(blocks, on({ timeRelativeAdd: ['for now'] })), ['new', 'for now']);
});

test('code, quotes, links\' words, headings and quote blocks are left alone; "renewal" and "newest" are not "new"', () => {
  const blocks = [
    para('Run ', text('new-release --soon', ['code']), ' to build.'),
    para('She said "it ships soon" and left.'),
    para('See ', { type: 'link', href: 'https://example.com/latest', children: [text('the latest notes')] }, '.'),
    { type: 'heading', level: 2, content: [text('What is new today')] },
    { type: 'quote', content: [text('Soon we will all be here.')] },
    { type: 'code', language: 'text', code: 'currently' },
    para('The renewal form is the newest one.'),
  ];
  assert.deepEqual(hits(blocks), []);
});

test('a doc whose meta.lang is not English uses only the add list', () => {
  const blocks = [para('Funksjonen er ny nå, currently in beta.')];
  assert.deepEqual(hits(blocks, on(), { lang: 'nb' }), []);
  assert.deepEqual(hits(blocks, on({ timeRelativeAdd: ['nå'] }), { lang: 'nb' }), ['nå']);
  assert.deepEqual(hits(blocks, on(), { lang: 'en-GB' }), ['currently']);
});

test('off by default: no problems without lint.timeRelative, in lint() and the CLI', async () => {
  const doc = { blocks: [para('This is currently in beta and coming soon.')] };
  assert.deepEqual(hits(doc.blocks, {}), []);
  assert.deepEqual(await cli(doc), []);
});

test('MCP lint gives the CLI\'s rows under the same config', async () => {
  const doc = { blocks: [para('The upcoming release is currently in beta.'), para('As of 2026-12-04 it is new.')] };
  const config = { lint: { timeRelative: true, timeRelativeRemove: ['upcoming'] } };
  const rows = (await cli(doc, config)).map(row);
  assert.deepEqual(rows.map((r) => r.path), ['/blocks/0']);
  assert.deepEqual((await mcp(doc, config)).map(row), rows);
});
