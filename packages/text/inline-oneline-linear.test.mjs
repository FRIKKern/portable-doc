import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { renderInline } from './inline.js';

const t = (value) => [{ type: 'text', value }];
const RUN = ' '.repeat(60_000);

// What the one-line join wrote before it matched whole runs: each white-space run holding a break
// became one space, or one break with `breaks`. The run form must write the same.
const old = (s, breaks) => s.trim().replace(/\s*\n\s*/g, breaks ? '\n' : ' ');

test('one-line text holding a long run of spaces is joined in linear time', () => {
  for (const md of [false, true]) {
    for (const breaks of [false, true]) {
      const out = underBudget(100, () => renderInline(t(`a${RUN}b`), md, { oneLine: true, breaks }));
      assert.equal(out, `a${RUN}b`, `md ${md}, breaks ${breaks}`);
    }
  }
});

test('a long run of spaces around a break is still one space, or one break', () => {
  const text = `a${RUN}\n${RUN}b${RUN}c`;
  assert.equal(underBudget(100, () => renderInline(t(text), false, { oneLine: true })), `a b${RUN}c`);
  assert.equal(underBudget(100, () => renderInline(t(text), false, { oneLine: true, breaks: true })), `a\nb${RUN}c`);
});

test('one-line joins write what /\\s*\\n\\s*/ wrote, \\r, U+0085, U+00A0 and U+2028 included', () => {
  const cases = [
    ' a \t\n  b   c\n\nd ',
    'a \r\n b',
    'a\r\rb',
    'a\u0085\nb\u0085c',
    'a\u00a0\n\u00a0b\u00a0c',
    'a\u2028b\u2028\nc',
    'a\v\f\n\u3000\ufeffb',
    '\n\n a \n',
    'a  \t b',
  ];
  for (const text of cases) {
    for (const breaks of [false, true]) {
      // emit's own output, before the join, is the text with \r\n and \r read as \n.
      const want = old(text.replace(/\r\n?/g, '\n'), breaks);
      assert.equal(renderInline(t(text), false, { oneLine: true, breaks }), want, JSON.stringify(text));
    }
  }
});
