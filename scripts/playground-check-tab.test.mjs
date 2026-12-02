// The playground's Check tab: one list of validate, lint and the doc's own link problems, the rows the
// MCP check tool gives (the same checkRows, bundled), with the path a click selects, chips that filter
// by check and rule, and the top-level section each sits in.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { callTool } from '../packages/mcp/tools.js';
import { bundlePlayground } from './playground/build.mjs';
import { checkOf, filterRows, groupRows, rulesOf } from './playground/check.js';
import { MAX_DOC_BYTES } from './playground/share.js';

const text = (value) => [{ type: 'text', value }];
const blocks = () => [
  { type: 'heading', level: 2, content: text('Tides') },
  { type: 'heading', level: 4, content: text('Spring tides') },
  { type: 'paragraph', content: [{ type: 'link', href: '#nowhere', children: text('See the chart') }] },
];
const mcp = async (doc) => (await callTool({}, 'check', { doc })).structuredContent;
const plain = (rows) => rows.map(({ check, rule, path, message }) => ({ check, rule, path, message }));

test('a heading jump and a #nowhere link give the rows MCP check gives, in one section', async () => {
  const doc = { blocks: blocks() };
  const found = checkOf(doc);
  const reply = await mcp(doc);
  assert.deepEqual(plain(found.rows), reply.problems);
  assert.deepEqual(found.rows.map((r) => `${r.check} ${r.rule}`), ['lint heading-jump', 'links missing']);
  assert.deepEqual(found.skipped, {});
  assert.deepEqual(found.sections, [{ heading: 'Tides', path: '/blocks/0' }]);
  assert.deepEqual(groupRows(found.rows, found.sections).map((g) => [g.heading, g.rows.length]), [['Tides', 2]]);
});

test('a block with no type gives MCP check\'s validate rows, and lint and links skipped as it skips them', async () => {
  const doc = { blocks: [...blocks(), { content: text('No type') }] };
  const found = checkOf(doc);
  const reply = await mcp(doc);
  assert.deepEqual(plain(found.rows), reply.problems);
  assert.ok(found.rows.length > 0 && found.rows.every((r) => r.check === 'validate'));
  assert.deepEqual(found.skipped, reply.skipped);
  assert.deepEqual(Object.keys(found.skipped), ['lint', 'links']);
});

test('filtering by lint leaves the jump; by rule missing, the link', () => {
  const { rows } = checkOf({ blocks: blocks() });
  assert.deepEqual(filterRows(rows, { checks: new Set(['lint']) }).map((r) => r.rule), ['heading-jump']);
  assert.deepEqual(filterRows(rows, { rules: new Set(['missing']) }).map((r) => r.check), ['links']);
  assert.equal(filterRows(rows).length, rows.length, 'no chip picked leaves every row');
  assert.deepEqual(rulesOf(rows), ['heading-jump', 'missing']);
});

test('the click target is each block\'s path, /N in a bare blocks array', () => {
  const { rows } = checkOf({ blocks: blocks() });
  assert.deepEqual(rows.map((r) => r.jump), rows.map((r) => r.path));
  assert.deepEqual(rows.map((r) => r.jump), ['/blocks/1', '/blocks/2']);
  assert.deepEqual(checkOf(blocks()).rows.map((r) => r.jump), ['/1', '/2']);
});

test('a doc over the playground\'s size limit is not checked', () => {
  assert.equal(checkOf({ blocks: blocks() }, MAX_DOC_BYTES + 1), null);
});

test('the check rows import no Node built-in, and the playground bundles them', () => {
  for (const file of ['mcp/check-rows.js', 'cli/shown.js', 'cli/closest.js', 'cli/doc-anchors.js', 'cli/link-list.js', 'cli/wikilinks.js']) {
    const source = fs.readFileSync(new URL(`../packages/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /from\s+['"]node:/, file);
  }
  // A browser build cannot resolve a node: import, so the bundle building at all is the proof.
  const bundle = bundlePlayground().toString('utf8');
  for (const words of ['pg-panel-check', 'the doc does not validate; fix the validate rows first']) assert.ok(bundle.includes(words), words);
});
