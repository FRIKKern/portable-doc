// SPDX-License-Identifier: Apache-2.0
// publish: a folder of docs as a MkDocs or Docusaurus site source, links rewritten, images copied and the nav built.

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

// Three synthetic docs in two subfolders, linking each other, one showing an image.
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-')));
  made.push(dir);
  const put = (name, body) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  put('src/guide/setup.json', {
    title: 'Setup',
    blocks: [
      { id: 'top', type: 'heading', level: 1, content: text('Setup') },
      { id: 'see', type: 'paragraph', content: text('Read the tides', '../harbour/tides.json#high-water') },
      { id: 'note', type: 'callout', tone: 'info', content: text('Bring a rope.') },
      { id: 'map', type: 'image', src: './img/map.png', alt: 'A map' },
    ],
  });
  put('src/guide/img/map.png', png);
  put('src/harbour/tides.json', { title: 'Tides', blocks: [{ id: 'high-water', type: 'heading', level: 2, content: text('High water') }, { id: 'back', type: 'paragraph', content: text('Back to setup', '../guide/setup.json') }] });
  put('src/harbour/berths.json', { title: 'Berths', blocks: [{ id: 'p', type: 'paragraph', content: text('Tie up north; see the tides', './tides.json') }] });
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

test('--to mkdocs writes each page in the mkdocs flavour, links as .md paths, the image copied and nav: by title', async () => {
  const dir = folder();
  fs.mkdirSync(path.join(dir, 'site'));
  fs.writeFileSync(path.join(dir, 'site/mkdocs.yml'), 'site_name: Harbour\ntheme:\n  name: material\nnav:\n  - Old: old.md\n');
  const r = await run(['publish', 'src', '--to', 'mkdocs', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  const setup = read(dir, 'site/docs/guide/setup.md');
  assert.match(setup, /\(\.\.\/harbour\/tides\.md#high-water\)/);
  assert.match(setup, /^!!! note/m);
  assert.match(read(dir, 'site/docs/harbour/tides.md'), /\(\.\.\/guide\/setup\.md\)/);
  assert.match(read(dir, 'site/docs/harbour/berths.md'), /\(\.\/tides\.md\)/);
  assert.ok(fs.readFileSync(path.join(dir, 'site/docs/guide/img/map.png')).equals(png));
  const yml = read(dir, 'site/mkdocs.yml');
  assert.match(yml, /^theme:\n {2}name: material$/m, 'the theme key is kept');
  assert.doesNotMatch(yml, /Old/);
  assert.match(yml, /^nav:\n {2}- "guide":\n {6}- "Setup": "guide\/setup\.md"\n {2}- "harbour":\n {6}- "Berths": "harbour\/berths\.md"\n {6}- "Tides": "harbour\/tides\.md"\n$/m);
});

test('--to docusaurus writes sidebars.js with one category per folder and links by doc id', async () => {
  const dir = folder();
  const r = await run(['publish', 'src', '--to', 'docusaurus', '-o', 'site'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.match(read(dir, 'site/docs/guide/setup.md'), /\(\.\.\/harbour\/tides#high-water\)/);
  assert.match(read(dir, 'site/docs/guide/setup.md'), /^:::note/m);
  assert.match(read(dir, 'site/docs/harbour/berths.md'), /\(\.\/tides\)/);
  const sidebars = read(dir, 'site/sidebars.js');
  const docs = JSON.parse(sidebars.slice(sidebars.indexOf('{'), sidebars.lastIndexOf(';'))).docs;
  assert.deepEqual(docs.map((c) => [c.type, c.label, c.items.map((i) => i.id)]), [['category', 'guide', ['guide/setup']], ['category', 'harbour', ['harbour/berths', 'harbour/tides']]]);
});

test('a second run rewrites its own pages, refuses a hand-edited one without --force, and --dry-run writes nothing', async () => {
  const dir = folder();
  assert.equal((await run(['publish', 'src', '--to', 'mkdocs', '-o', 'site'], dir)).status, 0);
  fs.writeFileSync(path.join(dir, 'src/harbour/berths.json'), JSON.stringify({ title: 'Berths', blocks: [{ id: 'p', type: 'paragraph', content: text('Tie up south.') }] }));
  const again = await run(['publish', 'src', '--to', 'mkdocs', '-o', 'site'], dir);
  assert.equal(again.status, 0, again.stderr);
  assert.match(read(dir, 'site/docs/harbour/berths.md'), /Tie up south/);
  fs.writeFileSync(path.join(dir, 'site/docs/guide/setup.md'), 'hand edit\n');
  const refused = await run(['publish', 'src', '--to', 'mkdocs', '-o', 'site'], dir);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /setup\.md: publish did not write it, or it changed since; not overwritten \(--force overwrites it\)/);
  assert.equal(read(dir, 'site/docs/guide/setup.md'), 'hand edit\n');
  const dry = await run(['publish', 'src', '--to', 'mkdocs', '-o', 'site', '--force', '--dry-run'], dir);
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /would write site\/docs\/guide\/setup\.md\n/);
  assert.equal(read(dir, 'site/docs/guide/setup.md'), 'hand edit\n');
  assert.equal((await run(['publish', 'src', '--to', 'mkdocs', '-o', 'site', '--force'], dir)).status, 0);
  assert.notEqual(read(dir, 'site/docs/guide/setup.md'), 'hand edit\n');
});

test('--to must name a site, and -o is needed', async () => {
  const dir = folder();
  assert.equal((await run(['publish', 'src', '--to', 'nowhere', '-o', 'site'], dir)).status, 2);
  assert.equal((await run(['publish', 'src', '--to', 'mkdocs'], dir)).status, 2);
});
