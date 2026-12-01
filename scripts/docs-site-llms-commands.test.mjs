import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCommands } from '../packages/cli/registry.js';
import { TOOLS } from '../packages/mcp/tools.js';
import { llmsIndex } from './lib/docs-llms.mjs';

const index = llmsIndex({ pages: [] });
/** The `- ` lines under `## <title>`, up to the next heading. */
const list = (title) => {
  const after = index.split(`\n## ${title}\n\n`)[1];
  assert.ok(after, `llms.txt: no ## ${title}`);
  return after.split('\n## ')[0].split('\n').filter((line) => line.startsWith('- '));
};

test('llms.txt lists every CLI command, in help order, with its synopsis and summary, linking cli.html', async () => {
  const commands = [...(await loadCommands()).values()];
  const lines = list('Command line');
  assert.equal(lines.length, commands.length);
  commands.forEach(({ name, synopsis, summary }, i) => {
    assert.ok(lines[i].startsWith(`- [${name}](cli.html): `), lines[i]);
    assert.ok(lines[i].includes(`portable-doc ${name} ${synopsis}`.trim()), `${name}: no synopsis`);
    assert.ok(lines[i].endsWith(summary), `${name}: no summary`);
  });
});

test('llms.txt lists every MCP tool, in order, with the first sentence of its description, linking mcp.html', () => {
  const lines = list('MCP tools');
  assert.equal(lines.length, TOOLS.length);
  TOOLS.forEach(({ name, description }, i) => {
    const first = description.match(/^[\s\S]*?[.!?](?=\s|$)/)[0];
    assert.equal(lines[i], `- [${name}](mcp.html): ${first}`);
  });
  const validate = lines.find((line) => line.startsWith('- [validate]'));
  assert.equal(validate, '- [validate](mcp.html): Check a PortableDoc against the synced spec.');
  assert.ok(!validate.includes('Returns'), 'a later sentence is left out');
});
