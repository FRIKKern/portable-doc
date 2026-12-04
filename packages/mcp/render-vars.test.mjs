// SPDX-License-Identifier: Apache-2.0
// MCP render (and convert, which passes render's options through) takes vars: each {{name}} in the
// doc's text and link addresses filled with its value, never in code, as portable-doc render fills
// portable-doc.json's vars; a wrong entry is InvalidParams naming it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { callTool } from './tools.js';

const text = (value) => [{ type: 'text', value }];
const doc = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 1, content: text('Install {{product}}') },
    { type: 'paragraph', content: [{ type: 'text', value: 'Run {{product}} today, or write \\{{product}}. ' }, { type: 'text', value: '{{product}}', marks: ['code'] }, { type: 'text', value: ' {{other}}' }] },
    { type: 'code', language: 'sh', code: 'echo {{product}}' },
  ],
};
const call = async (args) => (await callTool({}, 'render', args)).structuredContent;
const invalid = (pattern) => (e) => e.code === ErrorCode.InvalidParams && pattern.test(e.message);

test('render with vars writes the value where the doc says {{product}}, and leaves code alone', async () => {
  const { markdown } = await call({ doc, format: 'markdown', vars: { product: 'Acme' } });
  assert.match(markdown, /^# Install Acme$/m);
  assert.match(markdown, /Run Acme today, or write \\?\{\{product\}\}\./);
  assert.match(markdown, /`\{\{product\}\}`/, 'a code mark keeps {{product}}');
  assert.match(markdown, /echo \{\{product\}\}/, 'a code block keeps {{product}}');
  assert.match(markdown, /\{\{other\}\}/, 'an unknown name is kept as written');
  const { text: plain } = await call({ doc, format: 'text', vars: { product: 'Acme' } });
  assert.match(plain, /Install Acme/);
});

test('render without vars, or with empty vars, keeps {{product}} as written', async () => {
  const plain = await call({ doc, format: 'markdown' });
  assert.match(plain.markdown, /^# Install \{\{product\}\}$/m);
  assert.deepEqual(await call({ doc, format: 'markdown', vars: {} }), plain);
});

test('render fills a link address and the section it cuts', async () => {
  const linked = { blocks: [{ type: 'heading', level: 2, id: 'start', content: text('Start') }, { type: 'paragraph', content: [{ type: 'link', href: 'https://{{host}}/docs', children: text('{{product}} docs') }] }] };
  const { markdown } = await call({ doc: linked, format: 'markdown', section: 'start', vars: { host: 'example.com', product: 'Acme' } });
  assert.match(markdown, /\[Acme docs\]\(https:\/\/example\.com\/docs\)/);
});

test('convert passes vars through to render', async () => {
  const { markdown } = (await callTool({}, 'convert', { text: '# Hello {{product}}\n', from: 'markdown', to: 'markdown', vars: { product: 'Acme' } })).structuredContent;
  assert.match(markdown, /# Hello Acme/);
});

test('a bad vars value is InvalidParams naming the entry', async () => {
  await assert.rejects(call({ doc, vars: { product: 3 } }), invalid(/vars "product" must be a string/));
  await assert.rejects(call({ doc, vars: { product: null } }), invalid(/vars "product" must be a string, not null/));
  await assert.rejects(call({ doc, vars: { 'two words': 'x' } }), invalid(/vars "two words": a name holds only letters, digits and dashes/));
  await assert.rejects(call({ doc, vars: ['Acme'] }), invalid(/vars must be an object/));
  const many = Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`v${i}`, 'x']));
  await assert.rejects(call({ doc, vars: many }), invalid(/vars holds 501 entries; at most 500/));
  await assert.rejects(call({ doc, vars: { big: 'x'.repeat(70 * 1024) } }), invalid(/at most 65536 \(64 KiB\)/));
});
