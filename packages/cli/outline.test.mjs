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
    { type: 'paragraph', text: 'The tide turns at noon.' },
    { type: 'section', blocks: [{ type: 'paragraph', text: 'Boats.' }, { type: 'heading', level: 3, text: 'Moorings' }] },
    { type: 'h3', text: 'Fuel' },
  ],
};

test('outline prints every heading, nested ones too, indented by level with its block path', async () => {
  const r = await call(['outline'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, ['  h2 Harbour notes  /blocks/0  id harbour', '    h3 Moorings  /blocks/2/blocks/1', '    h3 Fuel  /blocks/3', ''].join('\n'));
});

test('outline --json lists the same headings', async () => {
  const r = await call(['outline', '--json'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [
    { level: 2, text: 'Harbour notes', path: '/blocks/0', id: 'harbour' },
    { level: 3, text: 'Moorings', path: '/blocks/2/blocks/1', id: null },
    { level: 3, text: 'Fuel', path: '/blocks/3', id: null },
  ]);
});

test('outline of a doc without headings says so and exits 0; bad JSON exits 2', async () => {
  const none = await call(['outline'], JSON.stringify([{ type: 'paragraph', text: 'Only words.' }]));
  assert.equal(none.status, 0);
  assert.equal(none.stdout, '<stdin>: no headings\n');
  const bad = await call(['outline'], '{"blocks": [');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /^<stdin>: /);
  assert.equal(bad.stdout, '');
});
