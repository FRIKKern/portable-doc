// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone on a long doc: the page remembers where the reader stopped. Over 3,000 words the
// page holds the resume bar and script, a short page does not, meta.resume true or false decides; the store keeps only
// a heading id under the page's path and does nothing when storage throws; the script holds no doc text and sends nothing.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { RESUME_SCRIPT, RESUME_WORDS, resumeOffer, resumeParts, resumeStore, wantsResume } from './render-resume.js';
import { standalonePolicy } from './shared.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const SECRET = 'Quillharbour';
const words = (n) => Array.from({ length: n }, (_, i) => `mooring${i % 9}`).join(' ');
// `sections` sections, each a heading and a paragraph of `each` words.
const docOf = (sections, each, meta) => ({
  title: 'Lock keeper manual',
  ...(meta ? { meta } : {}),
  blocks: [{ type: 'paragraph', text: SECRET }].concat(...Array.from({ length: sections }, (_, i) => [{ type: 'heading', level: 2, text: `Gate ${i}` }, { type: 'paragraph', text: words(each) }])),
});
const LONG = docOf(40, 125); // about 5,000 words
const SHORT = docOf(5, 100); // about 500 words

const page = (doc) => run(['render', '--format', 'html', '--standalone'], JSON.stringify(doc));
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const policyOf = (html) => html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
const hash = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;

test('a 5,000-word page holds the bar and the script, allowed by hash; a 500-word page does not', () => {
  assert.equal(wantsResume(LONG), true);
  assert.equal(wantsResume(SHORT), false);
  const r = page(LONG);
  assert.equal(r.status, 0, r.stderr);
  const parts = resumeParts();
  assert.ok(r.stdout.includes(`${parts.top}\n<main>`), 'the bar sits before <main>');
  assert.match(parts.top, /^<div class="pd-resume" id="pd-resume" role="region" aria-label="Resume reading" hidden>Continue where you left off: <a href="#"><\/a><button type="button">Dismiss<\/button><\/div>$/);
  const scripts = scriptsOf(r.stdout);
  assert.equal(scripts.length, 2, 'the theme script and the resume script');
  assert.equal(scripts[1], RESUME_SCRIPT);
  assert.ok(policyOf(r.stdout).includes(`script-src ${scripts.map(hash).join(' ')};`));
  assert.match(r.stdout, / id="gate-0"/, 'headings get ids to come back to');
  const short = page(SHORT);
  assert.equal(short.status, 0, short.stderr);
  assert.doesNotMatch(short.stdout, /pd-resume/);
  assert.equal(scriptsOf(short.stdout).length, 1, 'the theme script only');
  assert.equal(policyOf(short.stdout), standalonePolicy);
  assert.doesNotMatch(run(['render', '--format', 'html'], JSON.stringify(LONG)).stdout, /pd-resume/, 'a fragment never gets it');
});

test('meta.resume false removes it from a long page, true adds it to a short one', () => {
  const off = page(docOf(40, 125, { resume: false }));
  assert.equal(off.status, 0, off.stderr);
  assert.doesNotMatch(off.stdout, /pd-resume/);
  assert.equal(scriptsOf(off.stdout).length, 1);
  const on = page(docOf(5, 100, { resume: true }));
  assert.equal(on.status, 0, on.stderr);
  assert.equal(scriptsOf(on.stdout)[1], RESUME_SCRIPT);
  assert.equal(wantsResume(docOf(5, 100, { resume: 'yes' })), false, 'only true turns it on');
  assert.equal(RESUME_WORDS, 3000);
});

// A storage that keeps what it is given, and one that throws on every use, as a browser with storage blocked does.
const memory = () => {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const blocked = () => {
  throw new Error('SecurityError: storage is blocked');
};

test('the store keeps only a heading id under the page path and reads it back to build the bar', () => {
  const s = memory();
  const store = resumeStore(() => s, '/guide/manual.html');
  assert.equal(store.load(), null);
  assert.equal(store.save('gate-12'), true);
  assert.deepEqual([...s.m], [['pd-resume:/guide/manual.html', 'gate-12']], 'one key, the page path; one value, the id');
  assert.equal(resumeStore(() => s, '/other.html').load(), null, 'another page has its own place');
  const find = (id) => (id === 'gate-12' ? { textContent: '  Gate\n 12 ' } : null);
  assert.deepEqual(resumeOffer(store, find), { id: 'gate-12', heading: 'Gate 12' });
  assert.equal(resumeOffer(store, () => null), null, 'a heading no longer on the page offers nothing');
  assert.equal(store.save(''), false);
  assert.equal(store.clear(), true);
  assert.equal(s.m.size, 0, 'dismiss forgets the place');
  assert.equal(resumeOffer(store, find), null);
});

test('with storage blocked the store does nothing and throws nothing', () => {
  for (const get of [blocked, () => ({ getItem: blocked, setItem: blocked, removeItem: blocked })]) {
    const store = resumeStore(get, '/manual.html');
    assert.equal(store.save('gate-1'), false);
    assert.equal(store.load(), null);
    assert.equal(store.clear(), false);
    assert.equal(resumeOffer(store, () => ({ textContent: 'Gate 1' })), null);
  }
});

// The page script against a small stand-in for the page: the bar shows the stored heading, Dismiss forgets it, and a
// visit with a #anchor shows nothing.
const runScript = ({ stored, hash: anchor = '' }) => {
  const s = memory();
  if (stored) s.setItem('pd-resume:/manual.html', stored);
  const on = {};
  const el = () => ({ attrs: {}, textContent: '', hidden: true, setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(type, fn) { this.on = fn; } });
  const link = el();
  const button = el();
  const bar = { hidden: true, querySelector: (q) => (q === 'a' ? link : button) };
  const heads = ['gate-0', 'gate-1'].map((id, i) => ({ id, textContent: `Gate ${i}`, getBoundingClientRect: () => ({ top: i === 0 ? -50 : 400 }) }));
  const document = { getElementById: (id) => (id === 'pd-resume' ? bar : heads.find((h) => h.id === id) ?? null), querySelectorAll: () => heads };
  const window = { localStorage: s, location: { pathname: '/manual.html', hash: anchor }, addEventListener: (type, fn) => { on[type] = fn; }, setTimeout: (fn) => fn() };
  new Function('window', 'document', RESUME_SCRIPT)(window, document);
  return { s, bar, link, button, on };
};

test('the page script shows the stored heading, keeps the last heading passed and forgets on Dismiss', () => {
  const page1 = runScript({ stored: 'gate-1' });
  assert.equal(page1.bar.hidden, false);
  assert.equal(page1.link.attrs.href, '#gate-1');
  assert.equal(page1.link.textContent, 'Gate 1', 'the heading is read from the page');
  page1.button.on();
  assert.equal(page1.bar.hidden, true);
  assert.equal(page1.s.m.size, 0);
  page1.on.scroll();
  assert.deepEqual([...page1.s.m], [['pd-resume:/manual.html', 'gate-0']], 'the last heading above the window is kept');
  assert.equal(runScript({ stored: 'gate-1', hash: '#gate-0' }).bar.hidden, true, 'a #anchor wins');
  assert.equal(runScript({}).bar.hidden, true, 'nothing stored, no bar');
});

test('the script holds no doc text and makes no network call or cookie; the bar is hidden in print', () => {
  assert.ok(!RESUME_SCRIPT.includes(SECRET) && !RESUME_SCRIPT.includes('Gate') && !RESUME_SCRIPT.includes('mooring'), 'no doc text');
  assert.doesNotMatch(RESUME_SCRIPT, /fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|cookie|postMessage|import\(|sessionStorage|indexedDB/);
  assert.doesNotThrow(() => new Function(RESUME_SCRIPT), 'the page script parses as a classic script');
  assert.equal(resumeParts().script, RESUME_SCRIPT, 'one script for every doc');
  assert.match(resumeParts().style, /@media print \{ \.pd-resume \{ display: none !important; \} \}/);
  const r = page(LONG);
  assert.doesNotMatch(r.stdout, /<link |src="http/, 'nothing loads from elsewhere');
});
