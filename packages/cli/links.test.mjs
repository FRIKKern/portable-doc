import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const tides = 'https://example.com/tides';
const doc = {
  blocks: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'See the ' },
        { type: 'text', value: 'tide ', marks: [{ type: 'link', href: tides }] },
        { type: 'text', value: 'tables', marks: [{ type: 'bold' }, { type: 'link', href: tides }] },
        { type: 'text', value: '.' },
      ],
    },
    { type: 'image', src: '/img/harbour.jpg', alt: 'The harbour at dawn' },
    { type: 'callout', slots: { body: [{ type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/fuel', children: [{ type: 'text', value: 'Fuel dock' }] }] }] } },
  ],
};
const rows = [
  { href: tides, text: 'tide tables', path: '/blocks/0' },
  { href: '/img/harbour.jpg', text: 'The harbour at dawn', path: '/blocks/1' },
  { href: 'https://example.com/fuel', text: 'Fuel dock', path: '/blocks/2/slots/body/0' },
];

test('links lists inline, image and nested links with paths', async () => {
  const r = await call(['links'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, rows.map((l) => `${l.href}  ${l.text}  ${l.path}\n`).join(''));
  const json = await call(['links', '--json'], JSON.stringify(doc));
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), rows);
});

test('links of a doc without links says so and exits 0; bad JSON exits 2', async () => {
  const none = await call(['links'], JSON.stringify([{ type: 'paragraph', text: 'Only words.' }]));
  assert.equal(none.status, 0);
  assert.equal(none.stdout, '<stdin>: no links\n');
  const bad = await call(['links'], '{"blocks": [');
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /^<stdin>: /);
  assert.equal(bad.stdout, '');
});

test('links of a folder lists each doc\'s links under its name', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-'));
  const [a, b] = [path.join(dir, 'a.json'), path.join(dir, 'b.json')];
  fs.writeFileSync(a, JSON.stringify(doc));
  fs.writeFileSync(b, JSON.stringify([{ type: 'paragraph', text: 'Only words.' }]));
  const r = await call(['links', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${a}:\n${rows.map((l) => `  ${l.href}  ${l.text}  ${l.path}\n`).join('')}${b}: no links\n`);
  const json = await call(['links', '--json', dir]);
  assert.deepEqual(JSON.parse(json.stdout), [{ file: a, links: rows }, { file: b, links: [] }]);
  fs.rmSync(dir, { recursive: true });
});
