// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --search: the page holds its search index and the reader inline, the reader
// ranks the page's sections as portable-doc search ranks the doc, no doc text breaks out of a script, the box is
// hidden with scripts off and in print, and an index over 2 MB is refused.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAX_SEARCH_BYTES, SEARCH_SCRIPT, searchParts } from './render-search.js';
import { searchFile } from './search-reader.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-render-search-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const PLACES = ['harbour', 'lighthouse', 'quay', 'ferry', 'pier', 'dock', 'beacon'];
const THINGS = ['tide', 'rope', 'anchor', 'buoy', 'sail'];
// 40 sections, each its heading and two paragraphs, the words spread unevenly so the ranking has work to do.
const DOC = {
  title: 'Harbour manual',
  blocks: [{ type: 'paragraph', text: 'Read this manual before work on the harbour.' }],
};
for (let i = 0; i < 40; i++) {
  const place = PLACES[i % PLACES.length];
  const thing = THINGS[i % THINGS.length];
  DOC.blocks.push(
    { type: 'heading', level: 2, text: `${place} ${thing} ${i}` },
    { type: 'paragraph', text: `Check the ${thing} at the ${place} ${'every morning '.repeat(1 + (i % 3))}before the shift.` },
    { type: 'paragraph', text: `${'The tide log '.repeat(i % 4)}keeps the ${place} safe; rope ${i} goes to the store.` },
  );
}
const QUERIES = ['harbour tide', 'rope store', 'beacon anchor morning', 'lighthouse'];

const docFile = path.join(tmp, 'manual.json');
fs.writeFileSync(docFile, JSON.stringify(DOC));
const page = (args = [], input = JSON.stringify(DOC)) => run(['render', '--format', 'html', '--standalone', '--search', ...args], input);
const indexOf = (html) => JSON.parse(html.match(/<script type="application\/json" id="pd-search-index">([\s\S]*?)<\/script>/)[1]);
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const hash = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;
const rank = (rows) => rows.map(({ file, url, ...row }) => row);

test('a 40-section doc rendered with --standalone --search holds its index and the reader inline, run by hash', () => {
  const r = page();
  assert.equal(r.status, 0, r.stderr);
  const html = r.stdout;
  assert.deepEqual(indexOf(html), searchParts(DOC).index, 'the index the page holds is the one index builds');
  assert.equal(indexOf(html).sections.length, 41, 'the lead paragraph and 40 headed sections');
  const scripts = scriptsOf(html);
  assert.equal(scripts.length, 2, 'the theme script and the search script');
  assert.equal(scripts[1], SEARCH_SCRIPT);
  assert.match(SEARCH_SCRIPT, /function searchFile\(/, 'the reader is inline');
  const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  assert.ok(policy.includes(`script-src ${scripts.map(hash).join(' ')};`), 'the policy allows both scripts by hash, nothing else');
  assert.doesNotMatch(html, /<link |src="http|fetch\(/, 'nothing loads from elsewhere');
  // Each section the box can jump to has its heading id on the page.
  for (const s of indexOf(html).sections) if (s[2] !== null) assert.ok(html.includes(` id="${s[2]}"`), `#${s[2]} is on the page`);
  assert.doesNotThrow(() => new Function(SEARCH_SCRIPT), 'the page script parses as a classic script');
});

test('the reader on the page index ranks the same top sections as portable-doc search on the doc', () => {
  const index = searchParts(DOC).index;
  for (const words of QUERIES) {
    const r = run(['search', words, docFile, '--json']);
    assert.equal(r.status, 0, r.stderr);
    const searched = JSON.parse(r.stdout);
    assert.ok(searched.length > 1, `"${words}" finds sections`);
    assert.deepEqual(rank(searchFile(index, words)), rank(searched), `"${words}" ranks alike`);
  }
});

test('doc text holding </script> or <!-- cannot leave the index data block', () => {
  const evil = '</script><script>alert(1)</script><!-- <script>';
  const doc = { title: 'x', blocks: [{ type: 'heading', level: 2, text: `Head ${evil}` }, { type: 'paragraph', text: `Body ${evil}` }] };
  const parts = searchParts(doc);
  assert.equal(parts.end.indexOf('</script'), parts.end.length - '</script>'.length, 'the data block closes once, at its end');
  assert.doesNotMatch(parts.end, /<!--|<script>/);
  const r = page([], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.match(/<\/script>/g).length, 4, 'only the theme, JSON-LD, data and search scripts close');
  assert.equal(indexOf(r.stdout).sections[0][1], `Head ${evil}`, 'the text reads back whole');
});

test('with scripts off and in print the box is hidden; --search needs --standalone html', () => {
  const parts = searchParts(DOC);
  assert.match(parts.top, /^<div class="pd-search" id="pd-search" role="search" hidden>/, 'hidden until the script shows it');
  assert.match(parts.script, /box\.hidden = false;/);
  assert.match(parts.style, /@media print \{ \.pd-search \{ display: none !important; \} \}/);
  const r = page(['--print']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(parts.top) && r.stdout.includes(parts.style), 'the box and its print rule are on a --print page');
  assert.equal(run(['render', '--format', 'html', '--search'], JSON.stringify(DOC)).status, 2);
  assert.equal(run(['render', '--format', 'markdown', '--standalone', '--search'], JSON.stringify(DOC)).status, 2);
});

test('an index over 2 MB is refused, naming its size', () => {
  const para = 'alpha bravo charlie delta echo foxtrot golf hotel '.repeat(250);
  const doc = { title: 'big', blocks: [] };
  for (let i = 0; i < 200; i++) doc.blocks.push({ type: 'heading', level: 2, text: `Part ${i}` }, { type: 'paragraph', text: para });
  assert.match(searchParts(doc).refused, /^the search index is 2\.\d MB \(\d+ bytes\), over the 2 MB a page holds inline$/);
  assert.ok(searchParts(doc, { max: MAX_SEARCH_BYTES * 2 }).index, 'under a higher cap it is built');
  const r = page([], JSON.stringify(doc));
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /not rendered, the search index is 2\.\d MB \(\d+ bytes\), over the 2 MB a page holds inline/);
});
