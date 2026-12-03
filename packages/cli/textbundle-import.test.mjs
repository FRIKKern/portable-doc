import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { readTextBundle } from './textbundle-import.js';
import { ENTRY_CAP_MB, zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-textbundle-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = (n) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n, n, n]);
const info = JSON.stringify({ version: 2, type: 'net.daringfireball.markdown', creatorIdentifier: 'net.shinyfrog.bear' });
const note = '# Beach trip\n\nPacked light. #travel\n\n![The beach](assets/a.png)\n\nSee [[Packing list]].\n';
// A bundle's files as [name, data]; written as a folder, or zipped (as Bear does, under its Name.textbundle/ folder).
const FILES = [['text.md', note], ['info.json', info], ['assets/a.png', png(1)], ['assets/b.png', png(2)]];
function bundle(name, files = FILES) {
  const dir = path.join(tmp, name);
  for (const [file, data] of files) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), data);
  }
  return dir;
}
const pack = (name, files = FILES) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, zip(files.map(([n, data]) => ({ name: `Beach trip.textbundle/${n}`, data }))));
  return file;
};
const imported = (input, out) => {
  const r = run(['import', input, '-o', out, '--json']);
  assert.equal(r.status, 0, r.stderr);
  return { report: JSON.parse(r.stdout), doc: JSON.parse(fs.readFileSync(out, 'utf8')) };
};
const flat = (v) => JSON.stringify(v);

test('a .textbundle imports: a.png copied beside -o and its src rewritten, b.png left out with a notice, the creator as meta.generator', () => {
  const out = path.join(tmp, 'folder-out', 'trip.json');
  fs.mkdirSync(path.dirname(out));
  const { report, doc } = imported(bundle('Beach trip.textbundle'), out);
  assert.equal(doc.meta.generator, 'net.shinyfrog.bear');
  assert.equal(doc.blocks.find((b) => b.type === 'image')?.src, './trip-assets/a.png', flat(doc.blocks));
  assert.match(flat(doc.blocks), /Beach trip/);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'folder-out', 'trip-assets', 'a.png')), png(1));
  assert.ok(!fs.existsSync(path.join(tmp, 'folder-out', 'trip-assets', 'b.png')));
  const left = report.notices.find((n) => n.code === 'textbundle_assets_left_out');
  assert.deepEqual([left?.count, left?.files], [1, ['assets/b.png']], flat(report.notices));
});

test('the same note zipped as a .textpack gives the same doc and the same asset', () => {
  const a = imported(bundle('Same.textbundle'), path.join(tmp, 'same-a.json'));
  const b = imported(pack('Same.textpack'), path.join(tmp, 'same-b.json'));
  // Each doc names its own assets folder; past that they are the same.
  assert.equal(flat(b.doc).replaceAll('same-b-assets', 'same-a-assets'), flat(a.doc));
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'same-b-assets', 'a.png')), png(1));
  assert.deepEqual(b.report.notices.map((n) => n.code), a.report.notices.map((n) => n.code));
});

test('an address leaving the bundle reads nothing outside it: ../ paths, encoded ../, an absolute path and a symlink out', () => {
  fs.writeFileSync(path.join(tmp, 'secret.txt'), 'outside');
  const text = '![p](../../etc/passwd)\n\n![q](assets/../../secret.txt)\n\n![r](assets/%2e%2e/%2e%2e/secret.txt)\n\n![s](/etc/passwd)\n\n![t](assets/link.png)\n';
  const dir = bundle('Escape.textbundle', [['text.md', text], ['assets/a.png', png(1)]]);
  let linked = true;
  try {
    fs.symlinkSync(path.join(tmp, 'secret.txt'), path.join(dir, 'assets', 'link.png'));
  } catch {
    linked = false; // no symlinks on this system
  }
  const out = path.join(tmp, 'escape-out', 'escape.json');
  fs.mkdirSync(path.dirname(out));
  const { doc } = imported(dir, out);
  const srcs = doc.blocks.filter((b) => b.type === 'image').map((b) => b.src);
  assert.ok(srcs.every((src) => !String(src).includes('escape-assets')), flat(srcs));
  assert.ok(!fs.existsSync(path.join(tmp, 'escape-out', 'escape-assets')), 'nothing copied');
  if (linked) assert.ok(srcs.includes('./assets/link.png'), flat(srcs));
});

test('a TextPack zip bomb is refused by the zip limits, exit 2, and no doc is written', () => {
  const file = pack('bomb.textpack', [['text.md', note], ['assets/big.png', Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024)]]);
  const r = run(['import', file, '-o', path.join(tmp, 'bomb.json')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, new RegExp(`inflates past ${ENTRY_CAP_MB} MB`));
  assert.ok(!fs.existsSync(path.join(tmp, 'bomb.json')));
});

test('a hostile bundle, thousands of assets and a note of many images, stays within the work meter and under 1 s', () => {
  const many = Array.from({ length: 2000 }, (_, i) => [`assets/x${i}.png`, 'x']);
  const lines = '![i](assets/a.png) [[w]] #t\n\n'.repeat(20_000);
  const dir = bundle('Hostile.textbundle', [['text.md', lines], ['assets/a.png', png(1)], ...many]);
  const got = underBudget(1000, () => readTextBundle(dir, { stem: 'hostile', limits: { budget: 200_000 } }));
  assert.ok(got.notices.some((n) => n.code === 'import_work_spent'), flat(got.notices.map((n) => n.code)));
  assert.ok(got.assets.length <= 1);
});

test('-o is required, and a file with no text.md is refused, exit 2', () => {
  assert.equal(run(['import', bundle('NoOut.textbundle')]).status, 2);
  const r = run(['import', bundle('Empty.textbundle', [['info.json', info]]), '-o', path.join(tmp, 'empty.json')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no text\.md/);
});
