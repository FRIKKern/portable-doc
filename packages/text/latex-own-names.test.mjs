// toLatex reads a code block's lang and a table cell's align only by a name its own tables hold,
// so a lang of constructor or __proto__ is plain verbatim, not [language=function Object() …],
// and an align of constructor is the column's usual l, not a function in the tabular's spec.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toLatex } from './index.js';

const t = (text) => ({ type: 'text', text });
const doc = (blocks) => ({ type: 'doc', blocks });

test('a code lang named like an inherited member names no listings language', () => {
  for (const lang of ['constructor', '__proto__', 'hasOwnProperty', 'toString']) {
    const out = toLatex(doc([{ type: 'code', lang, value: 'x = 1' }]));
    assert.match(out, /\\begin\{verbatim\}\nx = 1\n\\end\{verbatim\}/, lang);
    assert.doesNotMatch(out, /language=/, lang);
  }
  assert.match(toLatex(doc([{ type: 'code', lang: 'Python', value: 'x = 1' }])), /\\begin\{lstlisting\}\[language=Python\]/);
});

test('a cell align named like an inherited member keeps the column usual', () => {
  for (const align of ['constructor', '__proto__', 'toString']) {
    const out = toLatex(doc([{ type: 'table', rows: [[{ content: [t('a')], align }, [t('b')]], [[t('1')], [t('2')]]] }]));
    assert.match(out, /\\begin\{tabular\}\{ll\}/, align);
  }
  const right = toLatex(doc([{ type: 'table', rows: [[{ content: [t('a')], align: 'right' }, [t('b')]]] }]));
  assert.match(right, /\\begin\{tabular\}\{rl\}/);
});
