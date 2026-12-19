// toDokuWiki: code that holds both </code> and </file> (a page about DokuWiki or HTML) has no tag that can
// hold it. It is written as DokuWiki's preformatted lines, each two spaces in, which fromDokuWiki reads as
// written, so it reads back as the code block it is, not as a paragraph with its line ends gone. Code the
// two-space form cannot hold (a ~~macro~~, a line read as a list item, a first line that opens another
// block) keeps the escaped lines it had.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromDokuWiki } from './dokuwiki-import.js';
import { toDokuWiki } from './dokuwiki.js';

const t = (value) => ({ type: 'text', value });
const code = (value, lang) => ({ type: 'code', value, ...(lang ? { lang } : {}) });
const back = (blocks) => fromDokuWiki(toDokuWiki({ blocks })).doc.blocks;

test('code holding </code> and </file> is written two spaces in and reads back as the code', () => {
  const value = 'Close it:\n  a </code> and </file>\n\n\tend';
  const out = toDokuWiki({ blocks: [code(value)] });
  assert.equal(out, '  Close it:\n    a </code> and </file>\n  \n  \tend\n');
  assert.deepEqual(fromDokuWiki(out).doc.blocks, [code(value)]);
});

test('its markup, emoji and spaces stay as written; the language, which the form has no place for, goes', () => {
  const value = 'x **b** //i// [[l]] {{img}} %% 😀 é  \n</code></file>';
  assert.deepEqual(back([code(value, 'html')]), [code(value)]);
});

test('a lone \\r is a line end in the two-space form too', () => {
  assert.deepEqual(back([code('a\rb </code>\r\n</file>')]), [code('a\nb </code>\n</file>')]);
});

test('the blocks around it read back in their places', () => {
  const p = (s) => ({ type: 'paragraph', content: [t(s)] });
  assert.deepEqual(back([p('before'), code('</code>\n</file>'), p('after')]), [p('before'), code('</code>\n</file>'), p('after')]);
});

test('a one-line code in a list item is written on its own lines, not as the item words', () => {
  const out = toDokuWiki({ blocks: [{ type: 'list', items: [{ content: [t('a')], children: [code('</code></file>')] }, [t('b')]] }] });
  assert.equal(out, '  * a\n\n  </code></file>\n\n  * b\n');
  const blocks = fromDokuWiki(out).doc.blocks;
  assert.deepEqual(blocks.map((b) => b.type), ['list', 'code', 'list']);
  assert.equal(blocks[1].value, '</code></file>');
});

test('code the two-space form cannot hold keeps its escaped lines', () => {
  for (const value of ['* item </code></file>', 'a\n- b </code></file>', '~~NOTOC~~ </code></file>', '^ x </code></file>', '> q </code></file>', '== h == </code></file>', '<code> </code></file>', '---- \n</code></file>']) {
    const out = toDokuWiki({ blocks: [code(value)] });
    assert.ok(!out.startsWith('  '), `${JSON.stringify(value)} written as ${JSON.stringify(out)}`);
    assert.ok(out.includes('%%'), `${JSON.stringify(value)} written as ${JSON.stringify(out)}`);
  }
});

test('a first line that opens a heading once trimmed of any space (\\u00a0, \\f) is never written two spaces in', () => {
  for (const value of ['\u00a0====== T ======\n</code></file>', '\f== h ==\n| a |\n</code></file>', '\u2003----\n</code></file>', '\u00a0> q\n</code></file>']) {
    const out = toDokuWiki({ blocks: [code(value)] });
    assert.ok(!out.startsWith('  '), `${JSON.stringify(value)} written as ${JSON.stringify(out)}`);
    const { doc } = fromDokuWiki(out);
    assert.equal(doc.title, undefined, `${JSON.stringify(value)} reads back with a title`);
    assert.deepEqual(doc.blocks.filter((b) => b.type === 'heading' || b.type === 'table').length, 0, `${JSON.stringify(value)} reads back as ${JSON.stringify(doc.blocks)}`);
  }
});

test('code holding one closer still goes in the other tag', () => {
  assert.equal(toDokuWiki({ blocks: [code('</code>', 'html')] }), '<file html>\n</code>\n</file>\n');
});

test('a long code holding both closers is written in linear time', () => {
  const value = Array.from({ length: 40_000 }, (_, i) => (i % 2 ? `</code> ${i} ~~ </file>` : `-x * ${i}`)).join('\n');
  const out = underBudget(400, () => toDokuWiki({ blocks: [code(value)] }));
  assert.ok(out.startsWith('  -x * 0\n  </code> 1 ~~ </file>\n'));
  assert.deepEqual(fromDokuWiki(out).doc.blocks, [code(value)]);
});
