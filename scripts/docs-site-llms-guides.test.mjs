import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { TOOLS } from '../packages/mcp/tools.js';
import { llmsFull, writeLlms } from './lib/docs-llms.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-llms-guides-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('llms-full.txt joins spec, codes, CLI and MCP in order, the last two under their headings', () => {
  const full = llmsFull({ spec: 'SPEC\n', codes: 'CODES\n', cli: 'CLI\n', mcp: 'MCP\n' });
  assert.equal(full, 'SPEC\n\nCODES\n\n# Command line\n\nCLI\n\n# MCP server\n\nMCP\n');
});

test('writeLlms puts the CLI and MCP READMEs into llms-full.txt, and the manifest sha256 matches its bytes', () => {
  const entries = writeLlms(tmp, [{ type: 'heading', tier: 'element' }]);
  const full = fs.readFileSync(path.join(tmp, 'llms-full.txt'), 'utf8');
  assert.ok(full.includes('portable-doc lint'), 'the CLI README');
  assert.ok(full.indexOf('\n# Command line\n') < full.indexOf('\n# MCP server\n'));
  const mcp = full.slice(full.indexOf('\n# MCP server\n'));
  assert.ok(TOOLS.some(({ name }) => mcp.includes(`\`${name}\``)), 'a tool name from the MCP README');
  const entry = entries.find(({ file }) => file === 'llms-full.txt');
  assert.equal(createHash('sha256').update(fs.readFileSync(path.join(tmp, 'llms-full.txt'))).digest('hex'), entry.sha256);
  assert.match(fs.readFileSync(path.join(tmp, 'llms.txt'), 'utf8'), /\[Full text\]\(llms-full\.txt\): SPEC\.md, CODES\.md, then the CLI and MCP READMEs/);
});
