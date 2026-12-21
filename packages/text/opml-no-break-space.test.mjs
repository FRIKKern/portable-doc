// SPDX-License-Identifier: Apache-2.0
// A no-break space (U+00A0) is a word character in XML: attribute-value normalization folds only space,
// tab, CR and LF. toOpml and fromOpml keep it as written, so "10 kg" with a no-break space reads back so.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromOpml, toOpml } from './index.js';

const NBSP = ' ';
const t = (value) => ({ type: 'text', value });

test('fromOpml keeps a no-break space in an outline, its note and the title', () => {
  const src = `<opml version="2.0"><head><title>Plan${NBSP}B</title></head><body>
    <outline text="10${NBSP}kg"/>
    <outline text="Step" _note="see p.${NBSP}4"><outline text="a&#160;b"/></outline>
  </body></opml>`;
  const { doc } = fromOpml(src);
  assert.equal(doc.title, `Plan${NBSP}B`);
  const json = JSON.stringify(doc);
  assert.ok(json.includes(`10${NBSP}kg`), json);
  assert.ok(json.includes(`see p.${NBSP}4`), json);
  assert.ok(json.includes(`a${NBSP}b`), json);
});

test('fromOpml still folds XML white space: spaces, tabs and line breaks', () => {
  const { doc } = fromOpml('<opml version="2.0"><body><outline text="  a \t b&#10;c  "/></body></opml>');
  assert.deepEqual(doc.blocks, [{ type: 'list', ordered: false, items: [[t('a b c')]] }]);
});

test('toOpml writes a no-break space as itself, and it reads back', () => {
  const doc = {
    title: `Plan${NBSP}B`,
    blocks: [
      { type: 'heading', level: 2, content: [t('Packing')] },
      { type: 'paragraph', content: [t(`see p.${NBSP}4`)] },
      { type: 'list', items: [{ children: [{ type: 'paragraph', content: [t(`10${NBSP}kg`)] }] }] },
    ],
  };
  const opml = toOpml(doc);
  assert.ok(opml.includes(`<title>Plan${NBSP}B</title>`), opml);
  assert.ok(opml.includes(`text="10${NBSP}kg"`), opml);
  assert.ok(opml.includes(`_note="see p.${NBSP}4"`), opml);
  const back = JSON.stringify(fromOpml(opml).doc);
  for (const w of [`Plan${NBSP}B`, `10${NBSP}kg`, `see p.${NBSP}4`]) assert.ok(back.includes(w), back);
});
