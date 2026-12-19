// SPDX-License-Identifier: Apache-2.0
// Fixed regression plus 64 paragraphs generated with seed 0x3659. Each has
// 1–8 single-mark runs separated by plain text. No stacked marks, nested blocks,
// arbitrary URLs or Markdown dialects. Plain text carries no formatting.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import MarkdownIt from 'markdown-it';
import { renderPortableDocument } from '@portable-doc/react';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { shrink } from './import-fuzz.mjs';
import { seeded } from './import-work-cases.mjs';
import { fromHtml, fromMarkdown, fromPlainText, toMarkdown, toPlainText, toRevealJs } from './index.js';

const text = (value) => ({ type: 'text', value });
const paragraph = (content) => [{ type: 'paragraph', content }];
const marks = ['strong', 'em', 'code', 'link'];
const runs = ['x', 'Café', '日本', '🥝', 'a_b', 'a&b', 'a[b]', 'a`b'].flatMap((value, i) =>
  marks.map(type => ({ type, value, ...(type === 'link' ? { href: `https://example.test/${i}` } : {}) })));

const marked = ({ value, ...mark }) => ({ ...text(value), marks: [mark] });
const inline = ({ value, ...mark }) => mark.type === 'code' ? { type: 'code', value } : { ...mark, children: [text(value)] };

// Use stock markdown-it without PortableDoc's rules or token conversion. The
// importer shares its parser engine. Read the rendered tags independently.
const parser = new MarkdownIt();
function checkHtml(html, words, label) {
  const paragraphs = JSDOM.fragment(html).querySelectorAll('p');
  assert.equal(paragraphs.length, 1, label);
  const actual = Array.from(paragraphs[0].childNodes, node => {
    if (node.nodeType === 3) return node.data;
    assert.equal(node.childElementCount, 0, label);
    const value = node.textContent;
    return node.localName === 'a' ? { type: 'link', value, href: node.getAttribute('href') } : { type: node.localName, value };
  });
  assert.deepEqual(actual, words.flatMap((word, i) => i ? [' / ', word] : [word]), label);
}

function check(words) {
  const line = (node) => paragraph(words.flatMap((word, i) => i ? [text(' / '), node(word)] : [node(word)]));
  const blocks = line(marked);
  const expected = line(inline);

  // Readable Markdown and the slide writer's semantic HTML read back as inline nodes.
  const readable = toMarkdown(blocks);
  const slides = toRevealJs(blocks);
  assert.equal(typeof readable, 'string', 'Markdown writer must return text');
  checkHtml(parser.render(readable), words, 'stock markdown-it');
  checkHtml(slides, words, 'slide HTML');
  assert.deepEqual(fromMarkdown(readable), expected, 'Markdown');
  assert.deepEqual(fromHtml(slides), expected, 'HTML');
  const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
  assert.deepEqual(lost, []);
  assert.deepEqual(fromMarkdown(markdown), line(marked), 'round-trip Markdown');

  // React uses CSS for bold and italic. Ordinary HTML import reads the words of
  // those spans and keeps code and anchors. Separate paragraphs avoid merging text.
  const paragraphs = words.flatMap(word => paragraph([marked(word)]));
  const span = word => ['strong', 'em'].includes(word.type) ? text(word.value) : inline(word);
  assert.deepEqual(fromHtml(renderPortableDocument(paragraphs)), words.flatMap(word => paragraph([span(word)])), 'React HTML');

  // Plain text keeps the label and address, with no formatting.
  const plain = words.map(({ value, href }) => href ? `${value} (${href})` : value).join(' / ');
  const output = toPlainText(blocks);
  assert.equal(output, plain + '\n', 'plain text writer');
  assert.deepEqual(fromPlainText(output).doc.blocks, paragraph([text(plain)]), 'plain text');
  assert.deepEqual(blocks, line(marked), 'source unchanged');
  return blocks;
}

// Shrunk from case 0 with own.push(STRONG) removed in inline.js.
test('strong survives escaped brackets in a single run', () => {
  check([{ type: 'strong', value: 'a[b]' }]);
});

test('seeded marked paragraphs keep text and marks across export and import', (t) => {
  const seed = 0x3659;
  t.diagnostic(`seed 0x${seed.toString(16)}`);
  const next = seeded(seed);
  const reached = { strong: 0, em: 0, code: 0, link: 0 };
  const sample = ids => ids.map(id => runs[id]);
  underBudget(500, () => {
    for (let i = 0; i < 64; i++) {
      // Shrink indices so every candidate is still a valid sequence of marked runs.
      const ids = Array.from({ length: 1 + next(8) }, () => next(runs.length));
      let blocks;
      try {
        blocks = check(sample(ids));
      } catch (error) {
        const small = shrink(ids, candidate => {
          if (!candidate.length) return false;
          try { check(sample(candidate)); } catch { return true; }
          return false;
        });
        t.diagnostic(`case ${i}, shrunk runs ${JSON.stringify(sample(small))}`);
        check(sample(small));
        throw error;
      }
      const types = new Set(blocks[0].content.flatMap(run => (run.marks ?? []).map(mark => mark.type)));
      for (const type of types) reached[type]++;
    }
  });
  t.diagnostic(`generated paragraphs by mark ${JSON.stringify(reached)}`);
  for (const [type, count] of Object.entries(reached)) assert.ok(count > 0, `no generated paragraph with ${type}`);
});
