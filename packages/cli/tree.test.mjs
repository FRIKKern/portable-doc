import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const doc = {
  blocks: [
    { type: 'heading', level: 2, text: 'Harbour notes', id: 'harbour' },
    { type: 'section', blocks: [{ type: 'callout', slots: { body: [{ type: 'paragraph', text: 'The tide turns at noon.' }] } }] },
  ],
};

test('tree prints every block indented by nesting, with type, path, id and text', async () => {
  const r = await call(['tree'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n');
  assert.equal(lines.pop(), '');
  assert.equal(lines.length, 4);
  assert.equal(lines[0], 'heading  /blocks/0  id harbour  Harbour notes');
  assert.match(lines[1], /^section {2}\/blocks\/1 {2}/);
  assert.match(lines[2], /^ {2}callout {2}\/blocks\/1\/blocks\/0 {2}/);
  assert.equal(lines[3], '    paragraph  /blocks/1/blocks/0/slots/body/0  The tide turns at noon.');
});

test('tree --depth 1 prints only the top blocks', async () => {
  const r = await call(['tree', '--depth', '1'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(
    r.stdout.split('\n').filter(Boolean).map((l) => l.split('  ').slice(0, 2).join('  ')),
    ['heading  /blocks/0', 'section  /blocks/1'],
  );
});

test('tree --json gives { type, id, path, depth, text } rows, text clipped to 40', async () => {
  const long = { blocks: [{ type: 'paragraph', text: 'a'.repeat(39) + '😀 and more' }] };
  const r = await call(['tree', '--json'], JSON.stringify(long));
  assert.equal(r.status, 0, r.stderr);
  // The cut backs off before the emoji rather than leave half of it.
  assert.deepEqual(JSON.parse(r.stdout), [{ type: 'paragraph', id: null, path: '/blocks/0', depth: 1, text: `${'a'.repeat(39)}…` }]);
  const rows = JSON.parse((await call(['tree', '--json'], JSON.stringify(doc))).stdout);
  assert.deepEqual(rows.map(({ type, id, path, depth }) => ({ type, id, path, depth })), [
    { type: 'heading', id: 'harbour', path: '/blocks/0', depth: 1 },
    { type: 'section', id: null, path: '/blocks/1', depth: 1 },
    { type: 'callout', id: null, path: '/blocks/1/blocks/0', depth: 2 },
    { type: 'paragraph', id: null, path: '/blocks/1/blocks/0/slots/body/0', depth: 3 },
  ]);
});

test('tree: a bad --depth and bad JSON exit 2; an empty doc says so', async () => {
  for (const depth of ['0', 'two', '1.5']) assert.equal((await call(['tree', '--depth', depth], JSON.stringify(doc))).status, 2, depth);
  const bad = await call(['tree'], '{"blocks": [');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /^<stdin>: /);
  const none = await call(['tree'], '{"blocks": []}');
  assert.equal(none.status, 0);
  assert.equal(none.stdout, '<stdin>: no blocks\n');
});
