// SPDX-License-Identifier: Apache-2.0
// The limit goldens (goldens/limits, synced from Barkpark's pack) and the ones React does not yet
// write byte for byte. scripts/limit-goldens-react.test.mjs holds React to the rest;
// scripts/style-sites.test.mjs counts only the rest as guards.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const DIR = new URL('../../goldens/limits/', import.meta.url);
export const SHARED_ORIGIN_LIMIT = 'table-spans-sharing-an-origin';

function expectedReactHtml(name, expectedHtml) {
  if (name !== SHARED_ORIGIN_LIMIT) return expectedHtml;
  // The synced golden hides c even though its first span covers only a and b.
  const firstSpan = '<td class="bp-table__td" colspan="2"><span>a</span></td>';
  const visibleCell = '<td class="bp-table__td"><span>c</span></td>';
  const nextCell = '<td class="bp-table__td"><span>d</span></td>';
  assert.ok(expectedHtml.includes(firstSpan + nextCell), 'Remove this correction once the shared-origin golden keeps cell c');
  return expectedHtml.replace(firstSpan + nextCell, firstSpan + visibleCell + nextCell);
}

/** Each limit golden for comparison with React, as [name, golden], by file name. */
export const limitGoldens = () =>
  fs
    .readdirSync(DIR)
    .filter((f) => f.endsWith('.golden.json'))
    .sort()
    .map((f) => {
      const name = f.replace(/\.golden\.json$/, '');
      const golden = JSON.parse(fs.readFileSync(new URL(f, DIR), 'utf8'));
      return [name, { ...golden, expectedHtml: expectedReactHtml(name, golden.expectedHtml) }];
    });

/** Limit goldens React does not yet write, each with why. This list only shrinks. */
export const NOT_YET = {};
export const NOT_YET_MOST = 0;
