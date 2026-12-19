// SPDX-License-Identifier: Apache-2.0
// isoDate writes a year before 1000 in four digits, as ISO 8601 asks, so 02.12.0999 is 0999-12-02, not
// 999-12-02. A year 0 to 99 is that year, not 1900 to 1999 as Date.UTC reads it, so 02.12.0050 is
// 0050-12-02 and 29.02.0004 (a leap year) a real day, where they were all kept as written.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isoDate } from './import-meta.js';
import { fromOrg } from './index.js';

test('a year before 1000 is written in four digits, in every form isoDate reads', () => {
  for (const said of ['02.12.0999', '0999/12/02', '0999.12.02', '<0999-12-02 Wed>', '2 December 0999', 'December 2, 0999']) {
    assert.equal(isoDate(said), '0999-12-02', said);
  }
  assert.equal(isoDate('<0999-12-02 Wed 9:30>'), '0999-12-02T09:30');
});

test('a year 0 to 99 is that year, not 1900 to 1999', () => {
  assert.equal(isoDate('02.12.0050'), '0050-12-02');
  assert.equal(isoDate('01.01.0000'), '0000-01-01');
  assert.equal(isoDate('29.02.0004'), '0004-02-29');
  // 1900 was no leap year, but 4 was, and 100 was not.
  assert.equal(isoDate('29.02.0100'), '29.02.0100');
  assert.equal(isoDate('31.04.0050'), '31.04.0050');
});

test('a later year reads as before', () => {
  assert.equal(isoDate('02.12.2026'), '2026-12-02');
  assert.equal(isoDate('29.02.2024'), '2024-02-29');
  assert.equal(isoDate('29.02.1900'), '29.02.1900');
  assert.equal(isoDate('2026-12-02'), '2026-12-02');
});

test('an importer gives an early date as ISO 8601', () => {
  const { doc } = fromOrg(['#+TITLE: Annals', '#+DATE: <0999-12-02 Wed>', '', 'Body.'].join('\n'));
  assert.equal(doc.meta.date, '0999-12-02');
});
