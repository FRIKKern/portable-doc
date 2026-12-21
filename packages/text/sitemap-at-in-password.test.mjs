// SPDX-License-Identifier: Apache-2.0
// fromSitemap reads a page address's host after the last @ before the path, so a password that holds an @
// (https://alice:s3c@ret@example.com/a) is no part of the host or of the page's words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromSitemap } from './sitemap-import.js';

const SITEMAP = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://example.com/docs/guide</loc></url>
  <url><loc>https://alice:s3c@ret@example.com/docs/install</loc></url>
</urlset>`;

const words = (v) => (typeof v === 'string' ? v : Array.isArray(v) ? v.map(words).join(' ') : v && typeof v === 'object' ? Object.values(v).map(words).join(' ') : '');

test('a page whose password holds an @ is on its own host, with its path as its words', () => {
  const { doc } = fromSitemap(SITEMAP);
  const all = words(doc.blocks);
  assert.doesNotMatch(all, /On other hosts/);
  const tables = doc.blocks.filter((b) => b.type === 'table' && b.head.length === 5);
  const pageWords = tables.flatMap((tb) => tb.rows.map((r) => r[0][0].children.map((c) => c.value).join('')));
  assert.deepEqual(pageWords.sort(), ['/docs/guide', '/docs/install']);
});

test('a host with no user part still reads in linear time on a long run with no @', () => {
  const loc = `https://${'a'.repeat(200_000)}/x`;
  const { doc } = underBudget(1000, () => fromSitemap(`<urlset><url><loc>${loc}</loc></url></urlset>`));
  assert.ok(doc);
});
