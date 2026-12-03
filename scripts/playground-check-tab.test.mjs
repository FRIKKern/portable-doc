// The playground's Check tab: checkTabOf gives the rows MCP check gives for the same doc (validate,
// lint and the doc's own links, from packages/mcp/check-core.js), each with the path of the block a
// click selects and its top-level section; the chips filter by check and rule. The tab bundles for the
// browser with no node: import.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import { callTool } from '../packages/mcp/tools.js';
import { checkTabOf, chipsOf, filterRows, groupRows } from './playground/check.js';
import { rangeOfPointer } from './playground/parse.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const text = (value) => [{ type: 'text', value }];
const doc = {
  blocks: [
    { type: 'paragraph', content: text('The harbour, tide by tide.') },
    { type: 'heading', level: 2, content: text('Tides') },
    { type: 'heading', level: 4, content: text('Spring tides') },
    { type: 'paragraph', content: [{ type: 'link', href: '#nowhere', children: text('See the chart') }] },
  ],
};
const untyped = { blocks: [...doc.blocks, { content: text('No type') }] };
const mcp = async (value) => (await callTool({}, 'check', { doc: value })).structuredContent;
const plain = ({ check, rule, path: at, message }) => ({ check, rule, path: at, message });

test('a heading jump and a #nowhere link give the rows MCP check gives, each in its section', async () => {
  const found = checkTabOf(doc);
  const reply = await mcp(doc);
  assert.deepEqual(found.rows.map(plain), reply.problems.map(plain));
  assert.deepEqual(found.rows.map((r) => `${r.check} ${r.rule} ${r.path}`), ['lint heading-jump /blocks/2', 'links missing /blocks/3']);
  assert.deepEqual(groupRows(found.rows).map((g) => [g.section, g.rows.length]), [['Tides', 2]]);
  const json = JSON.stringify(doc, null, 2);
  for (const row of found.rows) {
    const range = rangeOfPointer(json, row.path);
    assert.ok(range, row.path);
    assert.deepEqual(JSON.parse(json.slice(range.start, range.end)), doc.blocks[Number(row.path.split('/')[2])], `a click on ${row.rule} selects its block`);
  }
});

test('a missing type gives MCP check\'s validate rows and skips lint and links as it does', async () => {
  const found = checkTabOf(untyped);
  const reply = await mcp(untyped);
  assert.ok(reply.problems.length > 0);
  assert.deepEqual(found.rows.map(plain), reply.problems.map(plain));
  assert.ok(found.rows.every((r) => r.check === 'validate' && r.path.startsWith('/blocks/4')));
  assert.deepEqual(found.skipped, reply.skipped);
});

test('the chips count each check and rule, and filtering by lint leaves the jump', () => {
  const { rows } = checkTabOf(doc);
  assert.deepEqual(chipsOf(rows), { checks: [['lint', 1], ['links', 1]], rules: [['heading-jump', 1], ['missing', 1]] });
  assert.deepEqual(filterRows(rows, { checks: ['lint'] }).map((r) => r.rule), ['heading-jump']);
  assert.deepEqual(filterRows(rows, { rules: ['missing'] }).map((r) => r.check), ['links']);
  assert.deepEqual(filterRows(rows, { checks: ['validate'] }), []);
  assert.deepEqual(filterRows(rows), rows);
});

test('the Settings\' lint options apply as MCP check\'s ignore does', async () => {
  const found = checkTabOf(doc, undefined, { skip: new Set(['heading-jump']) });
  const reply = (await callTool({}, 'check', { doc, ignore: ['heading-jump'] })).structuredContent;
  assert.deepEqual(found.rows.map(plain), reply.problems.map(plain));
  assert.deepEqual(found.rows.map((r) => r.rule), ['missing']);
});

test('a bare blocks array gives /N paths; a doc over the cap is not checked', () => {
  assert.deepEqual(checkTabOf(doc.blocks).rows.map((r) => r.path), ['/2', '/3']);
  assert.deepEqual(checkTabOf(doc, 100), { tooBig: true });
  assert.deepEqual(checkTabOf(undefined), { rows: [], skipped: {} });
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
  for (const file of ['packages/mcp/check-core.js', 'packages/cli/wikilinks.js', 'packages/cli/lint-core.js']) assert.ok(inputs.includes(file), `${file} is bundled, not copied`);
  assert.deepEqual(inputs.filter((file) => file.startsWith('node:') || file.includes('packages/cli/commands/') || file.includes('packages/mcp/tools/')), []);
  assert.doesNotMatch(Buffer.from(outputFiles[0].contents).toString('utf8'), /\bfrom\s*["']node:/);
});
