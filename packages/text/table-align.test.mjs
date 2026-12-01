import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';

// Synthetic figures: a name column, a num column and a delta column.
const typed = {
  type: 'table',
  head: ['Item', 'Count', 'Change'],
  cols: [{}, { type: 'num' }, { type: 'delta' }],
  rows: [
    ['alpha', '7', 2],
    ['beta', '1,204', -15],
  ],
};

test('num and delta columns are right-aligned: ---: in Markdown, left padding in plain text', () => {
  assert.equal(
    toMarkdown([typed]),
    '| Item | Count | Change |\n| --- | ---: | ---: |\n| alpha | 7 | ▲ 2 |\n| beta | 1,204 | ▼ 15 |\n',
  );
  assert.equal(
    toPlainText([typed]),
    'Item   Count  Change\n-----  -----  ------\nalpha      7     ▲ 2\nbeta   1,204    ▼ 15\n',
  );
});

test('a table without column types is written left-aligned, as before', () => {
  const plain = { type: 'table', head: ['Item', 'Count'], rows: [['alpha', '7'], ['beta', '1,204']] };
  assert.equal(toMarkdown([plain]), '| Item | Count |\n| --- | --- |\n| alpha | 7 |\n| beta | 1,204 |\n');
  assert.equal(toPlainText([plain]), 'Item   Count\n-----  -----\nalpha  7\nbeta   1,204\n');
});

test('an api-endpoint params table is written left-aligned, as before', () => {
  const endpoint = {
    type: 'api-endpoint',
    method: 'GET',
    path: '/items',
    params: [{ name: 'limit', in: 'query', type: 'integer', required: false }],
  };
  const md = toMarkdown([endpoint]);
  assert.ok(md.includes('| Name | In | Type | Required |\n| --- | --- | --- | --- |\n'), md);
  assert.ok(!md.includes('---:'), md);
  const text = toPlainText([endpoint]);
  assert.ok(/\nName {2,}In {2,}Type {2,}Required\n/.test(text), text);
  assert.ok(/\nlimit {2,}query {2,}integer/.test(text), text);
});
