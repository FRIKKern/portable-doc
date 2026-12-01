import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from './tools.js';

// A standalone page is read offline: its headings carry anchors so the doc's #links jump within it.
const DOC = {
  title: 'Anchors',
  blocks: [
    { type: 'heading', level: 2, text: 'Get started' },
    { type: 'paragraph', text: 'Read on.' },
    { id: 'intro', type: 'heading', level: 2, text: 'Introduction' },
  ],
};

const render = async (args) => {
  const reply = await callTool({}, 'render', { doc: DOC, format: 'html', ...args });
  assert.equal(reply.isError, undefined, reply.content[0].text.slice(0, 300));
  return reply.structuredContent.html;
};

test('a standalone page gives each heading its anchor: a slug, else its own id', async () => {
  const html = await render({ standalone: true });
  assert.match(html, /<h2 id="get-started">Get started<\/h2>/);
  assert.match(html, /<h2 id="intro">Introduction<\/h2>/);
});

test('the same doc rendered without standalone has no id on its headings', async () => {
  for (const html of [await render({}), await render({ standalone: false })]) {
    assert.match(html, /<h2>Get started<\/h2>/);
    assert.match(html, /<h2>Introduction<\/h2>/);
    assert.doesNotMatch(html, /<h2 id=/);
  }
});
