// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --progress: a progressbar with aria values and a "min left" note, the section
// minutes stats --sections gives, a script with no doc text that stores and sends nothing, hidden in print, and a
// page unchanged without it.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PROGRESS_SCRIPT, progressParts } from './render-progress.js';
import { SEARCH_SCRIPT } from './render-search.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-render-progress-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const words = (word, n) => Array.from({ length: n }, () => word).join(' ');
// An intro, three h2 sections of uneven length (one heading repeated, so its anchor gets -2), an h3 inside one.
const DOC = {
  title: 'Quay handbook',
  blocks: [
    { type: 'paragraph', text: 'Read this before the first shift on the quay.' },
    { type: 'heading', level: 2, text: 'Mooring lines' },
    { type: 'paragraph', text: words('hawser', 600) },
    { type: 'heading', level: 3, text: 'Knots' },
    { type: 'paragraph', text: words('bowline', 120) },
    { type: 'heading', level: 2, text: 'Tides' },
    { type: 'paragraph', text: words('ebb', 40) },
    { type: 'heading', level: 2, text: 'Mooring lines' },
    { type: 'paragraph', text: words('fender', 900) },
  ],
};
const file = path.join(tmp, 'quay.json');
fs.writeFileSync(file, JSON.stringify(DOC));

const page = (args = [], input = JSON.stringify(DOC)) => run(['render', '--format', 'html', '--standalone', ...args], input);
const rowsOf = (html) => JSON.parse(html.match(/<script type="application\/json" id="pd-progress-data">([\s\S]*?)<\/script>/)[1]);
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const hash = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;

test('--progress adds a progressbar with aria values and a "min left" note, hidden until the script runs', () => {
  const r = page(['--progress', file]);
  assert.equal(r.status, 0, r.stderr);
  const html = r.stdout;
  const bar = html.match(/<div class="pd-progress"[^>]*>/)[0];
  for (const attr of ['role="progressbar"', 'aria-valuemin="0"', 'aria-valuemax="100"', 'aria-valuenow="0"', 'aria-label="Reading progress"', 'hidden']) assert.ok(bar.includes(attr), `the bar has ${attr}`);
  assert.match(html, /<p class="pd-progress-left" id="pd-progress-left"[^>]*hidden><\/p>/, 'the note is there, empty and hidden with scripts off');
  assert.match(PROGRESS_SCRIPT, /' min left'/);
  assert.match(PROGRESS_SCRIPT, /requestAnimationFrame\(/, 'scrolling redraws once a frame');
  assert.match(PROGRESS_SCRIPT, /setAttribute\('aria-valuenow'/);
  const scripts = scriptsOf(html);
  assert.equal(scripts.length, 2, 'the theme script and the progress script');
  assert.equal(scripts[1], PROGRESS_SCRIPT);
  const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  assert.ok(policy.includes(`script-src ${scripts.map(hash).join(' ')};`), 'the policy allows both scripts by hash, nothing else');
  for (const [anchor] of rowsOf(html)) if (anchor !== null) assert.ok(html.includes(` id="${anchor}"`), `#${anchor} is on the page`);
  assert.doesNotThrow(() => new Function(PROGRESS_SCRIPT), 'the page script parses as a classic script');
});

test('the minutes the page holds are the ones stats --sections gives for the doc', () => {
  const stats = run(['stats', '--sections', '--json', file]);
  assert.equal(stats.status, 0, stats.stderr);
  const sections = JSON.parse(stats.stdout).sections;
  const r = page(['--progress', file]);
  assert.equal(r.status, 0, r.stderr);
  const rows = rowsOf(r.stdout);
  assert.deepEqual(rows.map((row) => row[1]), sections.map((s) => s.minutes));
  assert.deepEqual(rows, [[null, 1], ['mooring-lines', 4], ['tides', 1], ['mooring-lines-2', 4]]);
  assert.deepEqual(progressParts(DOC).rows, rows);
});

test('the script holds no doc text and no storage, cookie or network call; doc text cannot leave the data block', () => {
  const evil = { blocks: [{ type: 'heading', level: 2, text: 'x', id: '</script><script>alert(1)</script><!--' }, { type: 'paragraph', text: 'secret harbour code' }] };
  const parts = progressParts(evil);
  for (const text of ['secret', 'harbour', 'alert', 'Quay', 'hawser']) assert.ok(!PROGRESS_SCRIPT.includes(text), `no "${text}" in the script`);
  assert.equal(parts.script, PROGRESS_SCRIPT, 'the script is the same for every doc');
  assert.doesNotMatch(PROGRESS_SCRIPT, /localStorage|sessionStorage|indexedDB|cookie|fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|navigator|import\(/);
  const json = parts.end.match(/^<script type="application\/json" id="pd-progress-data">([\s\S]*)<\/script>$/)[1];
  assert.ok(!json.includes('<'), 'every < in the data is escaped');
  assert.deepEqual(JSON.parse(json), parts.rows);
});

test('print hides the bar and the note; the bar eases only without reduced motion', () => {
  const { style } = progressParts(DOC);
  assert.match(style, /@media print \{ \.pd-progress, \.pd-progress-left \{ display: none !important; \} \}/);
  assert.match(style, /@media \(prefers-reduced-motion: no-preference\) \{ \.pd-progress > span \{ transition:/);
  assert.equal(style.match(/transition/g).length, 1, 'no transition outside the no-preference rule');
});

test('without --progress the page is unchanged; meta.progress true turns it on; --search and --progress share the script', () => {
  const plain = page([]);
  assert.equal(plain.status, 0, plain.stderr);
  assert.doesNotMatch(plain.stdout, /pd-progress/);
  assert.equal(scriptsOf(plain.stdout).length, 1, 'only the theme script');
  const off = { ...DOC, meta: { progress: false } };
  assert.equal(page([], JSON.stringify(off)).stdout, plain.stdout, 'meta.progress false changes nothing');
  const on = page([], JSON.stringify({ ...DOC, meta: { progress: true } }));
  assert.equal(on.status, 0, on.stderr);
  assert.match(on.stdout, /role="progressbar"/);
  const both = page(['--search', '--progress', file]);
  assert.equal(both.status, 0, both.stderr);
  assert.deepEqual(scriptsOf(both.stdout).slice(1), [SEARCH_SCRIPT + PROGRESS_SCRIPT]);
  assert.match(both.stdout, /id="pd-search"/);
  assert.doesNotThrow(() => new Function(SEARCH_SCRIPT + PROGRESS_SCRIPT));
});

test('--progress is refused outside --format html --standalone', () => {
  for (const args of [['--format', 'html', '--progress'], ['--format', 'markdown', '--progress'], ['--format', 'revealjs', '--standalone', '--progress']]) {
    const r = run(['render', ...args, file]);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--progress is for --format html --standalone/);
  }
});
