// SPDX-License-Identifier: Apache-2.0
// publish --search: search-index.json as index writes it, and search.html, whose inline reader ranks as search does.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { scriptSafe } from './publish-search.js';

const text = (value) => [{ type: 'text', value }];
const head = (id, value) => ({ id, type: 'heading', level: 2, content: text(value) });
const para = (id, value) => ({ id, type: 'paragraph', content: text(value) });
const BASE = 'https://example.org/docs/';

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

// Three synthetic docs, one holding a </script> in its words.
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-search-')));
  made.push(dir);
  const put = (name, doc) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  };
  put('src/start.json', { title: 'Start', blocks: [head('welcome', 'Welcome'), para('a', 'Run npm install to add the tool.'), head('next', 'Next'), para('b', 'Read the guide.')] });
  put('src/guide/install.json', { title: 'Install', blocks: [head('install', 'Install'), para('c', 'Install with npm install, or install from source.'), head('windows', 'Windows'), para('d', 'On Windows the steps are the same.')] });
  put('src/guide/faq.json', { title: 'Questions', blocks: [head('tags', 'Tags'), para('e', 'A page may say </script><script>alert(1)</script> and stay words.'), head('upgrade', 'Upgrades'), para('f', 'Upgrade as you install.')] });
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
const inline = (html) => html.slice(html.indexOf('<script type="module">\n') + 23, html.lastIndexOf('</script>'));

test('--search writes search-index.json and search.html; the inline reader ranks "install" as search install does', async () => {
  const dir = folder();
  const r = await run(['publish', 'src', '--to', 'mkdocs', '-o', 'site', '--search', '--base-url', BASE], dir);
  assert.equal(r.status, 0, r.stderr);
  const index = JSON.parse(read(dir, 'site/docs/search-index.json'));
  assert.deepEqual(index.docs.map((d) => d.url).sort(), [`${BASE}guide/faq.html`, `${BASE}guide/install.html`, `${BASE}start.html`]);
  const html = read(dir, 'site/docs/search.html');
  assert.match(html, /<label for="q">[^<]+<\/label>\s*<input id="q" name="q" type="search"/);
  assert.match(html, /fetch\('search-index\.json'\)/);
  const script = inline(html);
  const reader = await import(`data:text/javascript,${encodeURIComponent(script.slice(0, script.indexOf('\n// The page.\n')))}`);
  const got = reader.searchFile(index, 'install', { limit: 20 });
  const want = JSON.parse((await run(['search', 'install', 'src', '--json', '--limit', '20'], dir)).stdout);
  assert.ok(got.length >= 3);
  const plain = (rows) => rows.map(({ file, heading, anchor, path: at, score, snippet, blocks }) => ({ file: file.replace(/^src\//, ''), heading, anchor, path: at, score, snippet, blocks }));
  assert.deepEqual(plain(got), plain(want));
  assert.equal(got[0].url, `${BASE}guide/install.html`);
});

test('each page opens with a Search link to search.html?q=', async () => {
  const dir = folder();
  assert.equal((await run(['publish', 'src', '--to', 'hugo', '-o', 'site', '--search', '--base-url', BASE], dir)).status, 0);
  for (const page of ['content/start.md', 'content/guide/install.md', 'content/guide/faq.md']) assert.ok(read(dir, `site/${page}`).includes(`[Search](${BASE}search.html?q=)`), page);
  assert.ok(fs.existsSync(path.join(dir, 'site/static/search.html')));
  assert.ok(fs.existsSync(path.join(dir, 'site/static/search-index.json')));
});

test('no doc text can close the inline script: the words stay in the index file, and the reader holds no </script', async () => {
  const dir = folder();
  assert.equal((await run(['publish', 'src', '--to', 'docsify', '-o', 'site', '--search', '--base-url', BASE], dir)).status, 0);
  const html = read(dir, 'site/search.html');
  assert.equal(html.match(/<\/script/gi).length, 1);
  assert.doesNotMatch(html, /alert\(1\)/);
  assert.match(read(dir, 'site/search-index.json'), /<\/script><script>alert\(1\)/);
  assert.doesNotThrow(() => new Function(inline(html).replace(/^export /gm, '')));
  const safe = scriptSafe('const a = "</SCRIPT><!-- x";');
  assert.doesNotMatch(safe, /<\/script|<!--/i);
  assert.equal(new Function(`${safe} return a;`)(), '</SCRIPT><!-- x');
});

test('without --search nothing is added; a draft is left out of the index; --search needs a served site and --base-url', async () => {
  const dir = folder();
  assert.equal((await run(['publish', 'src', '--to', 'mkdocs', '-o', 'site'], dir)).status, 0);
  assert.ok(!fs.existsSync(path.join(dir, 'site/docs/search.html')));
  assert.ok(!fs.existsSync(path.join(dir, 'site/docs/search-index.json')));
  assert.ok(!read(dir, 'site/docs/start.md').includes('search.html'));
  fs.writeFileSync(path.join(dir, 'src/draft.json'), JSON.stringify({ title: 'Draft', meta: { draft: true }, blocks: [para('g', 'Install later.')] }));
  assert.equal((await run(['publish', 'src', '--to', 'mkdocs', '-o', 'out', '--search', '--base-url', BASE], dir)).status, 0);
  assert.ok(!JSON.parse(read(dir, 'out/docs/search-index.json')).docs.some((d) => d.file === 'draft.json'));
  assert.equal((await run(['publish', 'src', '--to', 'antora', '-o', 'a', '--search', '--base-url', BASE], dir)).status, 2);
  assert.equal((await run(['publish', 'src', '--to', 'mkdocs', '-o', 'b', '--search'], dir)).status, 2);
  assert.equal((await run(['publish', 'src', '--to', 'mkdocs', '-o', 'c', '--search', '--base-url', BASE, '--watch'], dir)).status, 2);
});
