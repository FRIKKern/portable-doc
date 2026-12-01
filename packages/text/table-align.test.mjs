import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toMarkdown, toPlainText } from './index.js';

const text = (value) => ({ type: 'text', value });
const head = [[text('Item')], [text('Count')], [text('Change')]];
const rows = [
  [[text('a')], [text('7')], 3],
  [[text('bb')], [text('1,204')], -12],
];

test('num and delta columns are right-aligned: ---: in Markdown, padded on the left in plain text', () => {
  const doc = [{ type: 'table', cols: [{}, { type: 'num' }, { type: 'delta' }], head, rows }];
  assert.equal(toMarkdown(doc), '| Item | Count | Change |\n| --- | ---: | ---: |\n| a | 7 | ▲ 3 |\n| bb | 1,204 | ▼ 12 |\n');
  assert.equal(toPlainText(doc), 'Item  Count  Change\n----  -----  ------\na         7     ▲ 3\nbb    1,204    ▼ 12\n');
});

test('a column typed through columns is right-aligned too; spark and untyped columns stay left', () => {
  const doc = [{ type: 'table', columns: [{ key: 'a', text: 'A', type: 'spark' }, { key: 'b', text: 'Bee', type: 'num' }], rows: [{ a: [1, 2], b: '5' }] }];
  assert.equal(toMarkdown(doc), '| A | Bee |\n| --- | ---: |\n| 1 2 | 5 |\n');
  assert.equal(toPlainText(doc), 'A    Bee\n---  ---\n1 2    5\n');
});

test('a table with no column types is written as before', () => {
  const doc = [{ type: 'table', head, rows: [[[text('a')], [text('7')], [text('x')]]] }];
  assert.equal(toMarkdown(doc), '| Item | Count | Change |\n| --- | --- | --- |\n| a | 7 | x |\n');
  assert.equal(toPlainText(doc), 'Item  Count  Change\n----  -----  ------\na     7      x\n');
});

test('an api-endpoint params table is written as before', () => {
  const doc = [{ type: 'api-endpoint', method: 'get', path: '/x', params: [{ name: 'id', in: 'path', type: 'string', required: true }] }];
  assert.equal(toMarkdown(doc), '`GET /x`\n\n| Name | In | Type | Required |\n| --- | --- | --- | --- |\n| id | path | string | Yes |\n');
  assert.equal(toPlainText(doc), 'GET /x\n\nName  In    Type    Required\n----  ----  ------  --------\nid    path  string  Yes\n');
});
