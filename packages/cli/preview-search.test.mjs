import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { startPreview } from './preview.js';
import { createIndex } from './search-index.js';
import { load } from './shared.js';
import { HANG_MS } from '../../scripts/lib/hang.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-preview-search-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const renderHtml = async (doc) => ({ html: `<p>${doc.blocks?.[0]?.text}</p>` });
const io = { stdout() {}, stderr() {} };
const h2 = (text) => ({ type: 'heading', level: 2, text });
const p = (text) => ({ type: 'paragraph', text });
const write = (folder, name, title, blocks) => fs.writeFileSync(path.join(folder, name), JSON.stringify({ title, blocks }));

const waitFor = async (check, ms = HANG_MS) => {
  const end = Date.now() + ms; // hang deadline: only stops a wait that would never end
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out'); // hang deadline
    await new Promise((r) => setTimeout(r, 50));
  }
};

/** The CLI's own `search --json` over the folder, each file as its name in the folder. */
async function cliSearch(words, folder) {
  let out = '';
  await main(['search', '--json', '--limit', '20', words, folder], { stdout: (t) => void (out += t), stderr() {}, readStdin: async () => '', stdinIsTTY: false });
  return JSON.parse(out).map(({ file, heading, anchor, snippet, score }) => ({ file: path.basename(file), heading, anchor, snippet, score }));
}

function threeDocs() {
  const folder = fs.mkdtempSync(path.join(tmp, 'docs-'));
  write(folder, 'start.json', 'Start', [p('A short tour of the tools.'), h2('Install'), p('Run npm install portable-doc to add the CLI to your project.'), h2('Write a doc'), p('Open the editor and start typing.')]);
  write(folder, 'faq.json', 'FAQ', [h2('Upgrading'), p('When a newer release is out, install it again from the CLI.'), h2('Kafé'), p('The harbour café opens at six.')]);
  write(folder, 'notes.json', 'Notes', [h2('Tides'), p('High water comes twice a day.')]);
  return folder;
}

test('the folder preview answers /search as portable-doc search ranks, follows a save, and serves its search box and script under the CSP', async () => {
  const folder = threeDocs();
  const session = await startPreview({ file: folder, port: 0, load, renderHtml, io });
  const ask = async (q) => {
    const res = await fetch(new URL(`/search?q=${encodeURIComponent(q)}`, session.url));
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /^application\/json/);
    return res.json();
  };
  try {
    assert.match(session.url, /^http:\/\/127\.0\.0\.1:\d+\/$/, 'listens on 127.0.0.1 only');

    const install = await ask('install');
    assert.deepEqual(install.words, ['install']);
    assert.deepEqual(install.results[0], { ...install.results[0], file: 'start.json', heading: 'Install', anchor: 'install', snippet: 'Run npm **install** portable-doc to add the CLI to your project.' });
    assert.deepEqual(Object.keys(install.results[0]).sort(), ['anchor', 'file', 'heading', 'score', 'snippet']);
    assert.deepEqual(install.results, await cliSearch('install', folder), 'the same ranking as portable-doc search');
    assert.deepEqual((await ask('cafe harbour')).results, await cliSearch('cafe harbour', folder));

    assert.deepEqual(await ask(''), { words: [], results: [] }, 'a blank query');
    assert.deepEqual(await ask('   '), { words: [], results: [] });
    assert.deepEqual(await ask('the how og'), { words: [], results: [] }, 'only stop words');
    assert.deepEqual((await ask('lighthouse')).results, []);

    // A save adds a section: the next query finds it, and the other docs' sections stay.
    write(folder, 'notes.json', 'Notes', [h2('Tides'), p('High water comes twice a day.'), h2('Lighthouse'), p('The lighthouse keeper logs each install of a lamp.')]);
    await waitFor(async () => (await ask('lighthouse')).results.length > 0);
    const light = await ask('lighthouse');
    assert.equal(light.results[0].file, 'notes.json');
    assert.equal(light.results[0].anchor, 'lighthouse');
    assert.deepEqual((await ask('install')).results, await cliSearch('install', folder));
    assert.equal((await ask('install')).results.length, 3);

    // A deleted doc's sections leave the index.
    fs.unlinkSync(path.join(folder, 'faq.json'));
    await waitFor(async () => !(await ask('install')).results.some((r) => r.file === 'faq.json'));
    assert.deepEqual((await ask('cafe')).results, []);

    const bare = await fetch(new URL('/search', session.url));
    assert.deepEqual(await bare.json(), { words: [], results: [] }, 'no q is a blank query');

    const page = await fetch(session.url);
    const nonce = /script-src 'nonce-([^']+)'/.exec(page.headers.get('content-security-policy'))[1];
    const html = await page.text();
    assert.match(html, /<input type="search" id="pd-search"/);
    assert.match(html, /<div id="pd-results"[^>]* hidden><\/div>/);
    assert.match(html, /<div id="pd-docs">\n<ul>/);
    assert.ok(html.includes(`<script src="/preview-search.js" nonce="${nonce}" defer></script>`), 'the script tag carries the nonce the policy allows');

    const script = await fetch(new URL('/preview-search.js', session.url));
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type'), /^text\/javascript/);
    const source = await script.text();
    assert.match(source, /fetch\('\/search\?q=' \+ encodeURIComponent\(q\)\)/);
    assert.match(source, /'\/doc\/' \+ encodeURIComponent\(r\.file\) \+ \(r\.anchor \? '#' \+ encodeURIComponent\(r\.anchor\) : ''\)/);
    assert.doesNotMatch(source, /innerHTML/, 'the results are written as text');
  } finally {
    await session.close();
  }
});

test('a one-doc preview has no /search and no search script', async () => {
  const folder = threeDocs();
  const session = await startPreview({ file: path.join(folder, 'start.json'), port: 0, load, renderHtml, io });
  try {
    assert.equal((await fetch(new URL('/search?q=install', session.url))).status, 404);
    assert.equal((await fetch(new URL('/preview-search.js', session.url))).status, 404);
  } finally {
    await session.close();
  }
});

test('createIndex set replaces a doc in place and remove drops it, ranking as a fresh index does', () => {
  const a = [h2('Install'), p('Run npm install.')];
  const b = [h2('Upgrade'), p('Install it again.')];
  const c = [h2('Notes'), p('Nothing to install here, twice install.')];
  const fresh = createIndex();
  fresh.add('a', a);
  fresh.add('b', b);
  fresh.add('c', c);
  const kept = createIndex();
  kept.set('a', a);
  kept.set('b', [h2('Old'), p('install install install')]);
  kept.set('c', c);
  kept.set('b', b);
  assert.deepEqual(kept.search('install'), fresh.search('install'));
  kept.remove('b');
  const without = createIndex();
  without.add('a', a);
  without.add('c', c);
  assert.deepEqual(kept.search('install'), without.search('install'));
  assert.deepEqual(kept.search('upgrade'), []);
});
