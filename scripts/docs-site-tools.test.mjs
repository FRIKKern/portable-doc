import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { generateDocsSite } from './generate-docs-site.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-tools-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const repo = 'https://github.com/FRIKKern/portable-doc/blob/main/';

test('docs site writes cli and mcp pages with working links', () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const cli = fs.readFileSync(path.join(out, 'cli.html'), 'utf8');
  const mcp = fs.readFileSync(path.join(out, 'mcp.html'), 'utf8');
  for (const [name, html, title] of [['cli.html', cli, 'Command line'], ['mcp.html', mcp, 'MCP server']]) {
    assert.equal(html.match(/<h1[\s>]/g)?.length, 1, `${name} should hold exactly one h1`);
    assert.ok(html.includes(`<h1>${title}</h1>`), `${name}: no ${title} heading`);
    assert.ok(!/\]\(\.\.?\//.test(html), `${name}: raw Markdown link syntax left`);
  }
  for (const file of ['index.html', 'spec.html', 'codes.html', 'cli.html', 'mcp.html']) {
    assert.match(fs.readFileSync(path.join(out, file), 'utf8'), /<nav>.*<a href="cli\.html">Command line<\/a><a href="mcp\.html">MCP server<\/a>/, `${file}: nav misses the tool pages`);
  }
  assert.ok(cli.includes(`href="${repo}packages/validate/CODES.md"`), 'CODES.md link does not point at packages/validate/CODES.md');
  assert.ok(!cli.includes(`href="${repo}validate/CODES.md"`), 'CODES.md link resolved against the repo root');
  assert.ok(mcp.includes(`href="${repo}docs/decisions/0006-mcp.md"`), 'decision link does not point at docs/decisions');
  const readmes = JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json'), 'utf8')).readmes;
  assert.deepEqual(readmes.map((entry) => [entry.page, entry.file]), [['cli.html', 'packages/cli/README.md'], ['mcp.html', 'packages/mcp/README.md']]);
});
