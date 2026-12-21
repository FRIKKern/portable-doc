// SPDX-License-Identifier: Apache-2.0
// fromRedirects hides a secret-named query value in a destination in linear time. Its query pairs were read by
// /([?&])([^=&#]*)=([^&#]*)/g, whose required = sent each ? or & of a long run with no = to scan the rest of
// the run again: a square on a hostile address. The = part is optional now, so the run is passed over once;
// what is hidden and what is kept is as before, a name that runs over a ? included.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromRedirects } from './redirects-import.js';

const RUN = 100_000;
const cell = (doc, col) => doc.blocks.find((b) => b.type === 'table').rows[0][col];
const shown = (nodes) => nodes.map((n) => (n.type === 'link' ? n.children.map((c) => c.value).join('') : n.value)).join('');
const to = (destination) => shown(cell(fromRedirects(`/a  ${destination}  301\n`).doc, 1));

for (const [label, run] of [
  ['?', '?'.repeat(RUN)],
  ['&', '&'.repeat(RUN)],
  ['?k', '?k'.repeat(RUN / 2)],
]) {
  test(`a destination holding a long run of ${label} with no = is read in linear time`, () => {
    for (const dest of [`/b${run}`, `https://example.com/b${run}`]) {
      const { doc, notices } = underBudget(250, () => fromRedirects(`/a  ${dest}  301\n`));
      assert.deepEqual(notices, []);
      assert.equal(shown(cell(doc, 1)), dest);
    }
  });
}

test('a secret-named value after a long run of ? is still hidden, in linear time', () => {
  const dest = `https://example.com/b${'?'.repeat(RUN)}&token=abc&from=us`;
  const out = underBudget(250, () => to(dest));
  assert.equal(out, `https://example.com/b${'?'.repeat(RUN)}&token=(hidden)&from=us`);
});

test('query values are hidden as before: by the name up to the =, a ? in it included', () => {
  assert.equal(to('/b?api_key=abc&from=us'), '/b?api_key=(hidden)&from=us');
  assert.equal(to('/b?TOKEN?x=1&y=2'), '/b?TOKEN?x=(hidden)&y=2');
  assert.equal(to('/b?x?token=1'), '/b?x?token=(hidden)');
  assert.equal(to('/b?token&key=1#secret=2'), '/b?token&key=(hidden)#secret=2');
  assert.equal(to('/b?token=&key'), '/b?token=&key');
  assert.equal(to('/b?a=b?token=c'), '/b?a=b?token=c');
});
