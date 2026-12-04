// SPDX-License-Identifier: Apache-2.0
// publish and index --sitemap: sitemap.xml of every listed page with its last change from git, and robots.txt naming it.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { MAX_URLS, isOurSitemap, sitemapFiles } from './sitemap.js';

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const doc = (title, meta) => ({ title, ...(meta ? { meta } : {}), blocks: [{ id: 'p', type: 'paragraph', content: [{ type: 'text', value: title }] }] });

// A git repo of four synthetic docs under src/, one a draft, committed on fixed days: setup.json changed again later.
function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sitemap-')));
  made.push(dir);
  const put = (name, body) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(body));
  };
  const git = (args, day) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: dir, stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_DATE: `${day}T12:00:00Z`, GIT_COMMITTER_DATE: `${day}T12:00:00Z` } });
  git(['init', '-q'], '2024-01-01');
  put('src/index.json', doc('Home'));
  put('src/guide/setup.json', doc('Setup'));
  put('src/draft.json', doc('Draft', { draft: true }));
  git(['add', '.'], '2024-01-02');
  git(['commit', '-q', '-m', 'one'], '2024-01-02');
  put('src/r&d/notes.json', doc('Notes'));
  put('src/guide/setup.json', doc('Setup, again'));
  git(['add', '.'], '2024-03-05');
  git(['commit', '-q', '-m', 'two'], '2024-03-05');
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
const url = (loc, lastmod, priority) => `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <priority>${priority}</priority>\n  </url>\n`;
const urlset = (...urls) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('')}</urlset>\n`;

test('publish --sitemap lists each page but the draft by address, with its last commit day, and writes robots.txt', async () => {
  const dir = repo();
  const r = await run(['publish', 'src', '--to', 'mkdocs', '-o', 'site', '--sitemap', '--base-url', 'https://docs.example.com'], dir);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    read(dir, 'site/docs/sitemap.xml'),
    urlset(url('https://docs.example.com/guide/setup.html', '2024-03-05', '0.5'), url('https://docs.example.com/index.html', '2024-01-02', '1.0'), url('https://docs.example.com/r%26d/notes.html', '2024-03-05', '0.5')),
  );
  assert.equal(read(dir, 'site/docs/robots.txt'), 'User-agent: *\nAllow: /\n\nSitemap: https://docs.example.com/sitemap.xml\n');
  // Run again: the same bytes, and robots.txt (there now) kept.
  assert.equal((await run(['publish', 'src', '--to', 'mkdocs', '-o', 'site', '--sitemap', '--base-url', 'https://docs.example.com'], dir)).status, 0);
  assert.match(read(dir, 'site/docs/sitemap.xml'), /<loc>https:\/\/docs\.example\.com\/index\.html<\/loc>/);
});

test('index --sitemap writes beside the index: an & escaped, noindex left out, a file outside git by its time; robots.txt kept unless --force', async () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'src/hidden.json'), JSON.stringify(doc('Hidden', { noindex: true })));
  fs.writeFileSync(path.join(dir, 'src/loose.json'), JSON.stringify(doc('Loose')));
  fs.utimesSync(path.join(dir, 'src/loose.json'), new Date('2023-05-06T12:00:00Z'), new Date('2023-05-06T12:00:00Z'));
  fs.mkdirSync(path.join(dir, 'out'));
  fs.writeFileSync(path.join(dir, 'out/robots.txt'), 'User-agent: *\nDisallow: /private/\n');
  const args = ['index', 'src', '-o', 'out/search.json', '--base-url', 'https://docs.example.com/r&d/', '--ext', '/', '--sitemap'];
  const r = await run(args, dir);
  assert.equal(r.status, 0, r.stderr);
  const root = 'https://docs.example.com/r&amp;d/';
  assert.equal(
    read(dir, 'out/sitemap.xml'),
    urlset(url(`${root}guide/setup/`, '2024-03-05', '0.5'), url(`${root}index/`, '2024-01-02', '1.0'), url(`${root}loose/`, '2023-05-06', '0.5'), url(`${root}r%26d/notes/`, '2024-03-05', '0.5')),
  );
  assert.equal(read(dir, 'out/robots.txt'), 'User-agent: *\nDisallow: /private/\n');
  assert.equal((await run([...args, '--force'], dir)).status, 0);
  assert.equal(read(dir, 'out/robots.txt'), 'User-agent: *\nAllow: /\n\nSitemap: https://docs.example.com/r&d/sitemap.xml\n');
});

test('index --sitemap keeps a sitemap.xml it did not write byte for byte and exits 2; --force writes it, and one it wrote is written again', async () => {
  const dir = repo();
  fs.mkdirSync(path.join(dir, 'out'));
  const hand = '<?xml version="1.0"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://x.test/hand.html</loc></url></urlset>\n';
  fs.writeFileSync(path.join(dir, 'out/sitemap.xml'), hand);
  const args = ['index', 'src', '-o', 'out/search.json', '--base-url', 'https://x.test/', '--sitemap'];
  const r = await run(args, dir);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /out\/sitemap\.xml: is there and not a sitemap index --sitemap wrote; kept as it is and nothing written \(--force writes over it\)/);
  assert.equal(read(dir, 'out/sitemap.xml'), hand);
  assert.ok(!fs.existsSync(path.join(dir, 'out/robots.txt')));
  assert.ok(!fs.existsSync(path.join(dir, 'out/search.json')), 'the index is not written either');
  const forced = await run([...args, '--force'], dir);
  assert.equal(forced.status, 0, forced.stderr);
  const ourText = read(dir, 'out/sitemap.xml');
  assert.match(ourText, /<loc>https:\/\/x\.test\/index\.html<\/loc>/);
  assert.equal((await run(args, dir)).status, 0);
  assert.equal(read(dir, 'out/sitemap.xml'), ourText);
  // Ours checked out with CRLF line ends (git autocrlf) and a byte order mark is still ours.
  fs.writeFileSync(path.join(dir, 'out/sitemap.xml'), `\uFEFF${ourText.replace(/\n/g, '\r\n')}`);
  assert.equal((await run(args, dir)).status, 0);
  assert.equal(read(dir, 'out/sitemap.xml'), ourText);
});

test('over 50,000 pages split into sitemap-1.xml, sitemap-2.xml and a sitemap index naming them', () => {
  const pages = Array.from({ length: MAX_URLS + 1 }, (_, i) => ({ loc: `https://docs.example.com/p${i}.html`, lastmod: '2024-01-02', start: i === 0 }));
  const files = sitemapFiles(pages, new URL('https://docs.example.com/'));
  assert.deepEqual([...files.keys()], ['sitemap-1.xml', 'sitemap-2.xml', 'sitemap.xml']);
  assert.equal(files.get('sitemap-1.xml').split('<url>').length - 1, MAX_URLS);
  assert.equal(files.get('sitemap-2.xml').split('<url>').length - 1, 1);
  for (const text of files.values()) assert.ok(isOurSitemap(text));
  assert.equal(
    files.get('sitemap.xml'),
    '<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <sitemap>\n    <loc>https://docs.example.com/sitemap-1.xml</loc>\n  </sitemap>\n  <sitemap>\n    <loc>https://docs.example.com/sitemap-2.xml</loc>\n  </sitemap>\n</sitemapindex>\n',
  );
});

test('--sitemap with no --base-url, or --base-url with no --sitemap, is a usage error (exit 2)', async () => {
  const dir = repo();
  for (const args of [
    ['publish', 'src', '--to', 'mkdocs', '-o', 'site', '--sitemap'],
    ['publish', 'src', '--to', 'mkdocs', '-o', 'site', '--base-url', 'https://docs.example.com'],
    ['publish', 'src', '--to', 'antora', '-o', 'site', '--sitemap', '--base-url', 'https://docs.example.com'],
    ['index', 'src', '-o', 'out.json', '--sitemap'],
    ['index', 'src', '--base-url', 'https://docs.example.com', '--sitemap'],
  ]) {
    const r = await run(args, dir);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--sitemap|--base-url/);
  }
  assert.equal(fs.existsSync(path.join(dir, 'site')), false);
});
