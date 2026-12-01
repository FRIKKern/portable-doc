import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { callTool } from './tools.js';

const heading = (id, words) => ({ id, type: 'heading', level: 2, text: words });
const markLink = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'text', value: 'the steps', marks: [{ type: 'link', href }] }] });
const nodeLink = (href) => ({ type: 'paragraph', content: [{ type: 'link', href, children: [{ type: 'text', value: 'Jump' }] }] });
const action = (href) => ({ type: 'card', title: 'Next', slots: { action: [{ type: 'action', href, label: 'Go' }] } });
const hrefs = (blocks) => blocks.map((b) => b.content?.[1]?.marks?.[0].href ?? b.content?.[0]?.href ?? b.slots?.action[0].href ?? null);

test("concat points the second doc's #install link at install-2 and leaves the first doc's alone", async () => {
  const a = { title: 'Harbour app', blocks: [heading('install', 'Install'), markLink('#install')] };
  const b = { blocks: [heading('install', 'Install the plugin'), markLink('#install'), markLink('#other')] };
  const reply = await callTool({}, 'concat', { docs: [a, b] });
  assert.equal(reply.isError, undefined);
  const { doc, renamed, relinked } = reply.structuredContent;
  assert.deepEqual(renamed, [{ from: 'install', to: 'install-2', path: '/blocks/2/id' }]);
  assert.deepEqual(hrefs(doc.blocks), [null, '#install', null, '#install-2', '#other']);
  assert.deepEqual(relinked, [{ from: 'install', to: 'install-2', path: '/blocks/3' }]);
  assert.deepEqual(validate(doc), { ok: true });
  // The docs sent are left as they were.
  assert.equal(b.blocks[1].content[1].marks[0].href, '#install');
});

test('link nodes and action hrefs move too, in the doc that owned the renamed block only', async () => {
  const a = [heading('install', 'Install'), nodeLink('#install')];
  const b = [heading('install', 'Setup'), nodeLink('#install'), action('#install')];
  const c = [nodeLink('#install')];
  const { doc, relinked } = (await callTool({}, 'concat', { docs: [a, b, c] })).structuredContent;
  assert.deepEqual(hrefs(doc.blocks), [null, '#install', null, '#install-2', '#install-2', '#install']);
  assert.deepEqual(relinked, [
    { from: 'install', to: 'install-2', path: '/blocks/3' },
    { from: 'install', to: 'install-2', path: '/blocks/4' },
  ]);
});

test('docs with no shared ids give relinked: []', async () => {
  const { relinked } = (await callTool({}, 'concat', { docs: [[heading('a', 'A'), markLink('#a')], [heading('b', 'B'), markLink('#b')]] })).structuredContent;
  assert.deepEqual(relinked, []);
});
