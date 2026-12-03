// The playground's Check tab: checkTabOf lists the rows MCP check gives for the doc (the same
// packages/mcp/check-core.js, bundled), filterable by check and rule, each with its block's path for a
// click, grouped by top-level section. The tab bundles for the browser with no node: import.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { callTool } from '../packages/mcp/tools.js';
import { bySection, checkTabOf, filterRows, ruleCounts } from './playground/check.js';
import { rangeOfPointer } from './playground/parse.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const text = (value) => [{ type: 'text', value }];
const doc = {
  blocks: [
    { type: 'heading', level: 2, content: text('Tides') },
    { type: 'heading', level: 4, content: text('Spring tides') },
    { type: 'paragraph', content: [{ type: 'link', href: '#nowhere', children: text('See the chart') }] },
    { type: 'heading', level: 2, content: text('Charts') },
    { type: 'paragraph', content: [{ type: 'text', value: 'Also ' }, { type: 'wikilink', target: 'Nowhere', children: text('Nowhere') }] },
  ],
};
const untyped = { blocks: [{ type: 'heading', level: 2, content: text('Tides') }, { content: text('No type') }] };
const mcp = async (value) => (await callTool({}, 'check', { doc: value })).structuredContent;
const plain = ({ check, rule, path: at, message }) => ({ check, rule, path: at, message });

test('the rows for a doc with a heading jump and a #nowhere link are MCP check\'s problems', async () => {
  const found = checkTabOf(doc);
  const reply = await mcp(doc);
  assert.deepEqual(found.rows.map(plain), reply.problems);
  assert.deepEqual(found.counts, reply.counts);
  assert.deepEqual(found.rows.map((r) => `${r.check} ${r.rule} ${r.path}`), ['lint heading-jump /blocks/1', 'links missing /blocks/2', 'links missing /blocks/4']);
});

test('a missing type gives MCP check\'s validate rows, lint and links skipped as it skips them', async () => {
  const found = checkTabOf(untyped);
  const reply = await mcp(untyped);
  assert.ok(found.rows.length > 0 && found.rows.every((r) => r.check === 'validate'));
  assert.deepEqual(found.rows.map(plain), reply.problems);
  assert.deepEqual(found.skipped, reply.skipped);
  for (const row of found.rows) assert.equal(row.target, '/blocks/1', `${row.path} selects the untyped block`);
});

test('filtering by lint leaves the heading jump; by rule, the rule\'s rows', () => {
  const { rows } = checkTabOf(doc);
  assert.deepEqual(filterRows(rows, { check: 'lint' }).map((r) => [r.rule, r.path]), [['heading-jump', '/blocks/1']]);
  assert.deepEqual(filterRows(rows, { rule: 'missing' }).map((r) => r.check), ['links', 'links']);
  assert.deepEqual(ruleCounts(rows), [['heading-jump', 1], ['missing', 2]]);
});

test('the click target is each row\'s block path, and selects that block', () => {
  const { rows } = checkTabOf(doc);
  const json = JSON.stringify(doc, null, 2);
  for (const row of rows) {
    assert.equal(row.target, row.path);
    const range = rangeOfPointer(json, row.target);
    assert.ok(range, row.target);
    assert.deepEqual(JSON.parse(json.slice(range.start, range.end)), doc.blocks[Number(row.target.split('/').at(-1))]);
  }
  // A bare blocks array: the paths of the doc as written.
  assert.deepEqual(checkTabOf(doc.blocks).rows.map((r) => r.target), ['/1', '/2', '/4']);
});

test('rows group by top-level section, in doc order', () => {
  const groups = bySection(checkTabOf(doc).rows);
  assert.deepEqual(groups.map((g) => [g.section, g.rows.map((r) => r.path)]), [['Tides', ['/blocks/1', '/blocks/2']], ['Charts', ['/blocks/4']]]);
});

test('the Check tab bundles for the browser with no node: import', () => {
  const { metafile, outputFiles } = buildSync({
    absWorkingDir: root,
    entryPoints: ['scripts/playground/check-pane.jsx'],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    jsx: 'automatic',
    external: ['react', 'react/jsx-runtime'],
    metafile: true,
    write: false,
    logLevel: 'silent',
  });
  const inputs = Object.keys(metafile.inputs);
  assert.ok(inputs.includes('packages/mcp/check-core.js'), 'MCP check\'s rows are bundled, not copied');
  assert.deepEqual(inputs.filter((file) => file.startsWith('node:') || file.includes('packages/cli/commands/') || file.includes('packages/mcp/tools/')), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
});
