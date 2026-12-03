// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { main } from '../cli/index.js';
import { TOOLS, callTool } from './tools.js';

const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

async function cli(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

// Four synthetic docs: two after the day (one updated, in a subfolder), a draft and an older one.
const docs = [
  { name: 'tides.json', doc: { title: 'Tides & times', meta: { date: '2026-11-03', tags: ['harbour'] }, blocks: [{ type: 'paragraph', text: 'Tides turn twice a day at the north pier.' }] } },
  { name: 'news/fees.json', doc: { meta: { published: '2026-10-01', updated: '2026-11-05', tags: ['fees', 'harbour'] }, blocks: [{ type: 'heading', level: 1, text: 'Harbour fees' }, { type: 'paragraph', text: 'Berths cost more from December.' }] } },
  { name: 'draft.json', doc: { title: 'Not yet', meta: { date: '2026-11-04', draft: true }, blocks: [{ type: 'paragraph', text: 'Draft.' }] } },
  { name: 'old.json', doc: { title: 'Old news', meta: { date: '2026-10-15' }, blocks: [{ type: 'paragraph', text: 'Long ago.' }] } },
];
const SINCE = '2026-11-01';
const BASE = 'https://example.com/harbour';

// The same docs written as files, for portable-doc digest.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-digest-tool-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const folder = path.join(tmp, 'docs');
for (const { name, doc } of docs) {
  fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
  fs.writeFileSync(path.join(folder, name), JSON.stringify(doc));
}

/** What portable-doc digest writes for the folder: the subject of its .eml, its HTML and text bodies. */
async function written(extra = []) {
  const html = path.join(tmp, `out${extra.length}.html`);
  const text = path.join(tmp, `out${extra.length}.txt`);
  const files = await cli(['digest', folder, '--since', SINCE, '--base-url', BASE, '--html', html, '--text', text, ...extra]);
  assert.equal(files.status, 0, files.stderr);
  const eml = await cli(['digest', folder, '--since', SINCE, '--base-url', BASE, ...extra]);
  assert.equal(eml.status, 0, eml.stderr);
  return { subject: /^Subject: (.*)$/m.exec(eml.stdout)?.[1].trim(), html: fs.readFileSync(html, 'utf8'), text: fs.readFileSync(text, 'utf8') };
}

// Every call here runs with fetch stubbed: nothing is sent and base_url is only written into links.
const realFetch = globalThis.fetch;
let fetches = 0;
globalThis.fetch = async () => {
  fetches += 1;
  throw new Error('digest must not fetch');
};
after(() => {
  globalThis.fetch = realFetch;
});

test('digest is listed, local, and needs docs, since and base_url', () => {
  const tool = TOOLS.find((t) => t.name === 'digest');
  assert.ok(tool);
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs', 'since', 'base_url']);
  assert.match(tool.description, /Nothing is sent and nothing is fetched/);
});

test('the subject, HTML and text are what portable-doc digest writes for the same files, with the two docs since the day', async () => {
  const reply = await callTool({}, 'digest', { docs, since: SINCE, base_url: BASE });
  assert.equal(reply.isError, undefined, reply.content[0].text);
  const got = reply.structuredContent;
  const want = await written();
  assert.equal(got.subject, 'Docs since 2026-11-01');
  assert.equal(got.subject, want.subject);
  assert.equal(got.html, want.html);
  assert.equal(got.text, want.text);
  assert.deepEqual(got.entries, [
    { name: 'news/fees.json', title: 'Harbour fees', date: '2026-11-05' },
    { name: 'tides.json', title: 'Tides & times', date: '2026-11-03' },
  ]);
  assert.match(got.html, /href="https:\/\/example\.com\/harbour\/news\/fees\.html"/);
  assert.doesNotMatch(got.text, /Not yet|Old news/);
});

test('by_tag groups the docs under each tag, as digest --by tag does, and title sets the subject', async () => {
  const reply = await callTool({}, 'digest', { docs, since: SINCE, base_url: BASE, by_tag: true, title: 'Harbour week' });
  const got = reply.structuredContent;
  const want = await written(['--by', 'tag', '--title', 'Harbour week']);
  assert.equal(got.subject, 'Harbour week');
  assert.equal(got.subject, want.subject);
  assert.equal(got.html, want.html);
  assert.equal(got.text, want.text);
  assert.notEqual(got.text, (await callTool({}, 'digest', { docs, since: SINCE, base_url: BASE, title: 'Harbour week' })).structuredContent.text);
});

test('nothing is fetched', () => {
  assert.equal(fetches, 0);
});

test('a base_url that is not http or https, a since that is no day and a bad name are InvalidParams', async () => {
  await assert.rejects(callTool({}, 'digest', { docs, since: SINCE, base_url: 'ftp://x' }), invalid(/base_url must be an http or https address, not "ftp:\/\/x"/));
  await assert.rejects(callTool({}, 'digest', { docs, since: 'last week', base_url: BASE }), invalid(/since must be an ISO date/));
  await assert.rejects(callTool({}, 'digest', { docs, since: '2026-02-30', base_url: BASE }), invalid(/since must be an ISO date/));
  await assert.rejects(callTool({}, 'digest', { docs: [{ name: '../a.json', doc: docs[0].doc }], since: SINCE, base_url: BASE }), invalid(/docs\[0\]\.name/));
  await assert.rejects(callTool({}, 'digest', { docs: [docs[0], docs[0]], since: SINCE, base_url: BASE }), invalid(/duplicate/));
  assert.equal(fetches, 0);
});
