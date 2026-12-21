// SPDX-License-Identifier: Apache-2.0
// toOpml: an outline's words with many links are counted in linear time. Each address plain text numbers was
// looked up with urls.indexOf, through every address so far, so a paragraph of thousands of links took time
// square in their number. What is written is the same: one address (written once or many times) goes in url,
// two or more stay in text, and a link with no words keeps its address in text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromOpml } from './opml-import.js';
import { toOpml } from './opml.js';

const t = (value) => ({ type: 'text', value });
const link = (href, ...children) => ({ type: 'link', href, children });
const p = (...content) => ({ type: 'paragraph', content });
const body = (out) => out.slice(out.indexOf('<body>') + 6, out.indexOf('</body>')).trim();

test('one link, written once or many times, puts its address in url', () => {
  assert.equal(body(toOpml([p(t('See '), link('https://e.x/a', t('the shed')))])), '<outline text="See the shed" type="link" url="https://e.x/a"/>');
  const twice = body(toOpml([p(link('https://e.x/a', t('one')), t(' and '), link('https://e.x/a', t('two')))]));
  assert.equal(twice, '<outline text="one and two" type="link" url="https://e.x/a"/>');
});

test('two links keep each address in text, a repeated one numbered as it was first', () => {
  const out = body(toOpml([p(link('https://e.x/a', t('a')), t(' '), link('https://e.x/b', t('b')), t(' '), link('https://e.x/a', t('😀 again')))]));
  assert.equal(out, '<outline text="a (https://e.x/a) b (https://e.x/b) 😀 again (https://e.x/a)"/>');
});

test('a heading and a list item count their links apart', () => {
  const doc = [
    { type: 'heading', level: 2, content: [link('https://e.x/h', { type: 'strong', children: [t('Head')] })] },
    { type: 'list', items: [{ content: [link('https://e.x/1', t('one'))] }, { content: [link('https://e.x/2', t('two'))] }] },
  ];
  const back = fromOpml(toOpml(doc)).doc.blocks;
  assert.deepEqual(back.map((b) => b.type), ['heading', 'list']);
  assert.equal(JSON.stringify(back).includes('https://e.x/1'), true);
  assert.equal(JSON.stringify(back).includes('https://e.x/2'), true);
  assert.match(toOpml(doc), /url="https:\/\/e\.x\/h"/);
});

test('a paragraph of many links, each to its own address, is written in linear time', () => {
  const N = 6_000;
  const doc = [p(...Array.from({ length: N }, (_, i) => [link(`https://e.x/${i}`, t('l')), t(' x ')]).flat())];
  const out = underBudget(80, () => toOpml(doc));
  const want = Array.from({ length: N }, (_, i) => `l (https://e.x/${i}) x`).join(' ');
  // Compared as a boolean, so a failure does not print the whole outline.
  assert.ok(body(out) === `<outline text="${want}"/>`, 'every address in text, numbered in order');
});
