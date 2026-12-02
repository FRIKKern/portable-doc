// The move_section tool cuts one section from a doc, places it in another and rewrites the #links to it. Synthetic docs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS, callTool } from './tools.js';

const h = (id, level, value) => ({ id, type: 'heading', level, content: [{ type: 'text', value }] });
const p = (id, value, href) => ({ id, type: 'paragraph', content: [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }] });
const hrefOf = (block) => block.content[0].marks[0].href;

// guide.json links to its own #install and #step; install.json already uses the id step; index.json links to guide.json#install.
const docs = [
  { name: 'guide.json', doc: { title: 'Guide', blocks: [h('guide', 1, 'Guide'), p('intro', 'Install first', '#install'), h('install', 2, 'Install'), p('step', 'Run the installer', '#usage'), h('usage', 2, 'Usage'), p('tail', 'See the step', '#step')] } },
  { name: 'install.json', doc: { title: 'Install', blocks: [h('top', 1, 'Install guide'), p('step', 'Download it')] } },
  { name: 'index.json', doc: { blocks: [p('see', 'Install', './guide.json#install'), p('use', 'Usage', './guide.json#usage')] } },
];
const call = async (args) => (await callTool({}, 'move_section', args)).structuredContent;
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('move_section is listed after rename_doc, local and read-only, and takes docs, from, section and to', () => {
  const tool = TOOLS.find((t) => t.name === 'move_section');
  assert.equal(TOOLS[TOOLS.findIndex((t) => t.name === 'rename_doc') + 1]?.name, 'move_section');
  assert.deepEqual(tool.annotations, { readOnlyHint: true, idempotentHint: true, openWorldHint: false });
  assert.deepEqual(tool.inputSchema.required, ['docs', 'from', 'section', 'to']);
});

test('moving #install to install.json moves the heading and its blocks, renames the clashing id and rewrites every link to them', async () => {
  const sent = structuredClone(docs);
  const reply = await call({ docs: sent, from: 'guide.json', section: '#install', to: 'install.json' });
  assert.deepEqual(sent, docs, 'the docs sent are left as they were');
  const [guide, install, index] = reply.docs;
  assert.deepEqual(reply.docs.map((d) => d.name), ['guide.json', 'install.json', 'index.json']);
  assert.deepEqual(guide.doc.blocks.map((b) => b.id), ['guide', 'intro', 'usage', 'tail']);
  assert.deepEqual(install.doc.blocks.map((b) => b.id), ['top', 'step', 'install', 'step-2']);
  assert.equal(install.doc.blocks[2].content[0].value, 'Install');
  assert.deepEqual(reply.renamed, [{ from: 'step', to: 'step-2', path: '/blocks/3/id' }]);
  assert.deepEqual(reply.relinked, [
    { name: 'guide.json', path: '/blocks/1', from: '#install', to: './install.json#install' },
    { name: 'guide.json', path: '/blocks/3', from: '#step', to: './install.json#step-2' },
    { name: 'install.json', path: '/blocks/3', from: '#usage', to: './guide.json#usage' },
    { name: 'index.json', path: '/blocks/0', from: './guide.json#install', to: './install.json#install' },
  ]);
  assert.equal(hrefOf(index.doc.blocks[1]), './guide.json#usage', 'a link to a heading that stayed is left');
  assert.equal(guide.doc.title, 'Guide');
});

test('a new name adds a doc, placed after the others, and links are made relative to each linking doc', async () => {
  const reply = await call({ docs, from: 'guide.json', section: 'install', to: 'parts/install.json', at: 'end' });
  assert.deepEqual(reply.docs.map((d) => d.name), ['guide.json', 'install.json', 'index.json', 'parts/install.json']);
  const part = reply.docs[3].doc;
  assert.deepEqual(part.blocks.map((b) => b.id), ['install', 'step']);
  assert.equal(hrefOf(part.blocks[1]), '../guide.json#usage');
  assert.equal(hrefOf(reply.docs[0].doc.blocks[1]), './parts/install.json#install');
  assert.equal(hrefOf(reply.docs[2].doc.blocks[0]), './parts/install.json#install');
  assert.deepEqual(reply.renamed, []);
});

test('after places the section after the section it names in to', async () => {
  const target = { name: 'install.json', doc: { blocks: [h('a', 2, 'A'), p('a1', 'One'), h('b', 2, 'B')] } };
  const reply = await call({ docs: [docs[0], target], from: 'guide.json', section: '/blocks/2', to: 'install.json', after: 'a' });
  assert.deepEqual(reply.docs[1].doc.blocks.map((b) => b.id), ['a', 'a1', 'install', 'step', 'b']);
});

test('an unknown section or after, or a from not sent, is InvalidParams naming the closest', async () => {
  await assert.rejects(call({ docs, from: 'guide.json', section: '#instal', to: 'install.json' }), invalid(/section "#instal" names nothing in "guide\.json"; did you mean "#install"\?/));
  await assert.rejects(call({ docs, from: 'guide.json', section: 'intro', to: 'install.json' }), invalid(/not a heading/));
  await assert.rejects(call({ docs, from: 'guide.json', section: 'install', to: 'install.json', after: 'tpo' }), invalid(/after "tpo" names nothing in "install\.json"; did you mean "#top"\?/));
  await assert.rejects(call({ docs, from: 'gide.json', section: 'install', to: 'install.json' }), invalid(/from "gide\.json" names no doc sent/));
  await assert.rejects(call({ docs, from: 'guide.json', section: 'install', to: 'guide.json' }), invalid(/to "guide\.json" is the doc the section is in/));
  await assert.rejects(call({ docs, from: 'guide.json', section: 'install', to: 'install.json', after: 'top', at: 'end' }), invalid(/after and at cannot be used together/));
});
