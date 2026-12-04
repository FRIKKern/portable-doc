// A table wider than five columns scrolls sideways in a named, focusable region, its head row held
// at the top and, for a head-column table, its first column held at the left. A narrow table is
// written as before. Reads @portable-doc/react's built dist: the root test run builds it first.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderPortableDocument } from '@portable-doc/react';

const cols = (n, at) => Array.from({ length: n }, (_, c) => `${at}${c + 1}`);
const wide = (extra = {}) => ({ type: 'table', head: cols(10, 'H'), rows: [cols(10, 'a'), cols(10, 'b')], ...extra });
const STICKY_TOP = 'position:sticky;top:0;';

test('a 10-column table renders inside a focusable region with a name and a sticky head row', () => {
  const html = renderPortableDocument([wide()]);
  assert.match(html, /^<div class="bp-table-scroll" role="region" aria-label="Table" tabindex="0" style="overflow:auto;[^"]*"><table role="presentation" class="bp-table">/);
  assert.ok(html.endsWith('</table></div>'), html);
  const heads = [...html.matchAll(/<th class="bp-table__th" style="([^"]*)">/g)].map((m) => m[1]);
  assert.equal(heads.length, 10);
  for (const style of heads) assert.ok(style.startsWith(STICKY_TOP) && !style.includes('left:'), style);
  assert.doesNotMatch(html, /<td[^>]*style=/, 'no head column: the body cells are not pinned');
});

test('the region takes its name from the caption, escaped', () => {
  assert.ok(renderPortableDocument([wide({ caption: ' Fees "2026" ' })]).includes('aria-label="Fees &quot;2026&quot;"'));
});

test('a head-column table gets a sticky first column, its head cell pinned both ways', () => {
  const html = renderPortableDocument([wide({ headCol: true })]);
  const heads = [...html.matchAll(/<th class="bp-table__th" style="([^"]*)">/g)].map((m) => m[1]);
  assert.ok(heads[0].includes('top:0;left:0;'), heads[0]);
  assert.ok(!heads[1].includes('left:'), heads[1]);
  const rows = [...html.matchAll(/<tr>(<td[\s\S]*?)<\/tr>/g)].map((m) => m[1]);
  assert.equal(rows.length, 2);
  for (const row of rows) {
    const cells = [...row.matchAll(/<td class="bp-table__td"( style="([^"]*)")?>/g)];
    assert.ok(cells[0][2]?.startsWith('position:sticky;left:0;'), row);
    assert.ok(cells.slice(1).every((c) => c[1] === undefined), row);
  }
});

test('a 3-column table, and a 5-column one, are written as before: no region, no sticky style', () => {
  for (const n of [3, 5]) {
    const html = renderPortableDocument([{ type: 'table', head: cols(n, 'H'), rows: [cols(n, 'a')], headCol: true }]);
    assert.ok(html.startsWith('<table role="presentation" class="bp-table"><thead>'), html);
    assert.doesNotMatch(html, /role="region"|style=/);
  }
});
