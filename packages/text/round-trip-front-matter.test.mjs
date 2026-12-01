import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from '../cli/index.js';
import { callTool } from '../mcp/tools.js';
import { fromMarkdown, readMarkdown, toMarkdown } from './index.js';

const ROUND_TRIP = { mode: 'round-trip' };

async function importNote(markdown) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => markdown, stdinIsTTY: false };
  r.status = await main(['import'], io);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  return JSON.parse(r.stdout);
}

const blocks = [
  { type: 'heading', level: 2, text: 'Plan' },
  { type: 'paragraph', content: [{ type: 'text', value: 'Ship it.' }] },
];

test('round-trip writes title and meta as front matter', async () => {
  const doc = { title: 'My note', meta: { author: 'Docs team' }, blocks };
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  assert.ok(markdown.startsWith('---\ntitle: My note\nauthor: Docs team\n---\n'), markdown);
  const back = await importNote(markdown);
  assert.equal(back.title, doc.title);
  assert.deepEqual(back.meta, doc.meta);
  assert.deepEqual(back.blocks, (await importNote(toMarkdown(blocks, ROUND_TRIP).markdown)).blocks);
});

test('a value import would not read plain is quoted and comes back the same', async () => {
  const meta = { a: 'yes', b: '12', c: "it's: odd # not a comment", d: ' padded ', e: '', f: '[list]', g: '- dash', h: 'null' };
  const doc = { title: "Don't: panic", meta, blocks };
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(lost, []);
  const back = await importNote(markdown);
  assert.equal(back.title, doc.title);
  assert.deepEqual(back.meta, meta);
});

test('a value front matter cannot hold is left out and listed in lost; the rest still comes back', async () => {
  const doc = { title: 'Kept', meta: { n: { a: 3 }, lines: 'a\nb', title: 'twice', 'bad key': 'x', ok: 'fine' }, blocks };
  const { markdown, lost } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(
    lost.map((l) => [l.path, l.reason, l.id, l.type]),
    ['/meta/n', '/meta/lines', '/meta/title', '/meta/bad key'].map((p) => [p, 'front_matter', null, null]),
  );
  const back = await importNote(markdown);
  assert.equal(back.title, 'Kept');
  assert.deepEqual(back.meta, { ok: 'fine' });
  assert.deepEqual(toMarkdown({ title: 7, meta: 'x', blocks }, ROUND_TRIP).lost.map((l) => l.path), ['/title', '/meta']);
});

test('a doc with no title or meta, and readable mode, write no front matter', () => {
  assert.equal(toMarkdown({ blocks }, ROUND_TRIP).markdown, toMarkdown(blocks, ROUND_TRIP).markdown);
  assert.ok(!toMarkdown({ title: 'T', meta: { a: 'b' }, blocks }).startsWith('---'));
});

test('fromMarkdown and the MCP import_markdown tool read a titled doc\'s round-trip Markdown back as its blocks', async () => {
  const doc = { title: 'T', meta: { author: 'Docs team' }, blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Ship it.' }] }] };
  const { markdown } = toMarkdown(doc, ROUND_TRIP);
  assert.deepEqual(fromMarkdown(markdown), doc.blocks);
  const reply = await callTool({}, 'import_markdown', { markdown });
  assert.deepEqual(reply.structuredContent.doc.blocks, doc.blocks);
  assert.deepEqual(readMarkdown(markdown).front, { lines: 4, keys: { title: 'T', author: 'Docs team' } });
  // Dashes around text that is not key: plain text still read as Markdown, as before.
  assert.deepEqual(fromMarkdown('---\nJust text\n---\n').map((b) => b.type), ['divider', 'heading']);
});
