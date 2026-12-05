// SPDX-License-Identifier: Apache-2.0
// import conversations.json -o folder: a ChatGPT or Claude conversation export, one doc per conversation, each
// turn a section of its bold role and its Markdown, the latest branch of a branching chat, cut under 1 s.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { MAX_CHAIN, isChatExport, readChat } from './chat-export-import.js';
import { INPUT_FORMATS, formatOf } from './import-formats.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-chat-export-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const said = (node) => (node.value ?? '') + (node.content ?? node.children ?? []).map(said).join('');
// Each turn's role label and the types of the blocks after it.
const turns = (doc) => doc.blocks.map((s) => [said(s.blocks[0]), ...s.blocks.slice(1).map((b) => b.type)]);
const message = (role, text, time, extra = {}) => ({ author: { role }, create_time: time, content: { content_type: 'text', parts: [text] }, ...extra });
const node = (id, parent, msg) => ({ id, parent, message: msg, children: [] });

const EXPORT = [
  {
    id: 'c-1',
    title: 'Pick a cache',
    create_time: 1700000000,
    mapping: {
      root: node('root', null, null),
      sys: node('sys', 'root', message('system', '', 1)),
      q1: node('q1', 'sys', message('user', 'Which cache?', 2)),
      a1: node('a1', 'q1', message('assistant', 'Try this:\n\n```js\nconst cache = new Map();\n```', 3)),
      old: node('old', 'a1', message('user', 'An older question', 4)),
      q2: node('q2', 'a1', message('user', 'And eviction?', 5)),
      a2: node('a2', 'q2', message('assistant', 'Use **LRU**.', 6)),
    },
    current_node: 'a2',
  },
  {
    id: 'c-2',
    title: 'Logo ideas',
    create_time: 1700100000,
    mapping: {
      p: node('p', null, { author: { role: 'user' }, create_time: 1, content: { content_type: 'multimodal_text', parts: [{ asset_pointer: 'file-service://file-sketch' }, 'Like this?'] }, metadata: { attachments: [{ name: 'brief.pdf' }] } }),
      r: node('r', 'p', { author: { role: 'tool' }, create_time: 2, content: { content_type: 'code', language: 'python', text: 'print("hi")' } }),
    },
  },
];

test('two conversations import as two docs: titles, dates, role labels in order, code as code, the latest branch', () => {
  const { docs, notices } = readChat(JSON.stringify(EXPORT));
  assert.deepEqual(notices, []);
  assert.deepEqual(docs.map((d) => [d.name, d.doc.title, d.doc.meta.date]), [['pick-a-cache', 'Pick a cache', '2023-11-14T22:13:20Z'], ['logo-ideas', 'Logo ideas', '2023-11-16T02:00:00Z']]);
  // The system turn has no text, and the older branch is left out.
  assert.deepEqual(turns(docs[0].doc), [['You', 'paragraph'], ['Assistant', 'paragraph', 'code'], ['You', 'paragraph'], ['Assistant', 'paragraph']]);
  assert.equal(docs[0].doc.blocks[1].blocks[2].type, 'code');
  assert.doesNotMatch(JSON.stringify(docs[0].doc), /older question/);
  assert.deepEqual(turns(docs[1].doc), [['You', 'paragraph', 'paragraph'], ['Tool', 'code']]);
  assert.equal(said(docs[1].doc.blocks[0].blocks[2]), 'Attached: brief.pdf, file-sketch');
  for (const { doc } of docs) assert.ok(validate(doc).ok, JSON.stringify(validate(doc)));
});

test('a Claude export reads too: chat_messages by sender, attachments by name, never their text', () => {
  const claude = [{ uuid: 'k-1', name: 'Plan the launch', created_at: '2024-03-01T10:00:00Z', chat_messages: [
    { uuid: 'm1', sender: 'human', text: 'Draft a plan', attachments: [{ file_name: 'notes.txt', extracted_content: 'SECRET WORDS' }] },
    { uuid: 'm2', sender: 'assistant', content: [{ type: 'text', text: '1. Pick a date\n2. Tell people' }] },
  ] }];
  const { docs } = readChat(JSON.stringify(claude));
  assert.deepEqual(docs.map((d) => [d.name, d.doc.meta.date]), [['plan-the-launch', '2024-03-01T10:00:00Z']]);
  assert.deepEqual(turns(docs[0].doc), [['You', 'paragraph', 'paragraph'], ['Assistant', 'list']]);
  assert.doesNotMatch(JSON.stringify(docs[0].doc), /SECRET/);
});

test('import -o writes one doc per conversation; --conversation picks one by id or title', () => {
  const file = path.join(tmp, 'conversations.json');
  fs.writeFileSync(file, JSON.stringify(EXPORT));
  const out = path.join(tmp, 'all');
  const done = run(['import', file, '-o', out]);
  assert.equal(done.status, 0, done.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['logo-ideas.json', 'pick-a-cache.json']);
  assert.equal(json(path.join(out, 'pick-a-cache.json')).title, 'Pick a cache');
  for (const pick of ['c-2', 'Logo ideas']) {
    const one = path.join(tmp, `one-${pick.length}`);
    const got = run(['import', file, '-o', one, '--conversation', pick]);
    assert.equal(got.status, 0, got.stderr);
    assert.deepEqual(fs.readdirSync(one), ['logo-ideas.json']);
  }
  const none = run(['import', file, '-o', path.join(tmp, 'none'), '--conversation', 'nope']);
  assert.equal(none.status, 2);
  assert.match(none.stderr, /no conversation has the id or title "nope"/);
  const usage = run(['import', file]);
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /needs -o naming a folder/);
});

test('a cycle in the parent chain, or one over 100,000 deep, stops with a notice under 1 s', () => {
  const ring = { title: 'Ring', mapping: { a: node('a', 'b', message('user', 'one', 1)), b: node('b', 'a', message('assistant', 'two', 2)) }, current_node: 'a' };
  const mapping = {};
  for (let i = 0; i <= MAX_CHAIN + 50; i++) mapping[`n${i}`] = node(`n${i}`, i ? `n${i - 1}` : null, i % 1000 ? null : message('user', `step ${i}`, i));
  const deep = { title: 'Deep', mapping, current_node: `n${MAX_CHAIN + 50}` };
  const text = JSON.stringify([ring, deep]);
  const { docs } = underBudget(1000, () => readChat(text));
  assert.deepEqual(docs[0].notices.map((n) => n.code), ['chat_parent_cycle']);
  assert.deepEqual(turns(docs[0].doc).map((t) => t[0]), ['Assistant', 'You']);
  assert.ok(docs[1].notices.some((n) => n.code === 'chat_chain_too_deep'), JSON.stringify(docs[1].notices));
});

test('no other JSON is claimed: a doc, a Roam export, a Slack day, plain text', () => {
  const row = INPUT_FORMATS.find((r) => r.id === 'chat-export');
  for (const other of [{ title: 'Doc', blocks: [] }, [{ title: 'Roam page', children: [] }], [{ type: 'message', ts: '1.0', text: 'mapping' }], 'mapping chat_messages']) {
    const text = typeof other === 'string' ? other : JSON.stringify(other);
    assert.equal(row.root(text), false, text);
    assert.notEqual(formatOf('x.json', text)?.id, 'chat-export', text);
    const file = path.join(tmp, `other-${text.length}.json`);
    fs.writeFileSync(file, text);
    assert.equal(isChatExport(file), false, text);
  }
  assert.equal(formatOf('conversations.json', JSON.stringify(EXPORT))?.id, 'chat-export');
  assert.ok(readChat('[{"title":"Roam","children":[]}]').error);
});
