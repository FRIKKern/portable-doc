// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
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

function check(ids) {
  const words = ids.map(id => runs[id]);
  const line = (node) => paragraph(words.flatMap((word, i) => i ? [text(' / '), node(word)] : [node(word)]));
  const blocks = line(marked);
  const expected = line(inline);

  // Readable Markdown and the slide writer's semantic HTML read back as inline nodes.
  assert.deepEqual(fromMarkdown(toMarkdown(blocks)), expected, 'Markdown');
  assert.deepEqual(fromHtml(toRevealJs(blocks)), expected, 'HTML');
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
  assert.deepEqual(fromPlainText(toPlainText(blocks)).doc.blocks, paragraph([text(plain)]), 'plain text');
  assert.deepEqual(blocks, line(marked), 'source unchanged');
}

function failure(ids) {
  try { check(ids); } catch (error) { return error instanceof Error ? error : new Error(String(error)); }
}

test('seeded marked paragraphs keep text and marks across export and import', () => {
  const seed = 0x3659;
  const next = seeded(seed);
  const seen = new Set();
  underBudget(500, () => {
    for (let i = 0; i < 64; i++) {
      // Shrink indices so every candidate is still a valid sequence of marked runs.
      const ids = Array.from({ length: 1 + next(8) }, () => next(runs.length));
      const error = failure(ids);
      if (error) {
        const small = shrink(ids, candidate => candidate.length && failure(candidate));
        const example = JSON.stringify(small.map(id => runs[id]));
        assert.fail(`seed ${seed}, case ${i}, shrunk runs ${example}\n${(failure(small) ?? error).message}`);
      }
      for (const id of ids) seen.add(runs[id].type);
    }
  });
  assert.equal(seen.size, 4, 'exercise all four marks');
});
