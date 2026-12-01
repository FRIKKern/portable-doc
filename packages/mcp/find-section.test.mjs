import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const para = (value, id) => ({ ...(id ? { id } : {}), type: 'paragraph', content: text(value) });

const doc = {
  blocks: [
    para('Bring a tide table before you read on.', 'lead'),
    para('Nothing else.'),
    { id: 'install', type: 'heading', level: 2, content: text('Install') },
    para('Check the tide table first.', 'step'),
    { id: 'tip', type: 'callout', tone: 'info', content: text('Tip'), slots: { body: [para('Ports print a tide table too.', 'ports')] } },
    { type: 'h2', content: text('Use  it') },
    para('Sail out on the tide table.', 'sail'),
  ],
};

const install = { id: 'install', path: '/blocks/2', text: 'Install' };
const found = async (words) => (await callTool({}, 'find', { doc, text: words })).structuredContent.matches;
const sectionOf = async (words) => Object.fromEntries((await found(words)).map((m) => [m.path, m.section]));

test('a hit under a top-level heading names that heading: id, path and text', async () => {
  const at = await sectionOf('tide table');
  assert.deepEqual(at['/blocks/3'], install);
  // Nested in a callout under it: the same heading, read from the top-level block it sits in.
  assert.deepEqual(at['/blocks/4'], install);
  assert.deepEqual(at['/blocks/4/slots/body/0'], install);
  // A heading without an id gives id null; its path still names it, its text on one line.
  assert.deepEqual(at['/blocks/6'], { id: null, path: '/blocks/5', text: 'Use it' });
});

test('a hit before any heading gives section null; a heading hit names itself', async () => {
  const at = await sectionOf('tide table');
  assert.equal(at['/blocks/0'], null);
  assert.deepEqual((await found('install')).map((m) => [m.path, m.section]), [['/blocks/2', install]]);
});

test("the section tool, given a match's section id or path, returns the hit's block", async () => {
  for (const m of (await found('tide table')).filter((x) => x.section)) {
    for (const key of [m.section.id, m.section.path].filter(Boolean)) {
      const reply = await callTool({}, 'section', { doc, id: key });
      assert.equal(reply.isError, undefined, key);
      const top = Number(/^\/blocks\/(\d+)/.exec(m.path)[1]);
      assert.deepEqual(reply.structuredContent.blocks[top - reply.structuredContent.from], doc.blocks[top], `${m.path} via ${key}`);
    }
  }
});
