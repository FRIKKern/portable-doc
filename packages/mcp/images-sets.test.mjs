// SPDX-License-Identifier: Apache-2.0
// MCP images on a list of { name, doc } gives the rows portable-doc images --json prints for a folder holding
// the same docs under those names, each with its doc's name for file and its problems, and names each image
// several docs share with the alts they give it. Nothing is fetched. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from '../cli/index.js';
import { imagesSets } from './images-sets.js';
import { callTool } from './tools.js';

const SIZE = { width: 640, height: 480 };
const image = (src, extra = {}) => ({ type: 'image', src, ...extra });
const LOGO = 'img/logo.png';

// Given out of name order: the reply follows the names, as a folder's files are sorted.
const docs = [
  { name: 'news.json', doc: [image(LOGO, { alt: 'logo.png' })] },
  {
    name: 'about.json',
    doc: { title: 'About', blocks: [image(LOGO, { alt: 'Harbour office logo', ...SIZE }), { type: 'section', blocks: [{ type: 'figure', caption: 'Berth map', child: image('img/map.png', { alt: 'Berth map', ...SIZE }) }] }] },
  },
  {
    name: 'guide/fuel.json',
    doc: { title: 'Fuel', blocks: [{ type: 'paragraph', text: 'The dock opens at six.' }, image(LOGO, { alt: 'Harbour office logo', ...SIZE }), image('https://example.com/tide.png', { alt: '', ...SIZE })] },
  },
];

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-images-sets-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const folder = path.join(tmp, 'notes-set');
for (const d of docs) {
  fs.mkdirSync(path.dirname(path.join(folder, d.name)), { recursive: true });
  fs.writeFileSync(path.join(folder, d.name), JSON.stringify(d.doc));
}

/** images --json on the folder, each row's file made relative to it and named name, as the tool names it. */
async function cli() {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(['images', folder, '--json'], io), 0);
  return JSON.parse(out).map(({ file, ...r }) => ({ name: path.relative(folder, file).split(path.sep).join('/'), ...r }));
}
const invalid = (pattern) => (e) => {
  assert.equal(e.code, ErrorCode.InvalidParams, e.message);
  assert.match(e.message, pattern);
  return true;
};

test('three docs using one logo with two alts give the rows images --json gives for the folder, and one shared entry naming both alts', async () => {
  const real = globalThis.fetch;
  let fetched = 0;
  globalThis.fetch = async () => {
    fetched++;
    throw new Error('no fetch');
  };
  let reply;
  try {
    reply = await callTool({}, 'images', { docs });
  } finally {
    globalThis.fetch = real;
  }
  assert.equal(fetched, 0);
  assert.equal(reply.isError, undefined, reply.content[0].text);
  const { images, shared } = reply.structuredContent;
  assert.deepEqual(
    images.map(({ problems, ...row }) => row),
    await cli(),
  );
  assert.deepEqual(
    images.map((r) => [r.name, r.path, r.src, r.alt, r.problems]),
    [
      ['about.json', '/blocks/0', LOGO, 'Harbour office logo', []],
      ['about.json', '/blocks/1/blocks/0/child', 'img/map.png', 'Berth map', []],
      ['guide/fuel.json', '/blocks/1', LOGO, 'Harbour office logo', []],
      ['guide/fuel.json', '/blocks/2', 'https://example.com/tide.png', '', ['no-alt']],
      ['news.json', '/blocks/0', LOGO, 'logo.png', ['alt-filename', 'no-size']],
    ],
  );
  assert.deepEqual(shared, [{ src: LOGO, names: ['about.json', 'guide/fuel.json', 'news.json'], alts: ['Harbour office logo', 'logo.png'] }]);
});

test('one doc in docs gives its rows with its name and nothing shared; doc alone still gives { images }', async () => {
  const one = (await callTool({}, 'images', { docs: [docs[1]] })).structuredContent;
  assert.deepEqual(one.shared, []);
  assert.deepEqual(one.images.map((r) => r.name), ['about.json', 'about.json']);
  assert.deepEqual(Object.keys((await callTool({}, 'images', { doc: docs[1].doc })).structuredContent), ['images']);
});

test('doc and docs together, neither, a bad entry, a name twice or over 200 docs is InvalidParams', async () => {
  await assert.rejects(callTool({}, 'images', { doc: docs[0].doc, docs }), invalid(/doc and docs cannot be used together/));
  await assert.rejects(callTool({}, 'images', {}), invalid(/images needs doc, or docs/));
  await assert.rejects(callTool({}, 'images', { docs: [] }), invalid(/docs must be an array of 1 to 200/));
  await assert.rejects(callTool({}, 'images', { docs: [{ name: '../up.json', doc: docs[0].doc }] }), invalid(/docs\[0\]\.name must be a relative file name/));
  await assert.rejects(callTool({}, 'images', { docs: [docs[0], docs[0]] }), invalid(/docs\[1\]\.name "news\.json" is already the name/));
  await assert.rejects(callTool({}, 'images', { docs: [{ name: 'a.json', doc: 'not a doc' }] }), invalid(/docs\[0\]\.doc/));
  const many = Array.from({ length: 201 }, (_, i) => ({ name: `n${i}.json`, doc: docs[0].doc }));
  await assert.rejects(callTool({}, 'images', { docs: many }), invalid(/docs must be an array of 1 to 200/));
});

test('a src shared keeps each name and alt once, in the order first met, an image with no alt giving ""', () => {
  const set = [
    { name: 'b.json', doc: [image('a.png', { alt: 'x', ...SIZE }), image('a.png', SIZE), image('a.png', { alt: 'x', ...SIZE }), image('c.png', { alt: 'c', ...SIZE })] },
    { name: 'a.json', doc: { blocks: [image('a.png', { alt: 'y', ...SIZE }), image('a.png', { alt: '', ...SIZE }), image('', { alt: 'none', ...SIZE })] } },
  ];
  const { images, shared } = imagesSets(set, {});
  assert.deepEqual(
    images.map((r) => `${r.name} ${r.path} ${r.src} ${JSON.stringify(r.alt)} ${r.problems.join(',')}`),
    ['a.json /blocks/0 a.png "y" ', 'a.json /blocks/1 a.png "" no-alt', 'a.json /blocks/2  "none" unsafe-src', 'b.json /blocks/0 a.png "x" ', 'b.json /blocks/1 a.png "" no-alt', 'b.json /blocks/2 a.png "x" ', 'b.json /blocks/3 c.png "c" '],
  );
  assert.deepEqual(shared, [{ src: 'a.png', names: ['a.json', 'b.json'], alts: ['y', '', 'x'] }]);
});

test('one src under 60,000 alts is read in linear time: each alt is checked against those before it in one step, not a scan', () => {
  const n = 60_000;
  const blocks = Array.from({ length: n }, (_, i) => image('img/logo.png', { alt: `logo ${i}`, ...SIZE }));
  const set = [
    { name: 'big.json', doc: { blocks } },
    { name: 'small.json', doc: [image('img/logo.png', { alt: 'logo 7', ...SIZE }), image('img/logo.png', { alt: 'new', ...SIZE })] },
  ];
  const { images, shared } = underBudget(250, () => imagesSets(set, {}));
  assert.equal(images.length, n + 2);
  assert.deepEqual(images.at(-1), { name: 'small.json', path: '/blocks/1', type: 'image', src: 'img/logo.png', alt: 'new', width: 640, height: 480, problems: [] });
  assert.equal(shared.length, 1);
  assert.deepEqual(Object.keys(shared[0]), ['src', 'names', 'alts']);
  assert.deepEqual(shared[0].names, ['big.json', 'small.json']);
  assert.deepEqual(shared[0].alts, [...Array.from({ length: n }, (_, i) => `logo ${i}`), 'new']);
});
