// SPDX-License-Identifier: Apache-2.0
// Fixed regression plus 64 cases generated with seed 0x3659. Each has 1–8 runs
// as marked text and as inline nodes with varying spacing and one optional outer
// mark. No deeper nesting, arbitrary URLs, nested blocks or Markdown dialects.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import MarkdownIt from 'markdown-it';
import { renderPortableDocument } from '@portable-doc/react';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { inlineText } from './inline.js';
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

function checkExact(blocks) {
  const original = structuredClone(blocks);
  const { markdown, lost } = toMarkdown(blocks, { mode: 'round-trip' });
  assert.equal(typeof markdown, 'string', 'round-trip writer must return text');
  assert.deepEqual(lost, []);
  assert.deepEqual(fromMarkdown(markdown), original, 'round-trip Markdown');
  assert.deepEqual(blocks, original, 'source unchanged');
}

function check(words, shape) {
  const line = (node) => paragraph(words.flatMap((word, i) => i ? [text(' / '), node(word)] : [node(word)]));
  const blocks = line(marked);
  const expected = line(inline);

  // Readable Markdown, reveal.js HTML, React HTML and plain text promise readable
  // output. Only Markdown's round-trip mode promises lossless block recovery.
  // These separated runs have unambiguous Markdown and semantic HTML spellings.
  const readable = toMarkdown(blocks);
  const slides = toRevealJs(blocks);
  assert.equal(typeof readable, 'string', 'Markdown writer must return text');
  checkHtml(parser.render(readable), words, 'stock markdown-it');
  checkHtml(slides, words, 'slide HTML');
  assert.deepEqual(fromMarkdown(readable), expected, 'Markdown');
  assert.deepEqual(fromHtml(slides), expected, 'HTML');

  // React uses CSS for bold and italic. Their words must survive whether or
  // not the importer restores the style. Code and anchors keep their semantics.
  const paragraphs = words.flatMap(word => paragraph([marked(word)]));
  const read = fromHtml(renderPortableDocument(paragraphs));
  assert.equal(read.length, words.length);
  for (const [i, word] of words.entries()) {
    assert.equal(read[i].type, 'paragraph');
    if (word.type === 'strong' || word.type === 'em') assert.equal(inlineText(read[i].content), word.value, 'React HTML words');
    else assert.deepEqual(read[i].content, [inline(word)], 'React HTML code or link');
  }

  // Plain text keeps the label and address, with no formatting.
  const plain = words.map(({ value, href }) => href ? `${value} (${href})` : value).join(' / ');
  const output = toPlainText(blocks);
  assert.equal(output, plain + '\n', 'plain text writer');
  assert.deepEqual(fromPlainText(output).doc.blocks, paragraph([text(plain)]), 'plain text');
  assert.deepEqual(blocks, line(marked), 'source unchanged');
  checkExact(blocks);
  if (shape) {
    const { glue, outer, lead, trail } = shape;
    const content = words.flatMap((word, i) => {
      const value = (i === 0 ? lead : '') + word.value + (i === words.length - 1 ? trail : '');
      const node = inline({ ...word, value });
      return i && glue ? [text(glue), node] : [node];
    });
    checkExact(paragraph(outer ? [{ type: outer, children: content }] : content));
  }
  return blocks;
}

// Anchor both directions to literals so a matching writer and reader error
// cannot redefine the example. The HTML contract concerns tags and text, not CSS.
test('literal code and link have the expected spelling and read-back', () => {
  assert.notEqual(parser.render.toString(), fromMarkdown.toString());
  assert.notEqual(JSDOM.fragment.toString(), fromHtml.toString());
  const expected = [{ type: 'paragraph', content: [
    { type: 'code', value: 'x' }, { type: 'text', value: ' / ' },
    { type: 'link', href: 'https://example.test/', children: [{ type: 'text', value: 'go' }] },
  ] }];
  const doc = structuredClone(expected);
  const markdown = '`x` / [go](https://example.test/)\n';
  const plain = 'x / go (https://example.test/)\n';
  assert.equal(toMarkdown(doc), markdown);
  assert.deepEqual(toMarkdown(doc, { mode: 'round-trip' }), { markdown, lost: [] });
  assert.deepEqual(fromMarkdown(markdown), expected);
  assert.equal(toPlainText(doc), plain);
  assert.deepEqual(fromPlainText(plain).doc.blocks, [{ type: 'paragraph', content: [
    { type: 'text', value: 'x / go (https://example.test/)' },
  ] }]);
  const words = [{ type: 'code', value: 'x' }, { type: 'link', value: 'go', href: 'https://example.test/' }];
  checkHtml(parser.render(markdown), words, 'stock markdown-it');
  for (const html of [toRevealJs(doc), renderPortableDocument(doc)]) {
    checkHtml(html, words, 'HTML');
    assert.deepEqual(fromHtml(html), expected);
  }
  assert.deepEqual(doc, expected);
});

// Shrunk from case 0 with own.push(STRONG) removed in inline.js.
test('strong survives escaped brackets in a single run', () => {
  check([{ type: 'strong', value: 'a[b]' }]);
});

test('seeded marked paragraphs keep text and marks across export and import', (t) => {
  const seed = 0x3659;
  t.diagnostic(`seed 0x${seed.toString(16)}`);
  const sample = ids => ids.map(id => runs[id]);
  const { joins, reached } = underBudget(500, () => {
    const next = seeded(seed);
    const joins = new Set();
    const reached = { strong: 0, em: 0, code: 0, link: 0 };
    // Draw the original 64 word sequences before drawing their inline variants.
    const cases = Array.from({ length: 64 }, () => Array.from({ length: 1 + next(8) }, () => next(runs.length)));
    for (const [i, ids] of cases.entries()) {
      const shape = {
        glue: ['', ' ', ' / '][next(3)], outer: [null, 'strong', 'em'][next(3)],
        lead: next(2) ? ' ' : '', trail: next(2) ? ' ' : '',
      };
      // Keep the shape fixed while shrinking the sequence of marked runs.
      const run = indices => check(sample(indices), shape);
      let blocks;
      try {
        blocks = run(ids);
      } catch (error) {
        const small = shrink(ids, candidate => {
          if (!candidate.length) return false;
          try { run(candidate); } catch { return true; }
          return false;
        });
        t.diagnostic(`case ${i}, shrunk runs ${JSON.stringify(sample(small))}`);
        t.diagnostic(`inline variant ${JSON.stringify(shape)}`);
        run(small);
        throw error;
      }
      if (ids.length > 1) joins.add(JSON.stringify([shape.glue, shape.outer]));
      const types = new Set(blocks[0].content.flatMap(run => (run.marks ?? []).map(mark => mark.type)));
      for (const type of types) reached[type]++;
    }
    return { joins, reached };
  });
  assert.equal(joins.size, 9, 'three separators × three outer mark choices between runs');
  t.diagnostic(`generated paragraphs by mark ${JSON.stringify(reached)}`);
  for (const [type, count] of Object.entries(reached)) assert.ok(count > 0, `no generated paragraph with ${type}`);
});
