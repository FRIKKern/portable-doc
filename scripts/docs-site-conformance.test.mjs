import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-conformance-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const root = new URL('..', import.meta.url);
const reports = fs.readdirSync(new URL('conformance/', root)).filter((file) => file.endsWith('.json'))
  .map((file) => JSON.parse(fs.readFileSync(new URL(`conformance/${file}`, root), 'utf8')));

test('conformance.html has one row per block type, one column per report, cells from the reports, and the index links to it', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const html = fs.readFileSync(path.join(out, 'conformance.html'), 'utf8');
  const build = JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json'), 'utf8'));
  const start = html.indexOf('<table class="conf conf-grid">');
  assert.notEqual(start, -1, 'no type by renderer table');
  const grid = html.slice(start);

  const columns = [...grid.matchAll(/<th scope="col" data-renderer="([^"]+)">/g)].map((match) => match[1]);
  assert.deepEqual([...columns].sort(), reports.map((report) => report.renderer).sort());
  assert.equal(columns[0], reports.find((report) => report.reference).renderer, 'the reference comes first');

  const rows = [...grid.matchAll(/<tr data-type="([^"]+)">(.*?)<\/tr>/g)];
  assert.deepEqual(rows.map((match) => match[1]), build.blocks.map((block) => block.type));
  for (const [, type, row] of rows) {
    const cells = [...row.matchAll(/<td class="s-([a-z]+)" data-status="([a-z]+)"><a href="blocks\/([^"]+)\.html">([a-z]+)<\/a><\/td>/g)];
    assert.equal(cells.length, columns.length, `${type}: one cell per renderer`);
    const golden = build.blocks.find((block) => block.type === type).golden;
    cells.forEach(([, klass, status, link, text], index) => {
      const report = reports.find((candidate) => candidate.renderer === columns[index]);
      const expected = golden ? report.rows.find((candidate) => candidate.type === type)?.status ?? 'missing' : 'unchecked';
      assert.deepEqual([klass, status, text, link], [expected, expected, expected, type], `${type} × ${report.renderer}`);
    });
  }

  for (const report of reports) {
    const counts = new RegExp(`<tr data-renderer="${report.renderer}">.*?<td class="s-pass" data-status="pass">(\\d+) pass</td>`).exec(html);
    assert.ok(counts, `${report.renderer}: no count on top`);
    const passing = build.blocks.filter((block) => block.golden && report.rows.find((row) => row.type === block.type)?.status === 'pass').length;
    assert.equal(Number(counts[1]), passing, `${report.renderer}: pass count`);
  }

  const index = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.match(index, /<h2 id="blocks">Block types<\/h2>.*<a href="conformance\.html">/s);
});
