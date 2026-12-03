// SPDX-License-Identifier: Apache-2.0
// get's and section's format: the block, or the section as section cuts it, written as a doc of its
// own as render with that format writes it, beside today's reply; a file format is InvalidParams naming render.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';

// Synthetic: two sections; Install holds a paragraph and a code block.
const para = (id, value) => ({ id, type: 'paragraph', content: [{ type: 'text', value }] });
const INSTALL = { type: 'heading', level: 2, text: 'Install' };
const DOC = {
  title: 'Harbour guide',
  blocks: [{ id: 'intro', type: 'heading', level: 2, text: 'Intro' }, para('p1', 'Tides turn twice a day.'), INSTALL, para('p2', 'Fetch the charts.'), { id: 'run', type: 'code', value: 'make tide' }, { id: 'faq', type: 'heading', level: 2, text: 'Questions' }, para('p3', 'Ask the harbour master.')],
};

const call = async (tool, args) => {
  const reply = await callTool({}, tool, args);
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent;
};
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('get with format latex gives the block and its path, and text as render writes that block as a doc of its own', async () => {
  const got = await call('get', { doc: DOC, key: '#install', format: 'latex' });
  const { latex } = await call('render', { doc: { ...DOC, blocks: [INSTALL] }, format: 'latex' });
  assert.deepEqual(got, { block: INSTALL, path: '/blocks/2', text: latex });
  assert.match(got.text, /Install/);
});

test('get with keys and a format gives each block its text, in key order', async () => {
  const got = await call('get', { doc: DOC.blocks, keys: ['p2', 'run'], format: 'markdown' });
  assert.deepEqual(got.blocks.map((b) => b.path), ['/blocks/3', '/blocks/4']);
  assert.deepEqual(got.blocks.map((b) => b.text), [(await call('render', { doc: [DOC.blocks[3]], format: 'markdown' })).markdown, (await call('render', { doc: [DOC.blocks[4]], format: 'markdown' })).markdown]);
});

test('section with format asciidoc gives the section and its AsciiDoc, as render with section writes it', async () => {
  const got = await call('section', { doc: DOC, id: 'install', format: 'asciidoc' });
  const plain = await call('section', { doc: DOC, id: 'install' });
  const { asciidoc } = await call('render', { doc: DOC, section: 'install', format: 'asciidoc' });
  assert.deepEqual(got, { ...plain, text: asciidoc });
  assert.match(got.text, /Fetch the charts\./);
  assert.match(got.text, /make tide/);
  assert.doesNotMatch(got.text, /harbour master/);
});

test('a format whose writer gives a list, such as slack, is that list as JSON text', async () => {
  const got = await call('section', { doc: DOC, id: 'install', format: 'slack' });
  const { messages } = await call('render', { doc: DOC, section: 'install', format: 'slack' });
  assert.deepEqual(JSON.parse(got.text), messages);
});

test('a file format such as docx is InvalidParams naming render, and an unknown one names format', async () => {
  await assert.rejects(callTool({}, 'get', { doc: DOC, key: 'p1', format: 'docx' }), invalid(/docx.*render/));
  await assert.rejects(callTool({}, 'section', { doc: DOC, id: 'install', format: 'docx' }), invalid(/docx.*render/));
  await assert.rejects(callTool({}, 'section', { doc: DOC, id: 'install', format: 'pdf' }), invalid(/^format must be one of .*latex/));
});

test('no format gives the reply get and section gave before', async () => {
  assert.deepEqual(await call('get', { doc: DOC, key: '#install' }), { block: INSTALL, path: '/blocks/2' });
  const plain = await call('section', { doc: DOC, id: 'install' });
  assert.deepEqual(plain.blocks, DOC.blocks.slice(2, 5));
  assert.equal(Object.hasOwn(plain, 'text'), false);
});
