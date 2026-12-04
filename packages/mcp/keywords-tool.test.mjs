// SPDX-License-Identifier: Apache-2.0
// The keywords tool lists each doc's most distinctive terms, the same JSON portable-doc keywords --json
// prints for a folder holding the docs under their names. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const t = (value) => ({ type: 'text', value });
const doc = (title, ...texts) => ({ title, blocks: [{ type: 'heading', level: 1, content: [t(title)] }, ...texts.map((x) => ({ type: 'paragraph', content: [t(x)] }))] });
// Sent out of name order: the tool answers in the order a folder walk reads them.
const DOCS = [
  { name: 'limits.json', doc: doc('Rate limits', 'Each service guide sets a rate limit per key.', 'A rate limit resets each minute.') },
  { name: 'tides.json', doc: doc('Tides', 'This service guide lists high tide and low tide.') },
  { name: 'fuel.json', doc: doc('Fuel', 'This service guide names the fuel dock.') },
  { name: 'cafe.json', doc: doc('Cafe', 'This service guide names the cafe by the office.') },
  { name: 'office.json', doc: doc('Office', 'This service guide says when the office opens.') },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'keywords-tool-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('keywords gives the JSON portable-doc keywords --json prints for the same docs', async () => {
  fs.mkdirSync(path.join(tmp, '.git'));
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  for (const { name, doc: d } of DOCS) fs.writeFileSync(path.join(dir, name), JSON.stringify(d));
  let out = '';
  const io = { stdout: (x) => void (out += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['keywords', dir, '--json', '--top', '5'], io), 0);
  const cli = JSON.parse(out).map((r) => ({ ...r, doc: path.basename(r.doc) }));
  const reply = await callTool({}, 'keywords', { docs: DOCS, top: 5 });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, { keywords: cli });
  const { keywords } = reply.structuredContent;
  assert.deepEqual(keywords.map((r) => r.doc), ['cafe.json', 'fuel.json', 'limits.json', 'office.json', 'tides.json']);
  assert.equal(keywords.find((r) => r.doc === 'limits.json').keywords[0].term, 'rate limit');
});

test('keywords refuses a name used twice and a top out of range', async () => {
  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(callTool({}, 'keywords', { docs: [DOCS[0], DOCS[0]] }), invalid(/already the name/));
  await assert.rejects(callTool({}, 'keywords', { docs: DOCS, top: 31 }), invalid(/top must be/));
});
