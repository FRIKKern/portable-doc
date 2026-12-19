// SPDX-License-Identifier: Apache-2.0
// fromPod: a no-break space (U+00A0), which toPod writes as itself under =encoding UTF-8, reads back as
// itself, so 10 kg with a no-break space is not 10 kg with a plain one. POD's whitespace is ASCII.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromPod } from './pod-import.js';
import { toPod } from './writers/pod.js';

const NB = ' ';
const t = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const p = (...content) => ({ type: 'paragraph', content });
const first = (pod) => fromPod(pod).doc.blocks[0].content;

test('a no-break space toPod writes reads back as itself', () => {
  const doc = [p(t(`10${NB}kg`))];
  assert.match(toPod(doc), /10 kg/);
  assert.deepEqual(fromPod(toPod(doc)).doc.blocks, doc.map((b) => ({ ...b })));
  // Beside a mark, and inside one.
  assert.deepEqual(first(toPod([p(t('a '), t('b', ['bold']), t(`${NB}c`))])), [t('a '), { type: 'strong', children: [t('b')] }, t(`${NB}c`)]);
  assert.deepEqual(first(toPod([p(t('a '), t(`b${NB}c`, ['italic']), t(' d'))])), [t('a '), { type: 'em', children: [t(`b${NB}c`)] }, t(' d')]);
});

test('a no-break space is never collapsed with spaces or trimmed', () => {
  assert.deepEqual(first(`=pod\n\na ${NB} b\n`), [t(`a ${NB} b`)]);
  assert.deepEqual(first(`=pod\n\n${NB}a${NB}\n`), [t(`${NB}a${NB}`)]);
  assert.deepEqual(first(`=pod\n\nB<${NB}a${NB}> b\n`), [{ type: 'strong', children: [t(`${NB}a${NB}`)] }, t(' b')]);
});

test('C<< >> takes only ASCII space as its padding', () => {
  assert.deepEqual(first(`=pod\n\na C<< ${NB}b${NB} >> c\n`), [t('a '), { type: 'code', value: `${NB}b${NB}` }, t(' c')]);
  // A no-break space right after C<< is no padding: the code is C< with the words after it.
  assert.deepEqual(first(`=pod\n\nC<<${NB}b>>\n`), [{ type: 'code', value: `<${NB}b` }, t('>')]);
});

test('ASCII whitespace still collapses and trims as before', () => {
  assert.deepEqual(first('=pod\n\n  \n\na \t b\nc  \n'), [t('a b c')]);
  assert.deepEqual(first('=pod\n\na C<<  b  >> c\n'), [t('a '), { type: 'code', value: 'b' }, t(' c')]);
  assert.deepEqual(first('=pod\n\n=head1  Title here \n'), [t(`Title${NB}here`)]);
});
