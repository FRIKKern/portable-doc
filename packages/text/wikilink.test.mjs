import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toExcerpt, toMarkdown, toPlainText } from './index.js';

// [[Target]] and [[Target|words]] are read as wikilink nodes, { type: 'wikilink', target,
// children }, and toMarkdown writes them back so; plain text and excerpts read their words.

const t = (value) => ({ type: 'text', value });
const wiki = (target, words = target) => ({ type: 'wikilink', target, children: [t(words)] });
const para = (...content) => [{ type: 'paragraph', content }];
const ROUND_TRIP = { mode: 'round-trip' };

test('[[Setup|the setup]] imports as a wikilink, round-trips byte for byte, and plain text writes its words', () => {
  const md = 'Read [[Setup|the setup]] first.';
  const blocks = fromMarkdown(md);
  assert.deepEqual(blocks, para(t('Read '), wiki('Setup', 'the setup'), t(' first.')));
  assert.equal(toMarkdown(blocks), `${md}\n`);
  const { markdown, lost } = toMarkdown(blocks, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.equal(markdown, `${md}\n`);
  assert.deepEqual(fromMarkdown(markdown), blocks);
  assert.equal(toPlainText(blocks), 'Read the setup first.');
  assert.equal(toExcerpt(blocks, { words: 3 }), 'Read the setup…');
});

test('[[Target]] and [[Target#Heading]] keep their target as their words, and write back as they were', () => {
  for (const target of ['Setup', 'Setup#Install', 'Daily notes/2026-12-02']) {
    const md = `See [[${target}]].`;
    const blocks = fromMarkdown(md);
    assert.deepEqual(blocks, para(t('See '), wiki(target), t('.')), target);
    assert.equal(toMarkdown(blocks), `${md}\n`, target);
    assert.equal(toMarkdown(blocks, ROUND_TRIP).markdown, `${md}\n`, target);
    assert.equal(toPlainText(blocks), `See ${target}.`, target);
  }
});

test('a wikilink inside marks keeps them', () => {
  const md = '**[[Setup]]** and *[[A|b]]*';
  const blocks = fromMarkdown(md);
  assert.deepEqual(blocks, para({ type: 'strong', children: [wiki('Setup')] }, t(' and '), { type: 'em', children: [wiki('A', 'b')] }));
  assert.equal(toMarkdown(blocks), `${md}\n`);
});

test('an escaped \\[[x]], code, and brackets that are not a wikilink stay text', () => {
  assert.deepEqual(fromMarkdown('\\[[x]]'), para(t('[[x]]')));
  assert.deepEqual(fromMarkdown('`[[x]]`'), para({ type: 'code', value: '[[x]]' }));
  for (const md of ['[[]]', '[[ ]]', '[[a\nb]]', '[[a[b]]', '[[|b]]']) {
    assert.ok(!JSON.stringify(fromMarkdown(md)).includes('wikilink'), JSON.stringify(md));
  }
  // Text that only looks like one is written escaped, and reads back as text.
  const text = para(t('[[x]]'));
  assert.deepEqual(fromMarkdown(toMarkdown(text)), text);
});

test('a wikilink whose target or words cannot be written as [[…]] is written as its words', () => {
  for (const node of [wiki('a|b', 'c'), wiki('a]]b', 'c'), wiki('a', 'c]]d'), wiki('a\nb', 'c')]) {
    const out = toMarkdown(para(node));
    assert.ok(!out.includes('[['), out);
    assert.ok(fromMarkdown(out).length === 1, out);
  }
  // An alias is the words when present.
  assert.equal(toMarkdown(para({ type: 'wikilink', target: 'Setup', alias: 'the setup', children: [] })), '[[Setup|the setup]]\n');
});
