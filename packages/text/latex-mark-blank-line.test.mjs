// A marked run whose words hold a blank line stays one marked run inside one paragraph. The writer
// wrapped it as \textbf{x<blank line>q}; its paragraph split then cut the braces in two, so
// fromLatex read "ab {x" and "q z": the mark lost, a { in the words and a paragraph that was never
// there. Inside a mark's braces, and a link's label, a blank line is now one line break, as toTypst keeps it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromLatex, toLatex } from './index.js';

const MARKS = ['strong', 'em', 'strike', 'underline', 'code'];
const paragraph = (marked) => ({ type: 'paragraph', content: [{ type: 'text', value: 'ab ' }, marked, { type: 'text', value: ' z' }] });
const back = (block) => fromLatex(toLatex({ title: 'T', blocks: [block] })).doc.blocks;
const words = (blocks) => JSON.stringify(blocks).match(/"value":"[^"]*"/g).map((v) => JSON.parse(v.slice(8))).join('');

for (const mark of MARKS) {
  test(`a ${mark} mark on words holding a blank line stays one paragraph with no stray brace`, () => {
    for (const gap of ['\n\n', '\n \t\n  ', '\n\n\n\n']) {
      const blocks = back(paragraph({ type: 'text', value: `x${gap}q`, marks: [{ type: mark }] }));
      assert.equal(blocks.length, 1, `${mark} ${JSON.stringify(gap)}: ${JSON.stringify(blocks)}`);
      assert.equal(blocks[0].type, 'paragraph');
      assert.equal(words(blocks).replace(/\s+/g, ' '), 'ab x q z');
      assert.ok(!words(blocks).includes('{'), JSON.stringify(blocks));
      assert.equal(blocks[0].content.length, 3, `the mark is kept: ${JSON.stringify(blocks)}`);
    }
  });
}

test('a run with several marks and a blank line keeps every mark', () => {
  const blocks = back(paragraph({ type: 'text', value: 'x\n\nq', marks: [{ type: 'strong' }, { type: 'em' }] }));
  assert.equal(blocks.length, 1, JSON.stringify(blocks));
  assert.match(JSON.stringify(blocks), /"strong".*"em"|"em".*"strong"/);
  assert.equal(words(blocks).replace(/\s+/g, ' '), 'ab x q z');
});

test('a mark node whose children hold a blank line stays one paragraph', () => {
  const blocks = back({ type: 'paragraph', content: [{ type: 'strong', children: [{ type: 'text', value: 'x\n\nq' }] }] });
  assert.equal(blocks.length, 1, JSON.stringify(blocks));
  assert.equal(blocks[0].content[0].type, 'strong');
});

const HREF = 'https://example.com/a';
const LINKS = {
  'a link mark': (value) => ({ type: 'text', value, marks: [{ type: 'link', href: HREF }] }),
  'a link node': (value) => ({ type: 'link', href: HREF, children: [{ type: 'text', value }] }),
};
for (const [form, make] of Object.entries(LINKS)) {
  test(`${form} whose label holds a blank line keeps its label in one paragraph`, () => {
    for (const gap of ['\n\n', '\n   \n', '\n\t\n', '\r\n\r\n', '\n\n\n\n']) {
      const blocks = back(paragraph(make(`x${gap}q`)));
      assert.equal(blocks.length, 1, `${form} ${JSON.stringify(gap)}: ${JSON.stringify(blocks)}`);
      assert.equal(blocks[0].content.length, 3, JSON.stringify(blocks));
      const link = blocks[0].content[1];
      assert.equal(link.type, 'link');
      assert.equal(link.href, HREF);
      assert.equal(words([link]).replace(/\s+/g, ' '), 'x q', `the label, not the address: ${JSON.stringify(link)}`);
      assert.equal(words(blocks).replace(/\s+/g, ' '), 'ab x q z');
      assert.ok(!words(blocks).includes('{'), JSON.stringify(blocks));
    }
  });
}

test('a blank line outside any mark still parts the paragraph', () => {
  const blocks = back({ type: 'paragraph', content: [{ type: 'text', value: 'x\n\nq' }] });
  assert.equal(blocks.length, 2, JSON.stringify(blocks));
});
