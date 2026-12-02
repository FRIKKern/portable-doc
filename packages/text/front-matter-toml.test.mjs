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

const TOML = '+++\ntitle = "Setup"\ndate = 2024-05-01T10:00:00Z\ndraft = true\nweight = 10\ntags = ["a", "b"]\n[params]\nx = "y"\n+++\nBody text.\n';
const JSON_NOTE = '{\n  "title": "Setup",\n  "date": "2024-05-01",\n  "draft": true,\n  "tags": ["a", "b"]\n}\nBody text.\n';
const BODY = [{ type: 'paragraph', content: [{ type: 'text', value: 'Body text.' }] }];

test('Hugo +++ TOML front matter is the title and meta, a [params] table as params.x', async () => {
  const { doc, notices } = await importNote(TOML);
  assert.equal(doc.title, 'Setup');
  assert.deepEqual(doc.meta, { date: '2024-05-01T10:00:00Z', draft: true, weight: 10, tags: ['a', 'b'], 'params.x': 'y', frontMatterForm: 'toml' });
  assert.deepEqual(doc.blocks, BODY);
  assert.deepEqual(notices, []);
  assert.equal(readMarkdown(TOML).front.lines, 9);
});

test('TOML reads literal strings, escapes, floats, empty lists and comments', () => {
  const keys = readMarkdown("+++\n# a note\nname = 'C:\\dir' # where\nsay = \"a\\\"b\\u00e9\"\nratio = 0.5\nnone = []\n+++\n").front.keys;
  assert.deepEqual(keys, { name: 'C:\\dir', say: 'a"bé', ratio: 0.5, none: [], frontMatterForm: 'toml' });
});

test('a leading JSON object is front matter the same way', async () => {
  const { doc, notices } = await importNote(JSON_NOTE);
  assert.equal(doc.title, 'Setup');
  assert.deepEqual(doc.meta, { date: '2024-05-01', draft: true, tags: ['a', 'b'], frontMatterForm: 'json' });
  assert.deepEqual(doc.blocks, BODY);
  assert.deepEqual(notices, []);
});

test('a broken TOML line keeps the fallback: keys null, the lines read as Markdown, the notice', async () => {
  const note = '+++\ntitle = Setup\n+++\nBody text.\n';
  assert.deepEqual(readMarkdown(note).front, { lines: 3, keys: null });
  const { doc, notices } = await importNote(note);
  assert.equal(doc.title, undefined);
  assert.match(JSON.stringify(doc.blocks), /title = Setup/);
  assert.equal(notices[0].code, 'front_matter_kept');
  for (const bad of ['+++\ntitle = 3\n+++\n', '+++\na = 1\na = 2\n+++\n', '+++\n[[menu]]\n+++\n', '+++\na = {b = 1}\n+++\n', '+++\nw = 1_000\n+++\n', '+++\ns = """x"""\n+++\n']) {
    assert.equal(readMarkdown(bad).front.keys, null, bad);
  }
});

test('JSON that does not parse or is not flat keeps the fallback; a { that never closes is no front matter', () => {
  assert.equal(readMarkdown('{\n  "title": "A",\n}\nText\n').front.keys, null);
  assert.equal(readMarkdown('{\n  "params": {"x": 1}\n}\nText\n').front.keys, null);
  assert.equal(readMarkdown('{\nText\n').front, undefined);
  assert.equal(readMarkdown('{{< note >}}\nText\n').front, undefined);
});

test('round-trip Markdown writes +++ TOML and JSON back as they came, and reads back to the same doc', async () => {
  for (const note of [TOML, JSON_NOTE]) {
    const { doc } = await importNote(note);
    const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
    assert.deepEqual(lost, []);
    assert.equal(markdown, note);
    assert.deepEqual((await importNote(markdown)).doc, doc);
  }
});

test('the form key is never read from a note, and a form the writer does not know is lost', () => {
  assert.deepEqual(readMarkdown('---\ntitle: A\nfrontMatterForm: toml\n---\n').front.keys, { title: 'A' });
  const { markdown, lost } = toMarkdown({ title: 'A', meta: { frontMatterForm: 'xml' }, blocks: [] }, ROUND_TRIP);
  assert.ok(markdown.startsWith('---\ntitle: A\n---\n'), markdown);
  assert.deepEqual(lost, [{ path: '/meta/frontMatterForm', id: null, type: null, reason: 'front_matter' }]);
});

test('a doc whose meta is only its form writes an empty block of it, which reads back the same', () => {
  for (const [form, block] of [['toml', '+++\n+++\n'], ['json', '{\n}\n']]) {
    const { markdown, lost } = toMarkdown({ meta: { frontMatterForm: form }, blocks: [] }, ROUND_TRIP);
    assert.deepEqual(lost, []);
    assert.ok(markdown.startsWith(block), markdown);
    assert.deepEqual(readMarkdown(markdown).front.keys, { frontMatterForm: form });
  }
});

test('TOML writes a string with a line break escaped and reads it back', () => {
  const doc = { title: 'A "b"', meta: { note: 'one\ntwo', frontMatterForm: 'toml' }, blocks: [] };
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.ok(markdown.startsWith('+++\ntitle = "A \\"b\\""\nnote = "one\\ntwo"\n+++\n'), markdown);
  assert.deepEqual(readMarkdown(markdown).front.keys, { title: 'A "b"', note: 'one\ntwo', frontMatterForm: 'toml' });
});
