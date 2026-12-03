import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { importTextBundle } from './textbundle-import.js';
import { zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-textbundle-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const a = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const b = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 4, 5, 6]);
const info = JSON.stringify({ version: 2, type: 'net.daringfireball.markdown', creatorIdentifier: 'net.shinyfrog.bear' });
const note = '---\ntitle: Trip\n---\n\n# Packing\n\nSee [[Checklist]] and #travel.\n\n![Map](assets/a.png)\n';
const files = { 'text.md': note, 'info.json': info, 'assets/a.png': a, 'assets/b.png': b };

function folder(name, entries) {
  const root = path.join(tmp, name);
  for (const [at, data] of Object.entries(entries)) {
    fs.mkdirSync(path.dirname(path.join(root, at)), { recursive: true });
    fs.writeFileSync(path.join(root, at), data);
  }
  return root;
}
const pack = (name, entries) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, zip(Object.entries(entries).map(([n, data]) => ({ name: n, data }))));
  return file;
};
const images = (doc) => JSON.stringify(doc).match(/"src":"[^"]+"/g);

test('a .textbundle: the note as a doc, assets/a.png copied beside -o and its src rewritten, unreferenced b.png noticed', () => {
  const bundle = folder('Trip.textbundle', files);
  const out = path.join(tmp, 'one', 'trip.json');
  fs.mkdirSync(path.dirname(out));
  const r = run(['import', bundle, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'Trip');
  assert.equal(doc.meta.app, 'net.shinyfrog.bear');
  assert.deepEqual(images(doc), ['"src":"./trip-assets/a.png"']);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'one', 'trip-assets', 'a.png')), a);
  assert.equal(fs.existsSync(path.join(tmp, 'one', 'trip-assets', 'b.png')), false);
  const left = JSON.parse(r.stdout).notices.find((n) => n.code === 'textbundle_assets_left_out');
  assert.equal(left?.count, 1);
  assert.match(left.fix, /assets\/b\.png/);
  assert.equal(run(['validate', out]).status, 0);
});

test('the same zipped as a .textpack (under a <name>.textbundle/ folder) gives the same doc', () => {
  const doc = (got) => JSON.stringify(got.doc);
  const fromFolder = importTextBundle(path.join(tmp, 'Trip.textbundle'), { stem: 'trip' });
  const flat = importTextBundle(pack('flat.textpack', files), { stem: 'trip' });
  const nested = importTextBundle(pack('nested.textpack', Object.fromEntries(Object.entries(files).map(([k, v]) => [`Trip.textbundle/${k}`, v]))), { stem: 'trip' });
  assert.equal(doc(flat), doc(fromFolder));
  assert.equal(doc(nested), doc(fromFolder));
  assert.deepEqual(nested.pictures, [{ name: 'trip-assets/a.png', data: a }]);
});

test('an address leaving the bundle, or an asset symlinked out of it, reads nothing outside the bundle', () => {
  const secret = path.join(tmp, 'secret.png');
  fs.writeFileSync(secret, 'secret');
  const bundle = folder('Out.textbundle', { 'text.md': '![x](../../etc/passwd)\n\n[y](../secret.png)\n\n![z](assets/link.png)\n' });
  fs.mkdirSync(path.join(bundle, 'assets'));
  fs.symlinkSync(secret, path.join(bundle, 'assets', 'link.png'));
  const got = importTextBundle(bundle, { stem: 'out' });
  assert.deepEqual(got.pictures, []);
  assert.equal(got.notices.filter((n) => n.code === 'textbundle_outside_not_read').length, 2);
  assert.doesNotMatch(JSON.stringify(got), /secret"/);
  assert.match(images(got.doc).join(), /assets\/link\.png/, 'a symlinked asset is not copied nor rewritten');
  const packed = importTextBundle(pack('out.textpack', { 'text.md': '![x](assets/../../a.png)\n', '../a.png': a, '/etc/a.png': a }), { stem: 'out' });
  assert.deepEqual(packed.pictures, []);
});

test('a TextPack zip bomb is refused by the zip limits, exit 2', () => {
  const file = path.join(tmp, 'bomb.textpack');
  fs.writeFileSync(file, zip([{ name: 'text.md', data: '# Hi\n' }, { name: 'assets/big.png', data: Buffer.alloc(65 * 1024 * 1024) }]));
  const r = run(['import', file, '-o', path.join(tmp, 'bomb.json')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /inflates past 64 MB/);
  assert.equal(fs.existsSync(path.join(tmp, 'bomb.json')), false);
});

test('a hostile pack (thousands of assets, a note naming them all) finishes under 1 s of CPU', () => {
  const entries = { 'text.md': Array.from({ length: 4000 }, (_, i) => `![](assets/${i}.png) [l](../${i})`).join('\n') };
  for (let i = 0; i < 20000; i++) entries[`assets/${i}.png`] = '';
  const file = pack('hostile.textpack', entries);
  const got = underBudget(1000, () => importTextBundle(file, { stem: 'h' }));
  assert.ok(got.doc.blocks.length > 0);
});
