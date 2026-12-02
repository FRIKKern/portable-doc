import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from '../cli/index.js';
import { readMarkdown, toMarkdown } from './index.js';

const ROUND_TRIP = { mode: 'round-trip' };

async function importNote(markdown) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => markdown, stdinIsTTY: false };
  r.status = await main(['import', '--json'], io);
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

const toml = '+++\ntitle = "Setup"\ndate = 2024-01-02T10:00:00Z\ndraft = true\ntags = ["a", "b"]\nweight = 10\n[params]\nx = "y"\n+++\nBody text.\n';
const json = '{\n  "title": "Setup",\n  "draft": true,\n  "tags": [\n    "a",\n    "b"\n  ],\n  "weight": 10\n}\nBody text.\n';

test('Hugo +++ TOML front matter gives the title and meta, a [params] table as params.x', async () => {
  const { doc, notices } = await importNote(toml);
  const body = (await importNote('Body text.\n')).doc.blocks;
  assert.equal(doc.title, 'Setup');
  assert.deepEqual(doc.meta, { date: '2024-01-02T10:00:00Z', draft: true, tags: ['a', 'b'], weight: 10, 'params.x': 'y', frontMatterForm: 'toml' });
  assert.deepEqual(doc.blocks, body);
  assert.deepEqual(notices, []);
  assert.equal(readMarkdown(toml).front.lines, 10);
});

test('TOML strings, numbers, comments and dotted tables read as TOML does', () => {
  const note = "+++\n# a comment\ntitle = 'C:\\dir'\nnote = \"tab\\there \\u00e9\" # trailing\nratio = 1.5\nbig = 1_000\nwhen = 1979-05-27\nmixed = [1, 'two', false]\n[params.deep]\nkey = \"v\"\n+++\n";
  assert.deepEqual(readMarkdown(note).front.keys, {
    title: 'C:\\dir',
    note: 'tab\there \u00e9',
    ratio: 1.5,
    big: 1000,
    when: '1979-05-27',
    mixed: [1, 'two', false],
    'params.deep.key': 'v',
    frontMatterForm: 'toml',
  });
});

test('a leading JSON object is front matter the same way', async () => {
  const { doc, notices } = await importNote(json);
  assert.equal(doc.title, 'Setup');
  assert.deepEqual(doc.meta, { draft: true, tags: ['a', 'b'], weight: 10, frontMatterForm: 'json' });
  assert.deepEqual(doc.blocks, (await importNote('Body text.\n')).doc.blocks);
  assert.deepEqual(notices, []);
  assert.equal(readMarkdown(json).front.lines, 9);
  // A leading { that is not JSON, such as a Hugo shortcode, is no front matter.
  assert.equal(readMarkdown('{{< figure src="a.png" >}}\n').front, undefined);
});

test('a broken TOML line or a JSON value that is not flat keeps today\'s fallback and notice', async () => {
  const broken = '+++\ntitle = "Setup"\nthis is not toml\n+++\nText\n';
  assert.deepEqual(readMarkdown(broken).front, { lines: 4, keys: null });
  const { doc, notices } = await importNote(broken);
  assert.equal(doc.title, undefined);
  assert.equal(doc.meta, undefined);
  assert.deepEqual(notices[0], { code: 'front_matter_kept', path: '/blocks/0', line: 1, lines: 4, fix: 'write each key as key: plain text' });
  for (const odd of ['+++\n[[pages]]\nx = 1\n+++\n', '+++\ntitle = 5\n+++\n', '+++\na = 1\na = 2\n+++\n', '+++\na = 0x1f\n+++\n']) assert.equal(readMarkdown(odd).front.keys, null, odd);
  assert.deepEqual(readMarkdown('{\n  "params": { "x": 1 }\n}\nText\n').front, { lines: 3, keys: null });
  assert.deepEqual(readMarkdown('{ "title": null }\n').front, { lines: 1, keys: null });
});

test('the reserved key in the front matter itself is ignored', () => {
  assert.deepEqual(readMarkdown('---\ntitle: T\nfrontMatterForm: toml\n---\n').front.keys, { title: 'T' });
  assert.deepEqual(readMarkdown('{"frontMatterForm": "yaml", "a": "b"}\n').front.keys, { a: 'b', frontMatterForm: 'json' });
});

test('round-trip Markdown writes +++ TOML and JSON back, byte for byte, and reads back the same doc', async () => {
  for (const note of [toml, json]) {
    const { doc } = await importNote(note);
    const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
    assert.deepEqual(lost, []);
    assert.equal(markdown, note);
    assert.deepEqual((await importNote(markdown)).doc, doc);
  }
});

test('round-trip TOML keeps what reads back and lists the rest in lost', async () => {
  const doc = {
    title: 'Quote "and" tab\t',
    meta: { frontMatterForm: 'toml', when: '2024-01-02', text: 'true', n: -2.5, list: ['x, y', 3], bad: { a: 1 }, 'bad key': 'x', 'a.b.c': 'deep', zero: -0 },
    blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Text' }] }],
  };
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost.map((l) => [l.path, l.reason]), ['/meta/bad', '/meta/bad key', '/meta/zero'].map((p) => [p, 'front_matter']));
  assert.ok(markdown.startsWith('+++\ntitle = "Quote \\"and\\" tab\\t"\nwhen = 2024-01-02\ntext = "true"\nn = -2.5\nlist = ["x, y", 3]\n[a.b]\nc = "deep"\n+++\n'), markdown);
  const back = (await importNote(markdown)).doc;
  assert.equal(back.title, doc.title);
  assert.deepEqual(back.meta, { frontMatterForm: 'toml', when: '2024-01-02', text: 'true', n: -2.5, list: ['x, y', 3], 'a.b.c': 'deep' });
  // A form import does not write is lost, and the --- form is written.
  const yaml = toMarkdown({ title: 'T', meta: { frontMatterForm: 'xml' }, blocks: doc.blocks }, ROUND_TRIP);
  assert.deepEqual(yaml.lost.map((l) => l.path), ['/meta/frontMatterForm']);
  assert.ok(yaml.markdown.startsWith('---\ntitle: T\n---\n'), yaml.markdown);
});
