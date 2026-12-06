import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-render-folder-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: tmp, encoding: 'utf8' });

const doc = (title, words) => JSON.stringify({ title, blocks: [{ type: 'paragraph', content: [{ type: 'text', value: words }] }] });
fs.mkdirSync(path.join(tmp, 'content', 'guides', 'setup'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'content', 'intro.json'), doc('Intro', 'Start here.'));
fs.writeFileSync(path.join(tmp, 'content', 'guides', 'setup', 'install.json'), doc('Install', 'Run the installer.'));
fs.writeFileSync(path.join(tmp, 'content', 'guides', 'broken.json'), JSON.stringify({ title: 'Broken', blocks: [{ type: 'nope' }] }));

test('render of a folder writes one file per doc', () => {
  const r = run(['render', 'content', '-o', 'out', '--format', 'markdown']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(fs.readFileSync(path.join(tmp, 'out', 'intro.md'), 'utf8'), /Start here\./);
  assert.match(fs.readFileSync(path.join(tmp, 'out', 'guides', 'setup', 'install.md'), 'utf8'), /Run the installer\./);
  assert.equal(fs.existsSync(path.join(tmp, 'out', 'guides', 'broken.md')), false);
  assert.match(r.stderr, /broken\.json: not rendered, the doc is invalid/);
  assert.deepEqual(r.stdout.trim().split('\n').sort(), [`wrote ${path.join('out', 'guides', 'setup', 'install.md')}`, `wrote ${path.join('out', 'intro.md')}`]);

  const none = run(['render', 'content']);
  assert.equal(none.status, 2, none.stderr);
  assert.match(none.stderr, /needs -o naming the folder/);
  const inside = run(['render', 'content', '-o', path.join('content', 'site')]);
  assert.equal(inside.status, 2, inside.stderr);
  assert.match(inside.stderr, /outside the folder rendered/);
  assert.equal(fs.existsSync(path.join(tmp, 'content', 'site')), false);
});

test('render of a folder with --force renders an invalid doc too, as text', () => {
  const r = run(['render', 'content', '-o', 'text', '--format', 'text', '--force']);
  assert.equal(r.status, 0, r.stderr);
  for (const file of ['intro.txt', path.join('guides', 'setup', 'install.txt'), path.join('guides', 'broken.txt')]) assert.ok(fs.existsSync(path.join(tmp, 'text', file)), file);
});
