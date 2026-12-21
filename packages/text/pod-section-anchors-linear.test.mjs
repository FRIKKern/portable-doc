// SPDX-License-Identifier: Apache-2.0
// toPod: each heading's anchor (the one a #link names) is found once, not by trying -2, -3, ... again from
// -2 for every heading. Before, many headings with the same words took time squared in their count:
// 20,000 took seconds. The anchors stay the ones heading-anchors.js's anchor() gives.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { toPod } from './writers/pod.js';

const N = 20_000;
const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });

test('pod: many headings with the same words get their anchors in linear time', () => {
  const blocks = [
    ...Array.from({ length: N }, () => ({ type: 'h2', text: 'Same' })),
    // same-2 is taken by the second Same heading, so this one is same-2-2, as anchor() numbers it.
    { type: 'h2', id: 'same-2', text: 'Other' },
    { type: 'paragraph', content: [link('last', `#same-${N}`), { type: 'text', value: ' and ' }, link('other', '#same-2-2')] },
  ];
  const out = underBudget(150, () => toPod(blocks, { body: true }));
  assert.ok(out.endsWith('=head2 Other\n\nL<last|/"Same"> and L<other|/"Other">\n'));
});

test('pod: anchors of alike headings, an id taken by a suffix and a link to each are as before', () => {
  const blocks = [
    { type: 'h2', text: 'Same' },
    { type: 'h2', text: 'Same' },
    { type: 'h2', id: 'same-2', text: 'Other' },
    { type: 'h2', text: 'Same' },
    { type: 'h2', text: '' },
    { type: 'h2', text: 'Section' },
    { type: 'paragraph', content: [link('a', '#same-3'), { type: 'text', value: ' ' }, link('b', '#same-2-2'), { type: 'text', value: ' ' }, link('c', '#section-2')] },
  ];
  const out = toPod(blocks, { body: true });
  assert.ok(out.endsWith('L<a|/"Same"> L<b|/"Other"> L<c|/"Section">\n'), out);
});
