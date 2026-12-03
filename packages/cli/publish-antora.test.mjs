// SPDX-License-Identifier: Apache-2.0
// publish --to antora: a folder of docs as an Antora component, pages, xrefs, images, nav.adoc and antora.yml.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

// Three synthetic docs in two subfolders, one linking another's heading, one showing an image.
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-antora-')));
  made.push(dir);
  const put = (name, body) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  put('src/guide/setup.json', {
    title: 'Setup',
    blocks: [
      { id: 'see', type: 'paragraph', content: text('Read the tides', '../harbour/tides.json#high-water') },
      { id: 'map', type: 'image', src: './img/map.png', alt: 'A map' },
    ],
  });
  put('src/guide/img/map.png', png);
  put('src/harbour/tides.json', { title: 'Tides', blocks: [{ id: 'high-water', type: 'heading', level: 2, content: text('High water') }, { id: 'back', type: 'paragraph', content: text('Back to setup', '../guide/setup.json') }] });
  put('src/harbour/berths.json', { title: 'Berths', blocks: [{ type: 'heading', level: 2, content: text('North quay') }, { id: 'p', type: 'paragraph', content: text('Tie up north.') }] });
  return dir;
}

async function run(args, cwd) {
  const r = { stdout: '', stderr: '' };
  const was = process.cwd();
  process.chdir(cwd);
  try {
    r.status = await main(args, { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
  } finally {
    process.chdir(was);
  }
  return r;
}
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const PAGES = ['modules/ROOT/pages/guide/setup.adoc', 'modules/ROOT/pages/harbour/berths.adoc', 'modules/ROOT/pages/harbour/tides.adoc'];

test('--to antora writes antora.yml, three pages with xrefs, the image under images/ and a nav.adoc of nested xrefs in outline order', async () => {
  const dir = folder();
  fs.mkdirSync(path.join(dir, 'site'));
  fs.writeFileSync(path.join(dir, 'site/antora.yml'), '# the harbour component\nname: old\ntitle: Harbour\nversion: "1.0"\nasciidoc:\n  attributes:\n    experimental: ""\n');
  const r = await run(['publish', 'src', '--to', 'antora', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  for (const page of PAGES) assert.ok(fs.existsSync(path.join(dir, 'site', page)), page);
  const setup = read(dir, 'site/modules/ROOT/pages/guide/setup.adoc');
  assert.match(setup, /xref:harbour\/tides\.adoc#high-water\[Read the tides\]/);
  assert.match(setup, /^image::guide\/img\/map\.png\[A map\]$/m);
  assert.doesNotMatch(setup, /\.publish-/);
  assert.match(read(dir, 'site/modules/ROOT/pages/harbour/tides.adoc'), /xref:guide\/setup\.adoc\[Back to setup\]/);
  assert.match(read(dir, 'site/modules/ROOT/pages/harbour/tides.adoc'), /^\[\[high-water\]\]$/m);
  assert.match(read(dir, 'site/modules/ROOT/pages/harbour/berths.adoc'), /^\[\[north-quay\]\]$/m, 'a heading with no id gets its anchor');
  assert.ok(fs.readFileSync(path.join(dir, 'site/modules/ROOT/images/guide/img/map.png')).equals(png));
  assert.equal(read(dir, 'site/modules/ROOT/nav.adoc'), '* guide\n** xref:guide/setup.adoc[Setup]\n* harbour\n** xref:harbour/berths.adoc[Berths]\n** xref:harbour/tides.adoc[Tides]\n');
  assert.equal(read(dir, 'site/antora.yml'), '# the harbour component\nname: src\ntitle: Harbour\nversion: ~\nasciidoc:\n  attributes:\n    experimental: ""\nnav:\n- modules/ROOT/nav.adoc\n');
  assert.match(r.stderr, /3 pages, 1 image, nav\.adoc and antora\.yml written for antora/);
});

test('--name and --version set them in a new antora.yml; a nav.adoc it did not write stops the run until --force', async () => {
  const dir = folder();
  assert.equal((await run(['publish', 'src', '--to', 'antora', '-o', 'site', '--name', 'harbour', '--version', '2.0'], dir)).status, 0);
  assert.equal(read(dir, 'site/antora.yml'), 'name: harbour\nversion: "2.0"\nnav:\n- modules/ROOT/nav.adoc\n');
  fs.writeFileSync(path.join(dir, 'site/modules/ROOT/nav.adoc'), '* xref:mine.adoc[Mine]\n');
  const stopped = await run(['publish', 'src', '--to', 'antora', '-o', 'site'], dir);
  assert.equal(stopped.status, 1);
  assert.match(stopped.stderr, /nav\.adoc: publish did not write it/);
  assert.equal(read(dir, 'site/modules/ROOT/nav.adoc'), '* xref:mine.adoc[Mine]\n');
  assert.equal((await run(['publish', 'src', '--to', 'antora', '-o', 'site', '--force'], dir)).status, 0);
  assert.match(read(dir, 'site/modules/ROOT/nav.adoc'), /^\* guide\n/);
});

test('--dry-run lists each file it would write and writes nothing', async () => {
  const dir = folder();
  const r = await run(['publish', 'src', '--to', 'antora', '-o', 'site', '--dry-run'], dir);
  assert.equal(r.status, 0, r.stderr);
  const want = ['modules/ROOT/images/guide/img/map.png', ...PAGES, 'modules/ROOT/nav.adoc', 'antora.yml'];
  assert.equal(r.stdout, want.map((rel) => `would write ${path.join('site', rel)}\n`).join(''));
  assert.equal(fs.existsSync(path.join(dir, 'site')), false);
});

test('--name and --version are for --to antora only', async () => {
  const dir = folder();
  const r = await run(['publish', 'src', '--to', 'mkdocs', '-o', 'site', '--name', 'harbour'], dir);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--name and --version are for --to antora/);
});
