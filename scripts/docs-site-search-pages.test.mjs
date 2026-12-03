import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { SEARCH_INDEX_BUDGET, searchIndex } from './docs-search.mjs';
import { generateDocsSite } from './generate-docs-site.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-search-pages-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('search.json holds every page the generator writes, finds Formats, Lint rules and MCP words, and stays under its budget', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const raw = fs.readFileSync(path.join(out, 'search.json'), 'utf8');
  const { entries } = JSON.parse(raw);
  const written = fs.readdirSync(out, { recursive: true }).map((file) => String(file).split(path.sep).join('/'))
    .filter((file) => file.endsWith('.html') && !file.startsWith('fixtures/')).sort();
  for (const page of ['formats.html', 'lint-rules.html', 'mcp.html', 'cli.html', 'examples.html']) assert.ok(written.includes(page), `the site has no ${page}`);
  const indexed = new Set(entries.map((entry) => entry.page));
  assert.deepEqual(written.filter((page) => !indexed.has(page)), [], 'pages written but not in search.json');
  assert.ok(Buffer.byteLength(raw) <= SEARCH_INDEX_BUDGET, `search.json is ${Buffer.byteLength(raw)} bytes, over ${SEARCH_INDEX_BUDGET}`);

  const finds = (query, page) => assert.ok(searchIndex(entries, query, 10).some((entry) => entry.page === page), `"${query}" does not find ${page}`);
  finds('asciidoc', 'formats.html');
  finds('table-head', 'lint-rules.html');
  finds('move_section', 'mcp.html');
  assert.equal(searchIndex(entries, 'table-head', 1)[0]?.anchor, 'table-head', 'table-head finds its rule first');

  // A word only an MCP example's call holds is found through the section's code.
  assert.ok(entries.some((entry) => entry.page === 'mcp.html' && entry.anchor.startsWith('example-') && entry.code), 'the MCP examples carry no code words');
  assert.ok(searchIndex(entries, 'north-pier', entries.length).some((entry) => entry.page === 'mcp.html' && entry.anchor.startsWith('example-')), '"north-pier" does not find an MCP example');
});
