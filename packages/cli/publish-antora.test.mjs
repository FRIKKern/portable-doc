// SPDX-License-Identifier: Apache-2.0
// portable-doc publish --to antora: a folder of docs written as an Antora component.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { MARK } from './commands/publish.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-antora-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const docs = path.join(dir, 'Harbour Docs');
const text = (value, href) => ({ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) });
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const FILES = {
  'start.json': { title: 'Start here', blocks: [{ type: 'paragraph', content: [text('Read '), text('the Mac steps', './guides/install.json#on-a-mac'), text('.')] }] },
  'guides/install.json': { title: 'Install', blocks: [{ type: 'heading', level: 2, text: 'On a Mac' }, { type: 'image', src: './img/map.png', alt: 'Map' }, { type: 'image', src: '../../outside.png', alt: 'Out' }] },
  'guides/img/map.png': PNG,
  'reference/tides.json': { title: 'Tide [table]', blocks: [{ type: 'paragraph', content: [text('Back to the start', '../start.json')] }] },
};
for (const [name, value] of Object.entries(FILES)) {
  fs.mkdirSync(path.dirname(path.join(docs, name)), { recursive: true });
  fs.writeFileSync(path.join(docs, name), Buffer.isBuffer(value) ? value : JSON.stringify(value));
}
fs.writeFileSync(path.join(dir, 'outside.png'), PNG);
const out = path.join(dir, 'site');
const read = (rel) => fs.readFileSync(path.join(out, rel), 'utf8');
const PAGES = ['modules/ROOT/pages/guides/install.adoc', 'modules/ROOT/pages/reference/tides.adoc', 'modules/ROOT/pages/start.adoc'];

test('--dry-run lists every file it would write and writes nothing', async () => {
  const r = await call(['publish', docs, '--to', 'antora', '-o', out, '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  const want = ['modules/ROOT/images/guides/img/map.png', ...PAGES, 'modules/ROOT/nav.adoc', 'antora.yml'];
  assert.deepEqual(r.stdout.trim().split('\n'), want.map((rel) => path.join(out, rel)));
  assert.equal(fs.existsSync(out), false);
});

test('a folder of three docs in two subfolders publishes antora.yml, three pages, the image and a nav of nested xrefs', async () => {
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, 'antora.yml'), '# the harbour site\nname: old\ntitle: Harbour\nnav:\n- other.adoc\nasciidoc:\n  attributes:\n    source-language: json\n');
  const r = await call(['publish', docs, '--to', 'antora', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `${out}: 3 pages, 1 image, nav.adoc and antora.yml\n`);
  assert.match(r.stderr, /guides\/install\.json: image \.\.\/\.\.\/outside\.png is not a file in the folder, left as it is/);
  assert.equal(read('antora.yml'), '# the harbour site\nname: harbour-docs\ntitle: Harbour\nnav:\n- modules/ROOT/nav.adoc\nasciidoc:\n  attributes:\n    source-language: json\nversion: ~\n');
  for (const page of PAGES) assert.ok(read(page).startsWith(`${MARK}\n= `), page);
  assert.deepEqual(fs.readFileSync(path.join(out, 'modules/ROOT/images/guides/img/map.png')), PNG);
  assert.equal(read('modules/ROOT/nav.adoc'), `${MARK}\n* guides\n** xref:guides/install.adoc[Install]\n* reference\n** xref:reference/tides.adoc[Tide [table\\]]\n* xref:start.adoc[Start here]\n`);
  assert.match(read('modules/ROOT/pages/start.adoc'), /^Read xref:guides\/install\.adoc#on-a-mac\[the Mac steps\]\.$/m);
  assert.match(read('modules/ROOT/pages/reference/tides.adoc'), /^xref:start\.adoc\[Back to the start\]$/m);
  const install = read('modules/ROOT/pages/guides/install.adoc');
  assert.match(install, /^\[\[on-a-mac\]\]\n=== On a Mac$/m, 'the heading carries the anchor the xref names');
  assert.match(install, /^image::guides\/img\/map\.png\[Map\]$/m);
  assert.match(install, /^image::\.\.\/\.\.\/outside\.png\[Out\]$/m, 'an image out of the folder keeps its address');
});

test('a second run replaces its own files; a file it did not write stops the run until --force', async () => {
  const again = await call(['publish', docs, '--to', 'antora', '-o', out, '--name', 'harbour', '--version', '2.0']);
  assert.equal(again.status, 0, again.stderr);
  assert.match(read('antora.yml'), /^name: harbour\ntitle: Harbour\n[\s\S]*version: "2\.0"\n$/m);
  fs.writeFileSync(path.join(out, 'modules/ROOT/nav.adoc'), '* xref:mine.adoc[Mine]\n');
  const stopped = await call(['publish', docs, '--to', 'antora', '-o', out]);
  assert.equal(stopped.status, 2);
  assert.match(stopped.stderr, /nav\.adoc: already there, not written by publish \(--force replaces it\); nothing written/);
  assert.match(read('antora.yml'), /version: "2\.0"/, 'nothing was written');
  assert.match((await call(['publish', docs, '--to', 'antora', '-o', out, '--dry-run'])).stdout, /nav\.adoc {2}there, not written by publish: --force replaces it/);
  assert.equal((await call(['publish', docs, '--to', 'antora', '-o', out, '--force'])).status, 0);
  assert.ok(read('modules/ROOT/nav.adoc').startsWith(MARK));
});

test('publish needs --to antora, one folder and -o', async () => {
  for (const args of [[docs, '-o', out], [docs, '--to', 'hugo', '-o', out], [docs, '--to', 'antora'], [path.join(docs, 'start.json'), '--to', 'antora', '-o', out], [docs, '--to', 'antora', '-o', out, '--name', 'a b']]) {
    const r = await call(['publish', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /^portable-doc publish: /);
  }
});
