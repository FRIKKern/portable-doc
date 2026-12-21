import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readMarkdown, SHORTCODE_KEPT_AS_TEXT } from './index.js';

// A line that starts like a Hugo shortcode and is none is read in linear time. Before, shortcode-import.js's
// pattern took the arguments one space at a time and tried \s*\/?\s* from each: a cube in a run of spaces.
// One line of 2,000 of them, under the 2,048-character cap, took seconds. Each line below is near the cap,
// is no shortcode and reads as the paragraph it is.

const RUN = 2000;
const sp = (n) => ' '.repeat(n);
const t = (value) => ({ type: 'text', value });
const p = (value) => ({ type: 'paragraph', content: [t(value)] });

const LINES = {
  'a run of spaces after the name, then a word': `{{< a${sp(RUN)}x`,
  'a run of spaces after the name, then an unclosed quote': `{{< figure${sp(RUN)}">}}`,
  'a run of " /" after the name': `{{< a${' /'.repeat(RUN / 2)}x`,
  'a run of spaces before a name that is no name': `{{<${sp(RUN)}1`,
  'a long name, then an unclosed quote': `{{< ${'a'.repeat(RUN)}"`,
};

for (const [what, line] of Object.entries(LINES)) {
  test(`shortcode: ${what} is read in linear time, as the paragraph it is`, () => {
    const { blocks, notices } = underBudget(40, () => readMarkdown(line));
    assert.deepEqual(blocks, [p(line)]);
    assert.deepEqual(notices, []);
  });
}

test('shortcode: white space and slashes round the name and arguments read as before', () => {
  const md = ['{{<  figure   src="/a b.png"   alt=`A  cat`   / >}}', '', '{{%  gist  spf13   7896402  /%}}'].join('\n');
  const { blocks, notices } = readMarkdown(md);
  assert.deepEqual(blocks, [{ type: 'image', src: '/a b.png', alt: 'A  cat' }, p('{{%  gist  spf13   7896402  /%}}')]);
  assert.deepEqual(notices, [{ code: SHORTCODE_KEPT_AS_TEXT, path: '/blocks/1', line: 3, lines: 1, name: 'gist' }]);
});
