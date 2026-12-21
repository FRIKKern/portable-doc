// SPDX-License-Identifier: Apache-2.0
// toZim keeps a space at the edge of inline code inside its ''verbatim'', as fromZim reads it: code ' ab'
// between x and y is x'' ab''y, not x''ab''y, which reads back as xaby with the words run together.
// Synthetic snippets.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fromZim } from './zim-import.js';
import { toZim } from './zim.js';

const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const write = (...content) => toZim({ blocks: [{ type: 'paragraph', content }] }, { body: true });
const back = (s) => {
  const out = fromZim(s);
  assert.ok(validate(out.doc).ok);
  return out.doc.blocks[0].content;
};
const flat = (nodes) => nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : flat(n.children ?? []))).join('');

test('code starting or ending with a space keeps the words around it apart', () => {
  for (const [code, want] of [[' ab', 'x aby'], ['ab ', 'xab y'], [' ab ', 'x ab y']]) {
    const out = write(t('x'), t(code, ['code']), t('y'));
    assert.equal(out, `x''${code}''y\n`);
    assert.equal(flat(back(out)), want);
    assert.deepEqual(back(out).find((n) => n.type === 'code'), { type: 'code', value: code });
  }
});

test('a code node with an edge space, and code inside a mark, keep it too', () => {
  const node = write(t('run'), { type: 'code', value: ' npm ci' });
  assert.equal(node, "run'' npm ci''\n");
  assert.equal(flat(back(node)), 'run npm ci');
  const bold = write(t('a'), t('b ', ['bold', 'code']), t('c'));
  assert.equal(bold, "a**''b ''**c\n");
  assert.equal(flat(back(bold)), 'ab c');
});

test('runs of space and line ends inside code still become one space; blank code is still one space', () => {
  assert.equal(write(t('a'), t(' b \n\t c ', ['code']), t('d')), "a'' b c ''d\n");
  assert.equal(write(t('a'), t('   ', ['code']), t('b')), 'a b\n');
  assert.equal(write(t('a'), t('b', ['code']), t('c')), "a''b''c\n");
});
