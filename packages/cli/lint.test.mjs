import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { lint } from './lint-core.js';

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

const tides = 'https://example.com/tides';
const reader = {
  blocks: [
    { type: 'paragraph', content: [{ type: 'link', href: tides, children: [{ type: 'text', value: 'Click here' }] }] },
    { type: 'table', rows: [['Tide', 'Time'], ['High', '06:12'], ['Low', '12:30']] },
    { type: 'image', src: '/img/harbour.jpg', alt: 'a'.repeat(151) },
  ],
};
const readerRows = [
  { rule: 'link-vague', path: '/blocks/0', message: `the link to ${tides} says only "Click here"; give it words that say where it goes` },
  { rule: 'table-head', path: '/blocks/1', message: 'the table has 3 rows and no head row, so screen readers name no columns; give it a head' },
  { rule: 'alt-long', path: '/blocks/2', message: 'the alt text has 151 characters, more than 150; keep what the image shows and put the rest in a caption' },
];

test('a click here link, a table with no head row and alt text over 150 characters give link-vague, table-head and alt-long', async () => {
  const r = await call(['lint', '--json'], JSON.stringify(reader));
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), readerRows);
  const ignored = await call(['lint', '--json', '--ignore', 'link-vague'], JSON.stringify(reader));
  assert.deepEqual(JSON.parse(ignored.stdout), readerRows.slice(1));
  const only = await call(['lint', '--json', '--only', 'table-head,alt-long'], JSON.stringify(reader));
  assert.deepEqual(JSON.parse(only.stdout), readerRows.slice(1));
});

test('link-vague takes the whole words in any case, Norwegian too, nested blocks too; words that say more pass', () => {
  const link = (value) => ({ type: 'paragraph', content: [{ type: 'link', href: tides, children: [{ type: 'text', value }] }] });
  const vague = ['here', 'READ MORE', 'More…', 'this link', 'Link', 'her', 'Les mer', 'trykk  her', '(click here)'];
  assert.deepEqual(lint(vague.map(link)).map((p) => p.rule), vague.map(() => 'link-vague'));
  assert.deepEqual(lint(['here is the tide table', 'Read more about tides', 'Hermit crabs', 'Tide table'].map(link)), []);
  const nested = [{ type: 'callout', content: [{ type: 'text', value: 'Note' }], slots: { body: [link('les mer')] } }];
  assert.deepEqual(lint(nested).map((p) => [p.rule, p.path]), [['link-vague', '/blocks/0/slots/body/0']]);
});

test('table-head passes a table with a head, header, columns or a head first row, and one of a single row', () => {
  const rows = [['Tide', 'Time'], ['High', '06:12']];
  const headed = [
    { type: 'table', head: ['Tide', 'Time'], rows },
    { type: 'table', header: true, rows },
    { type: 'table', columns: [{ text: 'Tide' }, { text: 'Time' }], rows },
    { type: 'table', rows: [{ header: true, cells: ['Tide', 'Time'] }, { cells: ['High', '06:12'] }] },
    { type: 'table', rows: [{ cells: [{ text: 'Tide', header: true }, { text: 'Time', header: true }] }, { cells: ['High', '06:12'] }] },
    { type: 'table', rows: [['High', '06:12']] },
  ];
  assert.deepEqual(lint(headed), []);
  assert.deepEqual(lint([{ type: 'table', header: false, rows }]).map((p) => p.rule), ['table-head']);
});

test('alt-long counts characters, not UTF-16 units, and lets 150 pass', () => {
  const image = (alt) => ({ type: 'image', src: '/img/harbour.jpg', alt });
  assert.deepEqual(lint([image('a'.repeat(150)), image(`  ${'ø'.repeat(150)}  `), image('🌊'.repeat(150))]), []);
  assert.deepEqual(lint([image('🌊'.repeat(151))]).map((p) => p.message), ['the alt text has 151 characters, more than 150; keep what the image shows and put the rest in a caption']);
});
