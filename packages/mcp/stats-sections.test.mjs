import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { sectionStats } from '../cli/section-stats.js';
import { callTool } from './tools.js';

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const doc = {
  blocks: [
    para('A short guide to the harbour.'),
    { type: 'heading', level: 2, id: 'fuel', text: 'Fuel' },
    para('The fuel dock opens at six and closes at nine, every day but Sunday.'),
    para('Pay at the kiosk.'),
    { type: 'heading', level: 2, text: 'Moorings' },
    para('Moorings are first come, first served.'),
  ],
};

test('stats with sections: true lists each top-level section with words, minutes, blocks, id and path', async () => {
  const reply = await callTool({}, 'stats', { doc, sections: true });
  assert.equal(reply.isError, undefined);
  const { sections } = reply.structuredContent;
  const cli = sectionStats(doc.blocks);
  assert.equal(sections.length, 3);
  assert.deepEqual(
    sections.map((s) => [s.heading, s.id, s.path]),
    [
      [null, null, '/blocks/0'],
      ['Fuel', 'fuel', '/blocks/1'],
      ['Moorings', null, '/blocks/4'],
    ],
  );
  sections.forEach((s, i) => assert.deepEqual([s.words, s.minutes, s.blocks], [cli[i].words, cli[i].minutes, cli[i].blocks]));
  assert.deepEqual(sections.map((s) => s.blocks), [1, 3, 2]);
  // The counts are today's reply, the same as without sections.
  const { sections: _, ...counts } = reply.structuredContent;
  assert.deepEqual(counts, (await callTool({}, 'stats', { doc })).structuredContent);
  // A blocks array is a doc too.
  assert.deepEqual((await callTool({}, 'stats', { doc: doc.blocks, sections: true })).structuredContent.sections, sections);
});

test("a section's path, passed to the section tool as it is, returns that heading", async () => {
  const { sections } = (await callTool({}, 'stats', { doc, sections: true })).structuredContent;
  for (const s of sections.filter((row) => row.heading !== null)) {
    const got = (await callTool({}, 'section', { doc, id: s.path })).structuredContent;
    assert.equal(got.blocks[0].text, s.heading);
    assert.equal(got.blocks.length, s.blocks);
  }
});

test('without sections, or with sections: false, the reply has no sections key', async () => {
  assert.equal(Object.hasOwn((await callTool({}, 'stats', { doc })).structuredContent, 'sections'), false);
  assert.equal(Object.hasOwn((await callTool({}, 'stats', { doc, sections: false })).structuredContent, 'sections'), false);
});

test('a sections that is not true or false is InvalidParams', async () => {
  for (const sections of [1, 'true', null]) {
    await assert.rejects(callTool({}, 'stats', { doc, sections }), (e) => e.code === ErrorCode.InvalidParams && /sections must be true or false/.test(e.message));
  }
});
