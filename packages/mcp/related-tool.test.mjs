// SPDX-License-Identifier: Apache-2.0
// The related tool names the docs most like each doc sent, the same JSON portable-doc related --json
// prints for a folder holding them under their names. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { callTool } from './tools.js';

const t = (value) => ({ type: 'text', value });
const doc = (title, tags, text, more = []) => ({ title, meta: { tags }, blocks: [{ type: 'heading', level: 1, content: [t(title)] }, { type: 'paragraph', content: [t(text), ...more] }] });
// Sent out of name order: the tool answers in the order a folder walk reads them.
const DOCS = [
  { name: 'tides.json', doc: doc('Tides', ['sea'], 'High tide and low tide tables for the moorings, tide times set by the moon.') },
  { name: 'moon.json', doc: doc('Moon', ['sea'], 'The moon pulls the tide; tide tables follow the moon, high tide twice a day at the moorings.') },
  { name: 'fuel.json', doc: doc('Fuel', [], 'The fuel dock sells diesel to boats.') },
  { name: 'cafe.json', doc: doc('Cafe', [], 'Coffee and buns by the office.', [{ type: 'link', href: './fuel.json', children: [t('fuel')] }]) },
  { name: 'office.json', doc: doc('Office', [], 'The office opens at nine.') },
];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'related-tool-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('related gives the JSON portable-doc related --json prints for the same docs', async () => {
  fs.mkdirSync(path.join(tmp, '.git'));
  const dir = path.join(tmp, 'docs');
  fs.mkdirSync(dir);
  for (const { name, doc: d } of DOCS) fs.writeFileSync(path.join(dir, name), JSON.stringify(d));
  let out = '';
  const io = { stdout: (x) => void (out += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false };
  assert.equal(await main(['related', dir, '--json', '--top', '4'], io), 0);
  const cli = JSON.parse(out).map((r) => ({ doc: path.basename(r.doc), related: r.related.map((m) => ({ ...m, doc: path.basename(m.doc) })) }));
  const reply = await callTool({}, 'related', { docs: DOCS, top: 4 });
  assert.equal(reply.isError, undefined);
  assert.deepEqual(reply.structuredContent, { related: cli });
  const { related } = reply.structuredContent;
  assert.equal(related.find((r) => r.doc === 'tides.json').related[0].doc, 'moon.json');
  assert.ok(related.find((r) => r.doc === 'fuel.json').related.some((m) => m.doc === 'cafe.json'), 'a link counts both ways');
});

test('related refuses a name used twice and a top out of range', async () => {
  const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);
  await assert.rejects(callTool({}, 'related', { docs: [DOCS[0], DOCS[0]] }), invalid(/already the name/));
  await assert.rejects(callTool({}, 'related', { docs: DOCS, top: 11 }), invalid(/top must be/));
});
