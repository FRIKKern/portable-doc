// SPDX-License-Identifier: Apache-2.0
// blocks { field } lists the types with a field as `portable-doc types --field <name> --json` does,
// and the format tool gives the text `portable-doc format` writes. Both are held to the CLI itself.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { run as format } from '../cli/commands/format.js';
import { run as types } from '../cli/commands/types.js';
import { callTool } from './tools.js';

/** The CLI command's exit code and stdout, `input` read from stdin. */
async function cli(command, args, input = '') {
  const out = { code: 0, stdout: '', stderr: '' };
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  out.code = await command(args, io);
  return out;
}

const call = async (name, args) => (await callTool({}, name, args)).structuredContent;

const refused = (name, args, pattern) =>
  assert.rejects(callTool({}, name, args), (e) => {
    assert.equal(e.code, ErrorCode.InvalidParams, e.message);
    assert.match(e.message, pattern);
    return true;
  });

test('blocks { field: src } lists image, video and every other type with src, as types --field src --json does', async () => {
  const got = await call('blocks', { field: 'src' });
  const want = await cli(types, ['--field', 'src', '--json']);
  assert.equal(want.code, 0);
  const rows = JSON.parse(want.stdout).map(({ type, field }) => ({ type, json_type: field.type, required: field.required }));
  assert.deepEqual(got, { field: 'src', types: rows });
  const names = got.types.map((t) => t.type);
  for (const type of ['image', 'video']) assert.ok(names.includes(type), `${type} has src`);
  assert.ok(names.length > 2);
});

test('a field no type has is InvalidParams naming the closest; field with type, or not a string, is refused', async () => {
  await refused('blocks', { field: 'srcc' }, /no block type has a field "srcc"; did you mean src\?/);
  assert.equal((await cli(types, ['--field', 'srcc'])).code, 1, 'the CLI exits 1 for it too');
  await refused('blocks', { field: 'zzzzzzzz' }, /no block type has a field "zzzzzzzz"$/);
  await refused('blocks', { field: 'src', type: 'image' }, /field or type, not both/);
  await refused('blocks', { field: 3 }, /field must be a string/);
});

const DOC = {
  blocks: [
    { id: 'p', type: 'paragraph', content: [{ value: 'Pack water.', type: 'text' }] },
    { id: 'c', type: 'callout', slots: { body: [{ id: 'n', type: 'paragraph', content: [{ type: 'text', value: 'Nested.' }] }] } },
  ],
  meta: { lang: 'en' },
  title: 'Harbour',
};

test('format of a doc with id before type gives the text portable-doc format --canonical writes', async () => {
  const input = JSON.stringify(DOC);
  const before = JSON.stringify(DOC);
  const got = await call('format', { doc: DOC });
  assert.equal(got.text, (await cli(format, ['--canonical'], input)).stdout);
  assert.equal(got.changed, true);
  assert.match(got.text, /^\{\n {2}"title": "Harbour",\n {2}"meta"/);
  assert.match(got.text, /\{\n {6}"type": "paragraph",\n {6}"id": "p",/);
  assert.match(got.text, /\{\n {12}"type": "paragraph",\n {12}"id": "n",/, 'nested blocks too');
  assert.match(got.text, /"value": "Pack water\.",\n {10}"type": "text"/, 'inline nodes keep their order');
  assert.equal(JSON.stringify(DOC), before, 'the doc it was given is not reordered');
  assert.deepEqual(JSON.parse(got.text), DOC, 'only key order changes');
});

test('canonical false, indent 4 and indent 0 match format, --indent 4 and compact JSON; a formatted doc is unchanged', async () => {
  const input = JSON.stringify(DOC);
  assert.equal((await call('format', { doc: DOC, canonical: false })).text, (await cli(format, [], input)).stdout);
  assert.equal((await call('format', { doc: DOC, indent: 4 })).text, (await cli(format, ['--canonical', '--indent', '4'], input)).stdout);
  const compact = JSON.parse((await call('format', { doc: DOC, indent: 0 })).text);
  assert.equal((await call('format', { doc: DOC, indent: 0 })).text, `${JSON.stringify(compact)}\n`);
  assert.equal((await call('format', { doc: DOC, canonical: false })).changed, false, 'format leaves its key order');
  const laid = JSON.parse((await call('format', { doc: DOC })).text);
  assert.equal((await call('format', { doc: laid })).changed, false);
  await refused('format', { doc: DOC, indent: 2.5 }, /indent must be a whole number from 0 to 8/);
  await refused('format', { doc: DOC, canonical: 'yes' }, /canonical must be true or false/);
  await refused('format', { doc: 'x' }, /doc must be an object with a blocks array/);
});

test('parity.json pairs types --field with blocks field and format --canonical and --indent with format', () => {
  const table = JSON.parse(fs.readFileSync(new URL('./parity.json', import.meta.url), 'utf8'));
  assert.deepEqual([table.commands.types.tool, table.commands.types.flags['--field']], ['blocks', 'field']);
  assert.deepEqual([table.commands.format.tool, table.commands.format.flags['--canonical'], table.commands.format.flags['--indent']], ['format', 'canonical', 'indent']);
});
