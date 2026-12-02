import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from '../cli/index.js';
import { readMarkdown, toMarkdown } from './index.js';

const ROUND_TRIP = { mode: 'round-trip' };

async function importNote(markdown, args = []) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => markdown, stdinIsTTY: false };
  r.status = await main(['import', ...args], io);
  assert.equal(r.status, 0, r.stderr);
  return { doc: JSON.parse(r.stdout), stderr: r.stderr };
}

const body = 'Body text.\n';
const hugo = `+++
title = "Setup"
date = 2024-05-01T10:00:00Z
draft = true # not yet
weight = 10
tags = ["a", "b"]

[params]
x = 1
+++
${body}`;

const want = { title: 'Setup', date: '2024-05-01T10:00:00Z', draft: true, weight: 10, tags: ['a', 'b'], 'params.x': 1, $frontMatter: 'toml' };

test('+++ TOML front matter reads into the title and meta, a [table] flattened to table.key', async () => {
  const read = readMarkdown(hugo);
  assert.deepEqual(read.front, { lines: 10, keys: want });
  assert.deepEqual(read.blocks, readMarkdown(body).blocks);
  const { doc, stderr } = await importNote(hugo);
  assert.equal(stderr, '');
  assert.equal(doc.title, 'Setup');
  assert.equal(doc.meta.draft, true);
  assert.deepEqual(doc.meta.tags, ['a', 'b']);
  assert.equal(doc.meta['params.x'], 1);
  assert.equal(doc.meta.$frontMatter, 'toml');
});

test('a leading JSON object reads the same, its nested keys flattened', async () => {
  const note = `${JSON.stringify({ title: 'Setup', draft: true, tags: ['a', 'b'], params: { x: 1 } }, null, 2)}\n${body}`;
  const read = readMarkdown(note);
  assert.deepEqual(read.front.keys, { title: 'Setup', draft: true, tags: ['a', 'b'], 'params.x': 1, $frontMatter: 'json' });
  assert.equal(read.front.lines, 11);
  assert.deepEqual(read.blocks, readMarkdown(body).blocks);
  const { doc } = await importNote(note);
  assert.equal(doc.title, 'Setup');
  assert.equal(doc.meta['params.x'], 1);
  // A first { that is not JSON is not front matter at all.
  assert.equal(readMarkdown('{{< note >}}\nHi\n').front, undefined);
});

test('a broken TOML line keeps the +++ block as Markdown, with the front_matter_kept notice', async () => {
  const broken = '+++\ntitle = "Setup"\nthis is not toml\n+++\nText\n';
  assert.deepEqual(readMarkdown(broken).front, { lines: 4, keys: null });
  const { doc } = await importNote(broken);
  assert.equal(doc.title, undefined);
  const { doc: json } = await importNote(broken, ['--json']);
  assert.equal(json.notices[0].code, 'front_matter_kept');
  assert.equal(json.notices[0].lines, 4);
  for (const odd of ['+++\n[[items]]\nx = 1\n+++\n', '+++\nx = { a = 1 }\n+++\n', '+++\nx = 1\nx = 2\n+++\n', '+++\ntitle = 3\n+++\n']) assert.equal(readMarkdown(odd).front.keys, null, odd);
});

test('round-trip Markdown writes +++ TOML and JSON back in their form, byte for byte, and reads back to the same doc', async () => {
  const front = "+++\ntitle = 'Setup'\ndate = '2024-05-01T10:00:00Z'\ndraft = true\nweight = 10\ntags = ['a', 'b']\n[params]\nx = 1\n+++\n";
  const note = front + toMarkdown(readMarkdown(body).blocks, ROUND_TRIP).markdown;
  const { doc } = await importNote(note);
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.equal(markdown, note);
  assert.deepEqual((await importNote(markdown)).doc, doc);
  assert.deepEqual((await importNote(hugo)).doc, doc);

  const json = `${JSON.stringify({ title: 'Setup', draft: true, tags: ['a', 'b'], params: { x: 1 } }, null, 2)}\n${toMarkdown(readMarkdown(body).blocks, ROUND_TRIP).markdown}`;
  const back = (await importNote(json)).doc;
  assert.equal(toMarkdown(back, ROUND_TRIP).markdown, json);

  // A string TOML cannot hold in single quotes is written as a basic string and reads back the same.
  const odd = { title: "it's\nhere", meta: { $frontMatter: 'toml', note: 'tab\there "q"' }, blocks: [] };
  const written = toMarkdown(odd, ROUND_TRIP);
  assert.deepEqual(written.lost, []);
  assert.deepEqual(readMarkdown(written.markdown).front.keys, { title: odd.title, note: odd.meta.note, $frontMatter: 'toml' });
});
