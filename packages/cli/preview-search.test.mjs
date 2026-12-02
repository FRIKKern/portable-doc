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

const renderHtml = async () => ({ html: '<p>rendered</p>' });
const io = { stdout() {}, stderr() {} };
const ask = async (url, q) => (await fetch(new URL(`/search?q=${encodeURIComponent(q)}`, url))).json();

const waitFor = async (check, ms = HANG_MS) => {
  const end = Date.now() + ms; // hang deadline: only stops a wait that would never end
  while (!(await check())) {
    if (Date.now() > end) throw new Error('timed out'); // hang deadline
    await new Promise((r) => setTimeout(r, 50));
  }
};

/** The CLI's own ranking of `folder` for `q`, as [name, anchor, score] rows, to hold the preview's answer against. */
async function cliRanks(folder, q) {
  let out = '';
  await main(['search', q, folder, '--json', '--limit', '20'], { stdout: (t) => void (out += t), stderr() {}, readStdin: async () => '', stdinIsTTY: false });
  return JSON.parse(out).map((r) => [path.basename(r.file), r.anchor, r.score]);
}

const docs = {
  'start.json': [
    { type: 'heading', level: 2, text: 'Install' },
    { type: 'paragraph', text: 'Run npm install portable-doc to add the CLI to your project.' },
    { type: 'heading', level: 2, text: 'Write a doc' },
    { type: 'paragraph', text: 'Open the editor and start typing.' },
  ],
  'faq.json': [
    { type: 'heading', level: 2, text: 'Upgrading' },
    { type: 'paragraph', text: 'When a newer release is out, install it again from the CLI.' },
  ],
  'harbour.json': [
    { type: 'heading', level: 2, text: 'Visiting' },
    { type: 'paragraph', text: 'Boats tie up at the fuel dock.' },
  ],
};

test('the folder preview serves /search ranked as portable-doc search ranks, follows a save, and its page holds the box and a script the CSP allows', async () => {
  const folder = fs.mkdtempSync(path.join(tmp, 'docs-'));
  for (const [name, blocks] of Object.entries(docs)) fs.writeFileSync(path.join(folder, name), JSON.stringify({ blocks }));
  const session = await startPreview({ file: folder, port: 0, load, renderHtml, io });
  try {
    const first = await ask(session.url, 'install');
    assert.deepEqual(first.words, ['install']);
    assert.deepEqual(first.results[0], { ...first.results[0], file: 'start.json', heading: 'Install', anchor: 'install' });
    assert.match(first.results[0].snippet, /\*\*install\*\*/);
    assert.deepEqual(Object.keys(first.results[0]).sort(), ['anchor', 'file', 'heading', 'score', 'snippet']);
    assert.deepEqual(
      first.results.map((r) => [r.file, r.anchor, r.score]),
      await cliRanks(folder, 'install'),
      'the same sections, order and scores as portable-doc search',
    );

    const harbour = [...docs['harbour.json'], { type: 'heading', level: 2, text: 'Installing a mooring' }, { type: 'paragraph', text: 'Install the buoy before the season.' }];
    fs.writeFileSync(path.join(folder, 'harbour.json'), JSON.stringify({ blocks: harbour }));
    await waitFor(async () => (await ask(session.url, 'buoy')).results.length === 1);
    const found = await ask(session.url, 'buoy');
    assert.deepEqual([found.results[0].file, found.results[0].anchor], ['harbour.json', 'installing-a-mooring']);
    const again = await ask(session.url, 'install');
    assert.ok(again.results.some((r) => r.file === 'harbour.json' && r.anchor === 'installing-a-mooring'));
    assert.deepEqual(
      again.results.map((r) => [r.file, r.anchor, r.score]),
      await cliRanks(folder, 'install'),
      'after the save, still as portable-doc search ranks the folder',
    );

    fs.unlinkSync(path.join(folder, 'faq.json'));
    await waitFor(async () => !(await ask(session.url, 'install')).results.some((r) => r.file === 'faq.json'));

    for (const q of ['', '   ', 'the and how']) {
      const blank = await fetch(new URL(`/search?q=${encodeURIComponent(q)}`, session.url));
      assert.equal(blank.status, 200);
      assert.match(blank.headers.get('content-type'), /^application\/json/);
      assert.deepEqual(await blank.json(), { words: [], results: [] }, JSON.stringify(q));
    }
    assert.deepEqual((await (await fetch(new URL('/search', session.url))).json()).results, []);

    const page = await fetch(session.url);
    const nonce = /script-src 'nonce-([^']+)'/.exec(page.headers.get('content-security-policy'))?.[1];
    assert.ok(nonce);
    const html = await page.text();
    assert.match(html, /<input type="search" id="pd-search"/);
    assert.ok(html.includes(`<script nonce="${nonce}" src="/search.js" defer></script>`), 'the script tag carries the nonce the CSP allows');
    const script = await fetch(new URL('/search.js', session.url));
    assert.equal(script.status, 200);
    assert.match(script.headers.get('content-type'), /^text\/javascript/);
    assert.match(await script.text(), /fetch\('\/search\?q='/);
    assert.equal(new URL(session.url).hostname, '127.0.0.1');
  } finally {
    await session.close();
  }
});

test('a one-doc preview has no /search', async () => {
  const file = path.join(fs.mkdtempSync(path.join(tmp, 'one-')), 'start.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: docs['start.json'] }));
  const session = await startPreview({ file, port: 0, load, renderHtml, io });
  try {
    assert.equal((await fetch(new URL('/search?q=install', session.url))).status, 404);
    assert.equal((await fetch(new URL('/search.js', session.url))).status, 404);
  } finally {
    await session.close();
  }
});

test('an index that replaces and removes a doc ranks as one built fresh from the docs as they are', () => {
  const kept = createIndex();
  for (const [name, blocks] of Object.entries(docs)) kept.add(name, blocks);
  const edited = [...docs['faq.json'], { type: 'paragraph', text: 'Install twice if the first install fails.' }];
  kept.replace('faq.json', edited);
  kept.remove('harbour.json');
  const fresh = createIndex();
  fresh.add('start.json', docs['start.json']);
  fresh.add('faq.json', edited);
  assert.deepEqual(kept.search('install cli'), fresh.search('install cli'));
  kept.remove('start.json');
  kept.remove('faq.json');
  assert.deepEqual(kept.search('install'), []);
});
