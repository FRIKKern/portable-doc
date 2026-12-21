// Typst import: a `raw` span inside [ ] content is the code's, never the content's, so the ] or [ in
// #link("u")[`a]b`] or #strike[`]`] neither ends the content early nor opens more of it. A #"string" or a
// call's ( ) in content is code, so the ` in #raw("a`b") that toTypst writes for code holding a ` opens no raw.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromTypst, toTypst } from './index.js';

const t = (value) => ({ type: 'text', value });
const code = (value) => ({ type: 'code', value });
const link = (href, ...children) => ({ type: 'link', href, children });
const mark = (type, ...children) => ({ type, children });
const para = (...content) => ({ type: 'paragraph', content });

test('code holding ] or [ in a link, a strike or an underline reads back whole, with the words after it', () => {
  const doc = [
    para(t('Call '), link('https://example.com/api', code('a[0]')), t(' first.')),
    para(link('https://example.com/', code('x]y')), t(' then '), link('https://example.com/b', code('[z'))),
    para(mark('strikethrough', code(']')), t(' and '), mark('underline', code('[[')), t(' end')),
    { type: 'heading', level: 2, content: [t('See '), link('https://example.com/h', code('m[k]]'))] },
  ];
  const typst = toTypst(doc);
  // The writer puts the code in ` ` inside the content, its ] and [ as they are.
  assert.match(typst, /#link\("https:\/\/example\.com\/api"\)\[`a\[0\]`\] first\./);
  assert.match(typst, /#strike\[`\]`\] and #underline\[`\[\[`\] end/);
  const { doc: got, notices } = fromTypst(typst);
  assert.deepEqual(got, { blocks: doc });
  assert.deepEqual(notices, []);
  assert.ok(validate(got).ok);
});

test('a ] in raw inside content is the raw\'s, in hand-written Typst too, and a longer fence holds a shorter one', () => {
  assert.deepEqual(fromTypst('#link("https://e.x/")[`a]b`] after\n').doc.blocks, [para(link('https://e.x/', code('a]b')), t(' after'))]);
  assert.deepEqual(fromTypst('#strike[``a`]`` b] c\n').doc.blocks, [
    para(mark('strikethrough', code('a`]')), mark('strikethrough', t(' b')), t(' c')),
  ]);
  // An escaped ` is a character, never raw, so the ] after it still ends the content.
  assert.deepEqual(fromTypst('#link("https://e.x/")[a \\` b] c\n').doc.blocks, [para(link('https://e.x/', t('a ` b')), t(' c'))]);
});

test('code holding a ` is written #raw("…") in content, and the ` in its string opens no raw', () => {
  const doc = [para(link('https://example.com/', code('a`]b')), t(' and '), mark('strikethrough', code('`[')), t(' done'))];
  const typst = toTypst(doc);
  assert.match(typst, /#link\("https:\/\/example\.com\/"\)\[#raw\("a`\]b"\)\]/);
  assert.deepEqual(fromTypst(typst).doc, { blocks: doc });
  // A #"…" string in content is its words, its ` too.
  assert.deepEqual(fromTypst('#link("https://e.x/")[#"a`b" c] d\n').doc.blocks, [para(link('https://e.x/', t('a`b c')), t(' d'))]);
});

test('100,000 links round code holding ] read back in linear time, each one whole', () => {
  const n = 100_000;
  const typst = `${'#link("https://e.x/")[`a]b`] '.repeat(n)}\n`;
  const { doc } = underBudget(1500, () => fromTypst(typst));
  const content = doc.blocks[0].content;
  assert.equal(content.filter((x) => x.type === 'link').length, n);
  assert.ok(content.every((x) => x.type !== 'link' || (x.children.length === 1 && x.children[0].value === 'a]b')));
  // Content whose raw never closes, and raw fences of every length down to one, end without a quadratic scan.
  const fences = Array.from({ length: 2000 }, (_, i) => `#strike[${'`'.repeat(2000 - i)}x`).join('');
  for (const text of [`${'#strike[`'.repeat(n)}\n`, fences]) {
    const { doc: got } = underBudget(200, () => fromTypst(text));
    assert.ok(validate(got).ok);
  }
});

test('a raw of 3,001 backticks before 4.5 MB of shorter runs is read in one pass: its closer is found or it runs to the end', () => {
  const k = 3000;
  const runs = Array.from({ length: k }, (_, i) => `${'`'.repeat(k - i)}x`).join('');
  // No run after it is as long, so the raw holds the rest of the paragraph, read whole.
  const { doc } = underBudget(200, () => fromTypst(`a ${'`'.repeat(k + 1)}x${runs}`));
  assert.deepEqual(doc.blocks, [para(t('a '), code(`x${runs}`.trim()))]);
  // A run of 3,001 at the end closes it.
  const { doc: closed } = underBudget(200, () => fromTypst(`a ${'`'.repeat(k + 1)}x${runs}${'`'.repeat(k + 1)} b`));
  assert.deepEqual(closed.blocks, [para(t('a '), code(`x${runs}`), t(' b'))]);
});
