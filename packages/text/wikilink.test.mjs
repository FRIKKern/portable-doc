// Wikilinks through Markdown: [[Target]], [[Target|words]] and [[Target#Heading]] import as
// wikilink nodes, the Markdown writers write them back as typed, and plain text reads their words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMarkdown, toExcerpt, toMarkdown, toPlainText } from './index.js';

const t = (value) => ({ type: 'text', value });
const wiki = (target, words = target) => ({ type: 'wikilink', target, children: [t(words)] });
const para = (...content) => ({ type: 'paragraph', content });
const ROUND_TRIP = { mode: 'round-trip' };

test('[[Target]], [[Target|words]] and [[Target#Heading]] import as wikilink nodes', () => {
  assert.deepEqual(fromMarkdown('Read [[Setup|the setup]] first.'), [para(t('Read '), wiki('Setup', 'the setup'), t(' first.'))]);
  assert.deepEqual(fromMarkdown('See [[Setup]].'), [para(t('See '), wiki('Setup'), t('.'))]);
  assert.deepEqual(fromMarkdown('[[Setup#Install]]'), [para(wiki('Setup#Install'))]);
  assert.deepEqual(fromMarkdown('**[[Setup]]**'), [para({ type: 'strong', children: [wiki('Setup')] })]);
});

test('an escaped, coded, empty or broken [[…]] stays text', () => {
  assert.deepEqual(fromMarkdown('\\[[Setup]]'), [para(t('[[Setup]]'))]);
  assert.deepEqual(fromMarkdown('`[[Setup]]`'), [para({ type: 'code', value: '[[Setup]]' })]);
  for (const md of ['[[]]', '[[ ]]', '[[Setup|]]', '[[Set\nup]]', '[[Setup]', '[[a[b]]']) {
    const found = JSON.stringify(fromMarkdown(md));
    assert.ok(!found.includes('wikilink'), `${JSON.stringify(md)}: ${found}`);
  }
});

test('[[Setup|the setup]] round-trips byte for byte, in readable and round-trip Markdown', () => {
  for (const md of ['Read [[Setup|the setup]] first.\n', 'See [[Setup]].\n', 'Go to [[Setup#Install|install]].\n', '- [[Setup]]\n- *[[Notes|my notes]]*\n']) {
    const blocks = fromMarkdown(md);
    assert.equal(toMarkdown(blocks), md);
    const { markdown, lost } = toMarkdown(blocks, ROUND_TRIP);
    assert.deepEqual([markdown, lost], [md, []]);
    assert.deepEqual(fromMarkdown(markdown), blocks);
  }
});

test('a wikilink node writes as [[target]] or [[target|words]], its alias first', () => {
  assert.equal(toMarkdown([para({ type: 'wikilink', target: 'Setup', alias: 'the setup' })]), '[[Setup|the setup]]\n');
  assert.equal(toMarkdown([para({ type: 'wikilink', target: 'Setup' })]), '[[Setup]]\n');
  // A target import could not read back as one ([, ], |, a line break) is written as its words.
  assert.equal(toMarkdown([para(wiki('a|b', 'words'))]), 'words\n');
  assert.equal(toMarkdown([para(wiki('a]]b'))]), 'a\\]\\]b\n');
});

test('plain text and excerpts write a wikilink as its words', () => {
  const doc = fromMarkdown('Read [[Setup|the setup]] and [[Notes]].');
  assert.equal(toPlainText(doc), 'Read the setup and Notes.\n');
  assert.equal(toExcerpt(doc, { words: 3 }), 'Read the setup…');
});
