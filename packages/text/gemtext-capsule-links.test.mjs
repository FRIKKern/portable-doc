// SPDX-License-Identifier: Apache-2.0
// A capsule's own links: fromGemtext keeps a gemini:// address and a relative path with no .. step as
// written, and toGemtext now writes them back on their => lines. Before, toGemtext asked safeUrl alone,
// which knows neither, so a page read in and written out lost every one of its links and images.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toGemtext } from './gemtext.js';
import { fromGemtext } from './index.js';

const t = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [t(words)] });

test('a gemini:// link and a relative one are written on => lines and read back onto their words', () => {
  const content = [t('Read the '), link('gemini://example.org/tides.gmi', 'tide table'), t(' and the '), link('moon/guide.gmi', 'moon guide'), t('.')];
  const gmi = toGemtext({ blocks: [{ type: 'paragraph', content }] });
  assert.equal(gmi, 'Read the tide table and the moon guide.\n=> gemini://example.org/tides.gmi tide table\n=> moon/guide.gmi moon guide\n');
  assert.deepEqual(fromGemtext(gmi).doc.blocks, [{ type: 'paragraph', content }]);
});

test('a gemtext page with capsule links reads, writes and reads again to the same blocks', () => {
  const page = 'Read the tide table before you go.\n=> gemini://example.org/tides.gmi tide table\n\n=> gemini://example.org/a.png a gull\n\nThe log is kept daily.\n=> logs/daily.gmi log\n';
  const once = fromGemtext(page).doc.blocks;
  assert.deepEqual(fromGemtext(toGemtext({ blocks: once })).doc.blocks, once);
  assert.deepEqual(once[1], { type: 'image', src: 'gemini://example.org/a.png', alt: 'a gull' });
});

test('an address the reader would not keep is still its words alone', () => {
  for (const href of ['javascript:alert(1)', 'a/../b.gmi', '//host/x', 'gemini://exa\u0000mple.org/']) {
    assert.equal(toGemtext({ blocks: [{ type: 'paragraph', content: [t('Go '), link(href, 'there')] }] }), 'Go there\n', href);
  }
});
