// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { FILE, block, listed, parts } from './readme.mjs';
import { TOOLS, helpLines, loadTools } from './tools.js';

const tools = await loadTools();
const inside = parts(fs.readFileSync(FILE, 'utf8')).inside;

// A pull request that adds a tool file leaves the README alone (the housekeeping job adds the
// tool on main), so the README may lag by whole tools, never by a changed or a removed one.
test("README.md's tool block is what node packages/mcp/readme.mjs writes, but for tools added since", () => {
  const names = listed(inside);
  const files = new Set(tools.map((t) => t.name));
  assert.deepEqual(names.filter((n) => !files.has(n)), [], 'the README lists tools with no file in tools/: run node packages/mcp/readme.mjs');
  assert.equal(inside, block(tools.filter((t) => names.includes(t.name))), 'stale: run node packages/mcp/readme.mjs');
});

test('the tools are the files in tools/, in order, as tools/list gives them', () => {
  assert.deepEqual(TOOLS.map((t) => t.name), tools.map((t) => t.name));
  for (const t of TOOLS) assert.deepEqual(Object.keys(t), ['name', 'annotations', 'description', 'inputSchema'], t.name);
  assert.equal(helpLines().length, tools.length);
});

test('a new tool file is listed by its file alone, at its order', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-tools-'));
  try {
    const kit = JSON.stringify(new URL('./tool-kit.js', import.meta.url).href);
    const file = (name, order, extra = '') =>
      `import { DOC, LOCAL, result } from ${kit};\nexport const order = ${order};\nexport const help = 'says ${name}';\nexport const flow = '${name}.js';\n` +
      `export const readme = '| \`${name}\` | \`doc\` | \`{ ${name} }\` |';\nexport const schema = { annotations: LOCAL, description: '${name}', inputSchema: { type: 'object', properties: { doc: DOC }, required: ['doc'], additionalProperties: false } };\n` +
      `export const handler = () => result({ ${name}: true });\n${extra}`;
    fs.writeFileSync(path.join(dir, 'zeta.js'), file('zeta', 5));
    fs.writeFileSync(path.join(dir, 'alpha.js'), file('alpha', 10));
    fs.writeFileSync(path.join(dir, 'beta.js'), file('beta', 10));
    fs.writeFileSync(path.join(dir, '.alpha.js.swp'), 'not a tool');
    fs.writeFileSync(path.join(dir, 'notes.md'), 'not a tool either');
    const got = await loadTools(pathToFileURL(`${dir}${path.sep}`));
    assert.deepEqual(got.map((t) => t.name), ['zeta', 'alpha', 'beta'], 'order first, then the name');
    assert.equal((await got[0].handler({ doc: [] })).structuredContent.zeta, true);
    assert.deepEqual(helpLines(got), ['  zeta             says zeta', '  alpha            says alpha', '  beta             says beta']);
    assert.match(block(got), /^ {24}zeta {7}─► zeta\.js$/m);
    fs.writeFileSync(path.join(dir, 'gamma.js'), "export const order = 1;\nexport const help = 'no handler';");
    await assert.rejects(loadTools(pathToFileURL(`${dir}${path.sep}`)), /tools\/gamma\.js exports no flow/);
    fs.writeFileSync(path.join(dir, 'Set-Link.js'), file('setlink', 1));
    await assert.rejects(loadTools(pathToFileURL(`${dir}${path.sep}`)), /tools\/Set-Link\.js: a tool file is named in lowercase/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
