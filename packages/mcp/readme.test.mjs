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

// The import and convert rows name each import format (`format` and `from`, one of …) and convert's each
// render format (`to`). A format is added by its file alone (packages/text/formats/,
// packages/cli/import-formats/, packages/text/writers/, packages/cli/render-formats/), so those lists may
// lag the same way, by whole formats.
const FORMAT_LIST = /(`(?:format|from|to)` \(one of )([a-z0-9-]+(?:, [a-z0-9-]+)*)\)/g;
const IMPORTING = /^\| `(?:import|convert)` \|/;
const lines = (text) => text.split('\n').filter((line) => IMPORTING.test(line));
const formatsListed = (text) => new Set(lines(text).flatMap((line) => [...line.matchAll(FORMAT_LIST)].flatMap((m) => m[2].split(', '))));
/** `text` with the import and convert rows' format lists cut to the formats `known` (a README's, when it lags by whole formats). */
const onlyFormats = (text, known) =>
  text.split('\n').map((line) => (IMPORTING.test(line) ? line.replace(FORMAT_LIST, (_, head, list) => `${head}${list.split(', ').filter((name) => known.has(name)).join(', ')})`) : line)).join('\n');

// A pull request that adds a tool file leaves the README alone (the housekeeping job adds the
// tool on main), so the README may lag by whole tools, never by a changed or a removed one.
test("README.md's tool block is what node packages/mcp/readme.mjs writes, but for tools and import formats added since", () => {
  const names = listed(inside);
  const files = new Set(tools.map((t) => t.name));
  assert.deepEqual(names.filter((n) => !files.has(n)), [], 'the README lists tools with no file in tools/: run node packages/mcp/readme.mjs');
  const written = block(tools.filter((t) => names.includes(t.name)));
  const formats = formatsListed(written);
  assert.deepEqual([...formatsListed(inside)].filter((name) => !formats.has(name)), [], 'the README lists an import format with no format file: run node packages/mcp/readme.mjs');
  assert.equal(inside, onlyFormats(written, formatsListed(inside)), 'stale: run node packages/mcp/readme.mjs');
});

test('a README that lags by a whole import format still passes, and one that lists a format wrongly does not', () => {
  const written = block(tools);
  const lagging = onlyFormats(written, new Set([...formatsListed(written)].filter((name) => name !== 'rst')));
  assert.ok(formatsListed(written).has('rst') && !formatsListed(lagging).has('rst'));
  assert.ok(lines(lagging).every((line) => !line.includes(', rst,')), "convert's `to` list lags the same way");
  assert.equal(onlyFormats(written, formatsListed(lagging)), lagging);
  assert.notEqual(lagging, written);
  const wrong = written.replace('(one of markdown, ', '(one of markdown, nonesuch, ');
  assert.ok(formatsListed(wrong).has('nonesuch') && !formatsListed(written).has('nonesuch'));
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
