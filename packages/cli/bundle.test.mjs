// SPDX-License-Identifier: Apache-2.0
// bundle packs a doc and the local files it uses into one deterministic .pdoc.zip, and import unpacks it
// into a folder, checking each entry's sha256 and refusing an entry named outside the folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { sha256 } from './bundle-import.js';
import { main } from './index.js';
import { unzip, zip } from './zip.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-bundle-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const link = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });

let n = 0;
/** A fresh folder: docs/guide.json with two images, a file link, a link to docs/tides.json (with its own image) and one to ../secret.txt. */
function folder() {
  const dir = path.join(root, String(n++));
  const put = (name, data) => (fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }), fs.writeFileSync(path.join(dir, name), data), path.join(dir, name));
  put('secret.txt', 'not for the bundle');
  put('docs/img/map.png', PNG);
  put('docs/img/boat.png', Buffer.concat([PNG, PNG]));
  put('docs/files/tides.csv', 'time,height\n06:00,1.2\n');
  put('docs/more/chart.png', Buffer.concat([PNG, Buffer.from('chart')]));
  put('docs/more/tides.json', JSON.stringify({ title: 'Tides', blocks: [{ type: 'image', src: './chart.png', alt: 'Chart' }, link('Back', '../guide.json')] }));
  const guide = {
    title: 'Guide',
    blocks: [
      { type: 'image', src: './img/map.png', alt: 'Map' },
      { type: 'image', src: 'img/boat.png', alt: 'Boat' },
      { type: 'image', src: 'https://example.com/far.png', alt: 'Far' },
      link('The table', './files/tides.csv'),
      link('Tides', './more/tides.json#high'),
      link('Secret', '../secret.txt'),
      link('Home', '/etc/hosts'),
    ],
  };
  return { dir, guide: put('docs/guide.json', JSON.stringify(guide, null, 2)) };
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const names = (file) => unzip(fs.readFileSync(file)).map((e) => e.name);

test('bundle packs the doc at doc.json, its images and file link at their paths, and a manifest with each sha256', async () => {
  const { dir, guide } = folder();
  const out = path.join(dir, 'guide.pdoc.zip');
  const r = await call(['bundle', guide, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(names(out), ['doc.json', 'files/tides.csv', 'img/boat.png', 'img/map.png', 'manifest.json']);
  const entries = new Map(unzip(fs.readFileSync(out)).map((e) => [e.name, e.data]));
  assert.deepEqual(entries.get('img/map.png'), PNG);
  const manifest = JSON.parse(entries.get('manifest.json').toString('utf8'));
  assert.equal(manifest.doc, 'guide.json');
  assert.deepEqual(manifest.entries.map((e) => e.name), ['doc.json', 'files/tides.csv', 'img/boat.png', 'img/map.png']);
  for (const e of manifest.entries) assert.equal(e.sha256, sha256(entries.get(e.name)), e.name);
  // The linked doc waits for --with-linked; ../secret.txt and /etc/hosts are left out, each named.
  assert.match(r.stderr, /left out \.\/more\/tides\.json#high: a linked doc; --with-linked packs it/);
  assert.match(r.stderr, /left out \.\.\/secret\.txt: it leaves the doc's folder/);
  assert.match(r.stderr, /left out \/etc\/hosts: an absolute address/);
  assert.ok(!fs.readFileSync(out).includes('not for the bundle'));
});

test('--with-linked adds the linked doc and its image; the same files give the same bytes', async () => {
  const { dir, guide } = folder();
  const [a, b] = [path.join(dir, 'a.pdoc.zip'), path.join(dir, 'b.pdoc.zip')];
  assert.equal((await call(['bundle', guide, '-o', a, '--with-linked'])).status, 0);
  assert.deepEqual(names(a), ['doc.json', 'files/tides.csv', 'img/boat.png', 'img/map.png', 'manifest.json', 'more/chart.png', 'more/tides.json']);
  assert.equal((await call(['bundle', guide, '-o', b, '--with-linked'])).status, 0);
  assert.deepEqual(fs.readFileSync(a), fs.readFileSync(b));
  // By default the zip goes beside the doc.
  assert.equal((await call(['bundle', guide])).status, 0);
  assert.ok(fs.existsSync(path.join(dir, 'docs', 'guide.pdoc.zip')));
});

test('import unpacks a bundle into a folder: the doc under its name, valid, and every file at its path', async () => {
  const { dir, guide } = folder();
  const zipped = path.join(dir, 'guide.pdoc.zip');
  assert.equal((await call(['bundle', guide, '-o', zipped, '--with-linked'])).status, 0);
  const out = path.join(dir, 'unpacked');
  const r = await call(['import', zipped, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(path.join(out, 'guide.json'), 'utf8'));
  assert.ok(validate(doc).ok);
  assert.equal(fs.readFileSync(path.join(out, 'guide.json'), 'utf8'), fs.readFileSync(guide, 'utf8'));
  for (const name of ['img/map.png', 'img/boat.png', 'files/tides.csv', 'more/tides.json', 'more/chart.png']) assert.deepEqual(fs.readFileSync(path.join(out, name)), fs.readFileSync(path.join(dir, 'docs', name)), name);
  assert.ok(!fs.existsSync(path.join(out, 'manifest.json')) && !fs.existsSync(path.join(out, 'doc.json')));
});

test('import refuses a tampered entry by its sha256, and an entry named ../x, writing nothing', async () => {
  const { dir, guide } = folder();
  const zipped = path.join(dir, 'guide.pdoc.zip');
  assert.equal((await call(['bundle', guide, '-o', zipped])).status, 0);
  const entries = unzip(fs.readFileSync(zipped));
  const tampered = path.join(dir, 'tampered.pdoc.zip');
  fs.writeFileSync(tampered, zip(entries.map((e) => (e.name === 'img/map.png' ? { name: e.name, data: Buffer.from('swapped') } : e))));
  const bad = await call(['import', tampered, '-o', path.join(dir, 'tampered')]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /img\/map\.png: its sha256 does not match manifest\.json/);
  assert.ok(!fs.existsSync(path.join(dir, 'tampered', 'guide.json')));
  const escaping = path.join(dir, 'escape.pdoc.zip');
  fs.writeFileSync(escaping, zip([...entries, { name: '../x', data: 'out' }]));
  const out = path.join(dir, 'escape', 'in');
  const refused = await call(['import', escaping, '-o', out]);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /refused: the entry \.\.\/x would land outside the folder/);
  assert.ok(!fs.existsSync(path.join(dir, 'escape', 'x')) && !fs.existsSync(out));
});
