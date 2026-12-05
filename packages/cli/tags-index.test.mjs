import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { tagFile, tagPages } from './tag-pages.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const para = (text) => ({ type: 'paragraph', text });
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

// Five synthetic docs with three tags: ops on three, billing on two (one as a #tag node), guide on one.
function folder(config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tags-index-'));
  const dir = path.join(root, 'docs');
  fs.mkdirSync(path.join(dir, 'team'), { recursive: true });
  if (config) fs.writeFileSync(path.join(root, 'portable-doc.json'), JSON.stringify(config));
  const docs = {
    'pager.json': { title: 'Pager rota', meta: { tags: ['ops'], summary: 'Who answers the pager each week.' }, blocks: [para('Long text the summary stands for.')] },
    'deploys.json': { title: 'Deploys', meta: { tags: ['ops', 'guide'] }, blocks: [para('Ship from main after the checks pass.')] },
    'team/invoices.json': { title: 'Invoices', meta: { tags: ['billing', 'ops'] }, blocks: [para('Invoices go out on the first.')] },
    'refunds.json': { title: 'Refunds', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Refunds within a week ' }, { type: 'tag', name: 'billing' }] }] },
    'about.json': { title: 'About', blocks: [para('No tags here.')] },
  };
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  return dir;
}

const linksOf = (doc) => doc.blocks[1].items.map((item) => ({ text: item[0].value, href: item[0].marks[0].href, after: item[1]?.value }));

test('tags --index writes a page per tag and an index with counts, each link resolving under check', async () => {
  const dir = folder();
  const r = await call(['tags', dir, '--index']);
  assert.equal(r.status, 0, r.stderr);
  const tags = path.join(dir, 'tags');
  assert.deepEqual(fs.readdirSync(tags).sort(), ['billing.json', 'guide.json', 'index.json', 'ops.json']);
  const index = read(path.join(tags, 'index.json'));
  assert.equal(index.meta.generated, true);
  assert.deepEqual(linksOf(index), [
    { text: 'billing', href: './billing.json', after: ' (2 docs)' },
    { text: 'guide', href: './guide.json', after: ' (1 doc)' },
    { text: 'ops', href: './ops.json', after: ' (3 docs)' },
  ]);
  const ops = read(path.join(tags, 'ops.json'));
  assert.equal(ops.title, 'ops');
  assert.equal(ops.meta.generated, true);
  // Sorted by title; a doc's meta.summary beside its link, else its first words.
  assert.deepEqual(linksOf(ops), [
    { text: 'Deploys', href: '../deploys.json', after: ': Ship from main after the checks pass.' },
    { text: 'Invoices', href: '../team/invoices.json', after: ': Invoices go out on the first.' },
    { text: 'Pager rota', href: '../pager.json', after: ': Who answers the pager each week.' },
  ]);
  assert.deepEqual(linksOf(read(path.join(tags, 'billing.json'))).map((l) => l.text), ['Invoices', 'Refunds']);
  const check = await call(['check', tags, '--only', 'validate,links']);
  assert.equal(check.status, 0, check.stdout + check.stderr);
});

test('a second run rewrites the same bytes, and does not read its own pages as docs', async () => {
  const dir = folder();
  assert.equal((await call(['tags', dir, '--index'])).status, 0);
  const bytes = (name) => fs.readFileSync(path.join(dir, 'tags', name), 'utf8');
  const first = ['index.json', 'ops.json', 'billing.json', 'guide.json'].map(bytes);
  const again = await call(['tags', dir, '--index']);
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(['index.json', 'ops.json', 'billing.json', 'guide.json'].map(bytes), first);
  assert.equal((await call(['tags', dir, '--json'])).stdout.includes('generated'), false);
});

test('a tag outside lint.tags is skipped with a note; --out picks the folder', async () => {
  const dir = folder({ lint: { tags: ['ops', 'billing'] } });
  const out = path.join(path.dirname(dir), 'site');
  const r = await call(['tags', dir, '--index', '--out', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /guide is not in lint\.tags; no page written for it/);
  assert.deepEqual(fs.readdirSync(path.join(out, 'tags')).sort(), ['billing.json', 'index.json', 'ops.json']);
  assert.equal(linksOf(read(path.join(out, 'tags', 'ops.json')))[0].href, '../../docs/deploys.json');
});

test('a hand-written doc where a tag page goes stops --index, nothing written', async () => {
  const dir = folder();
  const own = path.join(dir, 'tags', 'ops.json');
  fs.mkdirSync(path.dirname(own));
  fs.writeFileSync(own, JSON.stringify({ title: 'Ops notes', meta: { tags: ['ops'] }, blocks: [para('Written by hand.')] }));
  const before = fs.readFileSync(own);
  const r = await call(['tags', dir, '--index']);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /ops\.json: a file that is not a tag page is where --index puts a tag page; nothing written/);
  assert.deepEqual(fs.readFileSync(own), before);
  assert.deepEqual(fs.readdirSync(path.dirname(own)), ['ops.json']);
});

test('a symlink at tags/ or at a page path stops --index, nothing written through it', async (t) => {
  const dir = folder();
  const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'tags-elsewhere-'));
  try {
    fs.symlinkSync(elsewhere, path.join(dir, 'tags'), 'dir');
  } catch {
    return t.skip('no symlinks here');
  }
  const r = await call(['tags', dir, '--index']);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /tags: a symlink is where --index puts the tag pages; nothing written/);
  assert.deepEqual(fs.readdirSync(elsewhere), []);
  fs.unlinkSync(path.join(dir, 'tags'));
  fs.mkdirSync(path.join(dir, 'tags'));
  const target = path.join(elsewhere, 'keep.json');
  fs.writeFileSync(target, '{"title":"Keep","meta":{"generated":true},"blocks":[]}');
  fs.symlinkSync(target, path.join(dir, 'tags', 'index.json'));
  const again = await call(['tags', dir, '--index']);
  assert.equal(again.status, 2, again.stderr);
  assert.match(again.stderr, /index\.json: a symlink is where --index puts a tag page/);
  assert.equal(fs.readFileSync(target, 'utf8'), '{"title":"Keep","meta":{"generated":true},"blocks":[]}');
});

test('tag names become safe file names, a clash numbered', () => {
  assert.equal(tagFile('Ops/On Call'), 'ops-on-call');
  assert.equal(tagFile('../x'), 'x');
  assert.equal(tagFile('!!'), 'tag');
  // Tags in code-unit order (Ops before index before ops); index.json is the overview's.
  const docs = [{ file: '/d/a.json', doc: { meta: { tags: ['ops', 'Ops', 'index'] }, blocks: [] } }];
  assert.deepEqual(tagPages(docs, '/d/tags').pages.map((p) => p.file), ['/d/tags/ops.json', '/d/tags/index-2.json', '/d/tags/ops-2.json', '/d/tags/index.json']);
});

test('--out and --index take their flags alone', async () => {
  const dir = folder();
  assert.equal((await call(['tags', dir, '--out', 'x'])).status, 2);
  assert.equal((await call(['tags', dir, '--index', '--json'])).status, 2);
});

test('publish --tag-pages includes the tag pages in the site, each in its own form', async () => {
  const dir = folder();
  const site = path.join(path.dirname(dir), 'site');
  const r = await call(['publish', dir, '--to', 'mkdocs', '-o', site, '--tag-pages']);
  assert.equal(r.status, 0, r.stderr);
  const ops = fs.readFileSync(path.join(site, 'docs', 'tags', 'ops.md'), 'utf8');
  assert.match(ops, /\[Pager rota\]\(\.\.\/pager\.md\): Who answers the pager each week\./);
  assert.match(fs.readFileSync(path.join(site, 'docs', 'tags', 'index.md'), 'utf8'), /\[ops\]\(\.\/ops\.md\) \(3 docs\)/);
  assert.match(fs.readFileSync(path.join(site, 'mkdocs.yml'), 'utf8'), /tags\/ops\.md/);
  assert.equal((await call(['publish', dir, '--to', 'mkdocs', '-o', site, '--tag-pages', '--watch'])).status, 2);
});
