import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { MAX_VALUE_DEPTH } from '@portable-doc/validate';
import { loadCatalog } from './catalog.js';
import { hasTool } from './prompts.js';
import { readerUrl } from './render.js';
import { readResource } from './resources.js';
import { callTool } from './tools.js';

const doc = { blocks: [] };
const docs = [{ name: 'sample.json', doc }];
const call = (name, args) => callTool({}, name, args);

async function invalid(name, args, message, code = 'bad_argument') {
  await assert.rejects(call(name, args), (error) => {
    assert.equal(error.code, ErrorCode.InvalidParams);
    assert.deepEqual(error.data, { code });
    assert.match(error.message, message);
    return true;
  });
}

test('arguments must be objects with own, declared keys', async () => {
  for (const args of [[], [1], '', 1, false, null]) await invalid('formats', args, /arguments must be an object/);
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    await invalid('validate', { doc, [key]: null }, /takes no argument/);
  }
  await invalid('validate', Object.create({ doc }), /validate needs doc/);
  assert.deepEqual(await call('formats'), await call('formats', {}));
});

test('invalid option values report the argument and a stable code', async () => {
  const value = { toString: null };
  for (const [name, args, field, code] of [
    ['import', { format: value }, /format must be one of/, 'unknown_format'],
    ['convert', { from: value, to: 'text', text: 'sample' }, /from must be one of/],
    ['convert', { from: 'text', to: value, text: 'sample' }, /to must be one of/],
    ['render', { doc, format: 'man', man_section: value }, /man_section must be/],
    ['render', { doc, format: 'markdown', heading_offset: -1 }, /heading_offset must be/],
    ['strings', { action: 'export', doc, to: value }, /to must be a language tag/],
    ['badge', { docs, metric: value }, /metric must be one of/],
    ['cards', { docs, sort: ['title'] }, /sort takes title or order/],
    ['cards', { docs, sort: value }, /sort takes title or order/],
    ['cards', { docs, sort: null }, /sort takes title or order/],
    ['inventory', { docs, columns: [value] }, /columns: no column/],
    ['index', { docs, base_url: value }, /base_url must be/],
    ['digest', { docs, since: value, base_url: 'https://example.com' }, /since must be/],
    ['feed', { docs, base_url: 'https://example.com', format: value }, /format is atom or json/],
  ]) await invalid(name, args, field, code);
  for (const width of [-1, NaN, Infinity, -Infinity]) {
    await invalid('render', { doc, format: 'text', width }, /width must be a whole number/);
    await invalid('cards', { docs, depth: width }, /depth must be a whole number/);
  }
  await invalid('cards', { docs, depth: null }, /depth must be a whole number/);
  await invalid('feed', { docs, base_url: 'https://example.com', limit: Number.MAX_SAFE_INTEGER + 1 }, /limit must be a whole number/);
});

const feedArgs = { docs, base_url: 'https://example.com' };
for (const [name, args, option, message] of [
  ['feed', feedArgs, 'format', /format is atom or json/],
  ['feed', feedArgs, 'ext', /ext is an extension/],
  ['index', { docs }, 'ext', /ext is an extension/],
  ['new', {}, 'template', /template must be a string/],
  ['suggest', { docs }, 'what', /what must be tags, summary or both/],
]) {
  test(`${name} rejects explicit null for ${option}`, async () => {
    await invalid(name, { ...args, [option]: null }, message);
  });
}

test('the argument depth guard covers notebook objects and preserves validator diagnostics', async () => {
  let deep = {};
  for (let i = 0; i <= MAX_VALUE_DEPTH; i++) deep = { sample: deep };
  await invalid('import_notebook', { notebook: deep }, /nest deeper/, 'too_large');
  await invalid('import', { format: 'notebook', text: deep }, /nest deeper/, 'too_large');
  await invalid('convert', { from: 'notebook', to: 'text', text: deep }, /nest deeper/, 'too_large');
  const checked = await call('validate', { doc: { blocks: [deep] } });
  const errors = checked.structuredContent.errors;
  assert.ok(errors.some(({ code }) => code === 'too_deep'));
  const explained = await call('explain', { errors, doc: { blocks: [deep] } });
  assert.deepEqual(explained.structuredContent, JSON.parse(explained.content[0].text));
  assert.deepEqual(explained.structuredContent.explanations.map(({ path }) => path), errors.map(({ path }) => path));
});

test('explain checks pointer escapes and steps while accepting literal slashes and tildes', async () => {
  const error = (pointer) => ({ code: 'too_deep', path: pointer });
  for (const pointer of ['/value~', '/value~2']) await invalid('explain', { errors: [error(pointer)] }, /path must be a JSON pointer/);
  await invalid('explain', { errors: [error('/'.repeat(MAX_VALUE_DEPTH + 1))] }, /path has more than/, 'too_large');
  const pointer = '/a~1b/~0';
  const { structuredContent } = await call('explain', { errors: [error(pointer)] });
  assert.equal(structuredContent.explanations[0].path, pointer);
});

test('catalog examples use literal filenames even when they contain URI delimiters', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'portable-doc-mcp-catalog-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'spec'));
  await fs.mkdir(path.join(root, 'goldens', 'blocks'), { recursive: true });
  await fs.writeFile(path.join(root, 'spec', 'blocks.schema.json'), JSON.stringify({ definitions: { blocks: {}, aliases: {} } }));
  const input = { type: 'divider' };
  await fs.writeFile(path.join(root, 'goldens', 'blocks', 'sample#?%.golden.json'), JSON.stringify({ input }));
  const catalog = loadCatalog(pathToFileURL(root + path.sep));
  assert.equal(catalog.error, undefined);
  assert.deepEqual(catalog.examples.get('sample#?%'), input);
});

test('tool and resource lookup require registered names', () => {
  assert.equal(hasTool('outline'), true);
  for (const name of ['./outline', 'outline\0', { toString: null }]) assert.equal(hasTool(name), false);
  for (const uri of ['portable-doc://blocks/./heading', 'portable-doc://blocks/heading\0', 'portable-doc://blocks/heading%00', { toString: null }]) {
    assert.throws(() => readResource(uri), { code: ErrorCode.InvalidParams });
  }
  assert.equal(readResource('portable-doc://blocks/heading').contents[0].uri, 'portable-doc://blocks/heading');
  assert.match(readerUrl('https://example.com\0').error, /is not a URL/);
});

test('virtual config files refuse null bytes and duplicate normalized paths', async () => {
  await invalid('config', { config: {}, files: { 'sample\0.json': {} } }, /files takes paths/);
  for (const files of [{ 'sample.json': {}, './sample.json': {} }, { './sample.json': {}, 'sample.json': {} }]) {
    await invalid('config', { config: {}, files }, /files gives "sample\.json" more than once/);
  }
});
