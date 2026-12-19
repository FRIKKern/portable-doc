// SPDX-License-Identifier: Apache-2.0
// A link whose words are its own address: toGemtext writes its => line with no words, and fromGemtext
// reads that line's words as its address, so the link lands back on the paragraph's words. Before, a
// wordless => line could never match, and every link of the paragraph moved to a list after it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toGemtext } from './gemtext.js';
import { fromGemtext } from './index.js';

const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });
const list = (...items) => ({ type: 'list', ordered: false, items: items.map((item) => [item]) });

test('a link whose words are its address round-trips onto the paragraph, beside a named one', () => {
  const content = [t('See '), link('https://example.com/docs', 'https://example.com/docs'), t(' and '), link('https://example.com/a', 'the guide'), t('.')];
  const gmi = toGemtext({ blocks: [{ type: 'paragraph', content }] });
  assert.equal(gmi, 'See https://example.com/docs and the guide.\n=> https://example.com/docs\n=> https://example.com/a the guide\n');
  assert.deepEqual(fromGemtext(gmi).doc.blocks, [{ type: 'paragraph', content }]);
});

test('a wordless => line after a paragraph that says its address is a link on those words', () => {
  assert.deepEqual(fromGemtext('Read gemini://example.org/log today.\n=> gemini://example.org/log\n').doc.blocks, [
    { type: 'paragraph', content: [t('Read '), link('gemini://example.org/log', 'gemini://example.org/log'), t(' today.')] },
  ]);
});

test('a wordless => line whose address the paragraph does not say still makes a list of links', () => {
  assert.deepEqual(fromGemtext('Some words.\n=> gemini://example.org/\n').doc.blocks, [
    { type: 'paragraph', content: [t('Some words.')] },
    list(link('gemini://example.org/', 'gemini://example.org/')),
  ]);
});

test('a wordless => line with a refused address keeps the paragraph whole and lists its words', () => {
  assert.deepEqual(fromGemtext('Try javascript:alert(1) here.\n=> javascript:alert(1)\n').doc.blocks, [
    { type: 'paragraph', content: [t('Try javascript:alert(1) here.')] },
    list(t('javascript:alert(1)')),
  ]);
});

test('a long paragraph of bare links is charged each span once: every link and the blocks after it stay', () => {
  const url = 'https://example.com/a-page-of-the-capsule';
  const n = 1250;
  const gmi = `${Array(n).fill(url).join(' ')}\n${`=> ${url}\n`.repeat(n)}## After\n\nThe last words.\n`;
  const blocks = fromGemtext(gmi).doc.blocks;
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].type, 'paragraph');
  assert.equal(blocks[0].content.filter((x) => x.type === 'link').length, n);
  assert.deepEqual(blocks.slice(1), [
    { type: 'heading', level: 2, content: [t('After')] },
    { type: 'paragraph', content: [t('The last words.')] },
  ]);
});
