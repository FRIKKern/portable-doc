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

const fuel = 'https://example.com/fuel';
const bad = {
  blocks: [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Tides' }] },
    { type: 'heading', level: 4, content: [{ type: 'text', value: 'Spring tides' }] },
    { type: 'image', src: '/img/harbour.jpg' },
    { type: 'paragraph', content: [{ type: 'link', href: fuel, children: [] }] },
    { type: 'paragraph', content: [] },
  ],
};
const rows = [
  { rule: 'heading-jump', path: '/blocks/1', message: 'h2 is followed by h4; make it h3' },
  { rule: 'image-alt', path: '/blocks/2', message: 'the image has no alt text; say what it shows in alt' },
  { rule: 'link-words', path: '/blocks/3', message: `the link to ${fuel} has no words; give it text that says where it goes` },
  { rule: 'empty-paragraph', path: '/blocks/4', message: 'the paragraph has no words; write some or remove it' },
];
const clean = {
  blocks: [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Tides' }] },
    { type: 'heading', level: 3, content: [{ type: 'text', value: 'Spring tides' }] },
    { type: 'image', src: '/img/harbour.jpg', alt: 'The harbour at dawn' },
    { type: 'paragraph', content: [{ type: 'link', href: fuel, children: [{ type: 'text', value: 'Fuel dock' }] }] },
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Weather' }] },
  ],
};

test('lint gives one line per problem and exits 1', async () => {
  const r = await call(['lint'], JSON.stringify(bad));
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, rows.map((p) => `<stdin>: ${p.rule} at ${p.path}: ${p.message}\n`).join(''));
});

test('lint --json gives { rule, path, message } rows', async () => {
  const r = await call(['lint', '--json'], JSON.stringify(bad));
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), rows);
});

test('lint of a clean doc prints nothing and exits 0; bad JSON exits 2', async () => {
  const ok = await call(['lint'], JSON.stringify(clean));
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout, '');
  const broken = await call(['lint'], '{"blocks": [');
  assert.equal(broken.status, 2);
  assert.match(broken.stderr, /^<stdin>: /);
});

test('lint finds problems in nested blocks and reads a folder', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(clean));
    fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify([{ type: 'callout', content: [{ type: 'text', value: 'Note' }], slots: { body: [{ type: 'image', src: '/img/x.jpg', alt: ' ' }] } }]));
    const r = await call(['lint', dir]);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stdout, `${path.join(dir, 'b.json')}: image-alt at /blocks/0/slots/body/0: the image has no alt text; say what it shows in alt\n`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
