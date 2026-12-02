// SPDX-License-Identifier: Apache-2.0
// The MCP page shows a real call and reply for every tool file, computed at build time; each reply
// shown equals a fresh call, and a tool file with no example row fails the build naming it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { generateDocsSite } from './generate-docs-site.mjs';
import { EXAMPLES, MAX_LINE, MAX_LINES, cut, mcpExamplesHtml, replyText } from './lib/docs-mcp-examples.mjs';
import { TOOLS_DIR, TOOL_FILE, callTool } from '../packages/mcp/tools.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-mcp-examples-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const unescape = (html) => html.replaceAll('&quot;', '"').replaceAll('&gt;', '>').replaceAll('&lt;', '<').replaceAll('&amp;', '&');
const names = fs.readdirSync(TOOLS_DIR).filter((file) => TOOL_FILE.test(file)).map((file) => file.slice(0, -'.js'.length)).sort();

test('the MCP page has a call and a reply for every tool file, each reply equal to a fresh call', async () => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const html = fs.readFileSync(path.join(out, 'mcp.html'), 'utf8');
  assert.ok(names.length > 30, `only ${names.length} tool files found`);
  for (const name of names) {
    const part = new RegExp(`<section class="mcp-example" id="example-${name}">([\\s\\S]*?)</section>`).exec(html)?.[1];
    assert.ok(part, `mcp.html: no example for ${name}`);
    const call = /<pre class="source mcp-call"><code>([\s\S]*?)<\/code><\/pre>/.exec(part)?.[1];
    const reply = /<pre class="source mcp-reply"><code>([\s\S]*?)<\/code><\/pre>/.exec(part)?.[1];
    assert.ok(call && reply, `mcp.html: ${name} has no call or no reply`);
    assert.equal(unescape(call), cut(JSON.stringify({ name, arguments: EXAMPLES[name] }, null, 2)), `${name}: the call shown is not its example row`);
    const fresh = await callTool({}, name, structuredClone(EXAMPLES[name]));
    assert.equal(fresh.isError, undefined, `${name}: ${replyText(fresh).slice(0, 200)}`);
    assert.equal(unescape(reply), cut(replyText(fresh)), `${name}: the reply shown is not what a fresh call gives`);
  }
});

test('a reply longer than the limit is cut with a note', () => {
  const long = Array.from({ length: MAX_LINES + 5 }, (_, i) => `line ${i}`).join('\n');
  const shown = cut(long).split('\n');
  assert.equal(shown.length, MAX_LINES + 1);
  assert.equal(shown.at(-1), '… (5 more lines cut)');
  assert.equal(cut('short\nreply'), 'short\nreply');
  assert.equal(cut('x'.repeat(MAX_LINE + 1)), `${'x'.repeat(MAX_LINE)}…\n… (lines cut at ${MAX_LINE} characters)`);
});

test('a tool file with no example row fails the build, naming it', async () => {
  const dir = path.join(tmp, 'tools');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'shout.js'), [
    'export const order = 1;',
    "export const help = 'shout a doc';",
    "export const flow = 'nothing';",
    "export const readme = '| `shout` | `doc` | `{ text }` |';",
    "export const schema = { annotations: {}, description: 'Shout.', inputSchema: { type: 'object', properties: {}, required: [] } };",
    'export const handler = () => ({ content: [{ type: \'text\', text: \'{}\' }] });',
    '',
  ].join('\n'));
  await assert.rejects(mcpExamplesHtml(pathToFileURL(`${dir}/`)), /tools\/shout\.js: no example row/);
});
