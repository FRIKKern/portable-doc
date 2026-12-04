// render --standalone's footer and a template's {{updated}} and {{editUrl}}: the day the doc last changed
// (meta.updated, else its last commit, else its file's time) in meta.lang, and an Edit this page link from
// portable-doc.json's editUrl.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-footer-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// A git repo whose one commit is dated 2026-03-05 noon UTC, holding the docs and a portable-doc.json.
const repo = path.join(tmp, 'repo');
const when = '2026-03-05T12:00:00Z';
const env = { ...process.env, GIT_AUTHOR_NAME: 'Docs', GIT_AUTHOR_EMAIL: 'docs@example.com', GIT_COMMITTER_NAME: 'Docs', GIT_COMMITTER_EMAIL: 'docs@example.com', GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when };
const git = (...args) => {
  const r = spawnSync('git', ['-C', repo, '-c', 'commit.gpgsign=false', ...args], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
};
const blocks = [{ type: 'paragraph', text: 'The tide turns at noon.' }];
const docs = {
  'guides/set up.json': { title: 'Set up', blocks },
  'guides/nb.json': { title: 'Tidevann', meta: { lang: 'nb' }, blocks },
  'guides/fresh.json': { title: 'Fresh', meta: { updated: '2025-01-02' }, blocks },
};
fs.mkdirSync(path.join(repo, 'guides'), { recursive: true });
for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(repo, name), JSON.stringify(doc));
fs.writeFileSync(path.join(repo, 'portable-doc.json'), JSON.stringify({ editUrl: 'https://forge.example.com/edit/main/{path}' }));
git('init', '-q');
git('add', '.');
git('commit', '-qm', 'docs');
const at = (name) => path.join(repo, name);
const footerOf = (page) => page.match(/<footer role="contentinfo" class="pd-page-footer">[\s\S]*?<\/footer>/)?.[0];

test('render --standalone of a committed doc ends with Last updated, its commit day, and an Edit link to its encoded path', () => {
  const r = run(['render', at('guides/set up.json'), '--format', 'html', '--standalone']);
  assert.equal(r.status, 0, r.stderr);
  const footer = footerOf(r.stdout);
  assert.ok(footer, 'the page has a contentinfo footer');
  assert.match(footer, /Last updated <time datetime="2026-03-05">March 5, 2026<\/time>/);
  assert.match(footer, /<a href="https:\/\/forge\.example\.com\/edit\/main\/guides\/set%20up\.json">Edit this page<\/a>/);
  assert.ok(r.stdout.indexOf('</main>') < r.stdout.indexOf(footer), 'after the doc');
  assert.match(r.stdout, /@media print \{ \.pd-page-footer \{ break-inside: avoid; \}/, 'kept whole in print');
});

test('meta.updated wins over the commit; meta.lang nb writes the day in Norwegian', () => {
  const fresh = run(['render', at('guides/fresh.json'), '--format', 'html', '--standalone']);
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.match(footerOf(fresh.stdout), /<time datetime="2025-01-02">January 2, 2025<\/time>/);
  const nb = run(['render', at('guides/nb.json'), '--format', 'html', '--standalone']);
  assert.equal(nb.status, 0, nb.stderr);
  assert.match(footerOf(nb.stdout), /<time datetime="2026-03-05">5\. mars 2026<\/time>/);
});

test('--no-footer leaves the footer out; it is for --standalone or --template', () => {
  const r = run(['render', at('guides/set up.json'), '--format', 'html', '--standalone', '--no-footer']);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /pd-page-footer|Last updated|Edit this page/);
  const bare = run(['render', at('guides/set up.json'), '--format', 'html', '--no-footer']);
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /--no-footer is for --standalone or --template/);
});

test('a doc from stdin has no footer without meta.updated', () => {
  const r = run(['render', '--format', 'html', '--standalone'], JSON.stringify({ title: 'Piped', blocks }));
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /pd-page-footer/);
});

test('a template gets {{updated}} and {{editUrl}} to place itself, empty with --no-footer', () => {
  const page = path.join(tmp, 'page.html');
  fs.writeFileSync(page, '<p>{{updated}}</p><a href="{{editUrl}}">edit</a>{{body}}');
  const r = run(['render', at('guides/set up.json'), '--format', 'html', '--template', page]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^<p>March 5, 2026<\/p><a href="https:\/\/forge\.example\.com\/edit\/main\/guides\/set%20up\.json">edit<\/a>/);
  const off = run(['render', at('guides/set up.json'), '--format', 'html', '--template', page, '--no-footer']);
  assert.equal(off.status, 0, off.stderr);
  assert.match(off.stdout, /^<p><\/p><a href="">edit<\/a>/);
});

test('an editUrl that is no http(s) address holding {path} is refused, exit 2', () => {
  const dir = path.join(tmp, 'bad');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify({ blocks }));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ editUrl: 'ftp://forge.example.com/edit' }));
  const r = run(['render', path.join(dir, 'doc.json'), '--format', 'html', '--standalone']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /"editUrl" must be an http or https address holding \{path\}/);
});
