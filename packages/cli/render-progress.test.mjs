// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --progress: a progressbar with aria values and a "min left" note, the section
// minutes the page holds are stats --sections' own, the script holds no doc text and stores or sends nothing,
// print hides the bar, meta.progress turns it on, and without either the page is unchanged.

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
import { standalonePolicy } from './shared.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-render-progress-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// An intro and five sections of uneven length, from under a minute to several, one heading with its own id.
const words = (n, word) => Array.from({ length: n }, (_, i) => `${word}${i % 7}`).join(' ');
const SECRET = 'Zanzibarquill';
// The doc runs over 3,000 words, so meta.resume false keeps the resume script (render-resume.test.mjs) off its pages.
const DOC = { title: 'Ferry handbook', meta: { resume: false }, blocks: [{ type: 'paragraph', text: `${SECRET} ${words(120, 'intro')}` }] };
[40, 700, 260, 1200, 5].forEach((n, i) => {
  DOC.blocks.push({ type: 'heading', level: 2, text: `Crossing ${i}`, ...(i === 2 ? { id: 'night-runs' } : {}) });
  DOC.blocks.push({ type: 'paragraph', text: words(n, 'tide') }, { type: 'heading', level: 3, text: `Sub ${i}` }, { type: 'paragraph', text: words(n >> 1, 'rope') });
});
const docFile = path.join(tmp, 'handbook.json');
fs.writeFileSync(docFile, JSON.stringify(DOC));

const page = (args = [], doc = DOC) => run(['render', '--format', 'html', '--standalone', ...args], JSON.stringify(doc));
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const sectionsOf = (html) => JSON.parse(html.match(/<script type="application\/json" id="pd-progress-sections">([\s\S]*?)<\/script>/)[1]);
const policyOf = (html) => html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
const hash = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;

test('--progress adds a progressbar with aria values and a "min left" note, its script allowed by hash', () => {
  const r = page(['--progress']);
  assert.equal(r.status, 0, r.stderr);
  const html = r.stdout;
  assert.match(html, /<div class="pd-progress-bar" id="pd-progress-bar" role="progressbar" aria-label="Reading progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">/);
  const total = sectionsOf(html).reduce((n, s) => n + s[1], 0);
  assert.ok(total > 5, 'the doc takes some minutes');
  assert.ok(html.includes(`<div class="pd-progress-left" id="pd-progress-left">${total} min left</div>`), 'the note starts at the whole doc');
  const scripts = scriptsOf(html);
  assert.equal(scripts.length, 2, 'the theme script and the progress script');
  assert.equal(scripts[1], PROGRESS_SCRIPT);
  assert.ok(policyOf(html).includes(`script-src ${scripts.map(hash).join(' ')};`), 'the policy allows both scripts by hash, nothing else');
  assert.match(PROGRESS_SCRIPT, /requestAnimationFrame/);
  assert.match(PROGRESS_SCRIPT, /setAttribute\('aria-valuenow'/);
  assert.match(PROGRESS_SCRIPT, /' min left'/);
  assert.doesNotThrow(() => new Function(PROGRESS_SCRIPT), 'the page script parses as a classic script');
  // Each section the note counts has its heading id on the page.
  for (const [id] of sectionsOf(html)) if (id !== null) assert.ok(html.includes(` id="${id}"`), `#${id} is on the page`);
});

test('the section minutes the page holds match stats --sections for the doc', () => {
  const r = run(['stats', docFile, '--sections', '--json']);
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  const stats = (out.docs ? out.docs[0] : out).sections;
  const held = sectionsOf(page(['--progress']).stdout);
  assert.equal(held.length, 6, 'the intro and five h2 sections');
  assert.deepEqual(held.map((s) => s[1]), stats.map((s) => s.minutes));
  assert.equal(held[0][0], null, 'the intro has no heading');
  assert.equal(held[3][0], 'night-runs', 'a heading keeps its own id');
  assert.ok(held.some((s) => s[1] > 1) && held.some((s) => s[1] === 1), 'long and short sections');
});

test('the script holds no doc text and no storage, cookie or network call', () => {
  const parts = progressParts(DOC);
  assert.equal(parts.script, PROGRESS_SCRIPT, 'one script for every doc');
  assert.ok(!PROGRESS_SCRIPT.includes(SECRET) && !PROGRESS_SCRIPT.includes('Crossing'), 'no doc text in the script');
  assert.ok(!parts.end.includes(SECRET), 'the data block holds ids and minutes, not the text');
  assert.doesNotMatch(PROGRESS_SCRIPT, /localStorage|sessionStorage|indexedDB|cookie|fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|navigator|location|postMessage|import\(/);
  assert.doesNotMatch(page(['--progress']).stdout, /<link |src="http/, 'nothing loads from elsewhere');
  const evil = { title: 'x', blocks: [{ type: 'heading', level: 2, id: '</script><script>alert(1)</script>', text: 'A' }, { type: 'paragraph', text: 'b' }] };
  const end = progressParts(evil).end;
  assert.equal(end.indexOf('</script'), end.length - '</script>'.length, 'an id cannot close the data block');
});

test('hidden with scripts off and in print, still when reduced motion is asked; --progress needs --standalone html', () => {
  const parts = progressParts(DOC);
  assert.match(parts.top, /^<div class="pd-progress" id="pd-progress" hidden>/, 'hidden until the script shows it');
  assert.match(parts.script, /box\.hidden = false;/);
  assert.match(parts.style, /@media print \{ \.pd-progress \{ display: none !important; \} \}/);
  assert.match(parts.style, /@media \(prefers-reduced-motion: no-preference\) \{ [^}]*transition/, 'the bar eases only when motion is welcome');
  const r = page(['--progress', '--print']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(parts.top) && r.stdout.includes(parts.style), 'the bar and its print rule are on a --print page');
  assert.equal(run(['render', '--format', 'html', '--progress'], JSON.stringify(DOC)).status, 2);
  assert.equal(run(['render', '--format', 'markdown', '--standalone', '--progress'], JSON.stringify(DOC)).status, 2);
});

test('with --search the two scripts share the one slot, both allowed by one hash', () => {
  const r = page(['--progress', '--search']);
  assert.equal(r.status, 0, r.stderr);
  const scripts = scriptsOf(r.stdout);
  assert.equal(scripts.length, 2);
  assert.equal(scripts[1], `${SEARCH_SCRIPT}\n${PROGRESS_SCRIPT}`);
  assert.ok(policyOf(r.stdout).includes(hash(scripts[1])));
  assert.match(r.stdout, /id="pd-search"/);
  assert.match(r.stdout, /id="pd-progress-bar"/);
});

test('meta.progress true turns it on; without it or the flag the page is unchanged', () => {
  const on = page([], { ...DOC, meta: { ...DOC.meta, progress: true } });
  assert.equal(on.status, 0, on.stderr);
  assert.equal(scriptsOf(on.stdout)[1], PROGRESS_SCRIPT);
  const plain = page();
  assert.equal(plain.status, 0, plain.stderr);
  assert.doesNotMatch(plain.stdout, /pd-progress/);
  assert.equal(scriptsOf(plain.stdout).length, 1, 'the theme script only');
  assert.equal(policyOf(plain.stdout), standalonePolicy);
  assert.equal(page([], { ...DOC, meta: { ...DOC.meta, progress: 'yes' } }).stdout, plain.stdout, 'only true turns it on');
  assert.doesNotMatch(run(['render', '--format', 'html'], JSON.stringify({ ...DOC, meta: { ...DOC.meta, progress: true } })).stdout, /pd-progress/, 'a fragment never gets it');
});
