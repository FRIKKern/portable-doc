import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { stylesheet } from './shared.js';
import { SLIDE_WORDS } from './slides.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-slides-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const built = stylesheet() !== null;
const skip = !built && '@portable-doc/react is not built';

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const talk = {
  title: 'Tides',
  blocks: [
    para('A short talk about the sea.'),
    { type: 'heading', level: 2, text: 'High water' },
    para('It comes twice a day.'),
    { type: 'heading', level: 3, text: 'Spring tides' },
    para('Bigger at full moon.'),
    { type: 'heading', level: 2, text: 'Low water' },
    para('It goes out too.'),
    { type: 'heading', level: 2, text: 'Charts' },
    para('Read them before you sail.'),
  ],
};
const count = (s, part) => s.split(part).length - 1;

const render = (doc, ...args) => {
  const file = path.join(tmp, `doc-${crypto.randomUUID()}.json`);
  fs.writeFileSync(file, JSON.stringify(doc));
  return spawnSync(process.execPath, [bin, 'render', file, '--format', 'slides', ...args], { cwd: root, encoding: 'utf8' });
};

test('render --format slides writes a title slide and one slide per top-level heading, offline and printable', { skip }, () => {
  const out = path.join(tmp, 'talk.html');
  const r = render(talk, '-o', out);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const html = fs.readFileSync(out, 'utf8');
  assert.equal(count(html, '<section class="slide">'), 4, 'the intro, then three h2 sections');
  assert.match(html, /<title>Tides<\/title>/);
  assert.match(html, /<section class="slide"><div class="bp-paper-surface"><h1[^>]*>[^<]*(?:<[^/][^>]*>)*Tides/, 'the title slide opens with the doc title');
  assert.ok(html.indexOf('Spring tides') < html.indexOf('Low water'), 'an h3 stays on its slide');
  assert.ok(html.includes(String(stylesheet())), 'paper-surface.css inline');
  assert.doesNotMatch(html, /<link\b|<script\s+src=/, 'nothing fetched');
  assert.match(html, /@media print\{\.slide\{[^}]*break-after:page/, 'a slide per printed page');
  for (const key of ['ArrowRight', 'PageDown', 'Home', 'End', "' '", 'location.hash']) assert.ok(html.includes(key), key);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  const hash = crypto.createHash('sha256').update(scripts[0]).digest('base64');
  const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  assert.match(policy, /default-src 'none'/);
  assert.equal(policy.match(/script-src ([^;]+)/)[1], `'sha256-${hash}'`, 'only the inline script runs');
});

test('--heading-level 3 starts a slide at each heading of level 3 or above', { skip }, () => {
  const r = render(talk, '--heading-level', '3');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(count(r.stdout, '<section class="slide">'), 5);
  const two = render(talk, '--heading-level', '2');
  assert.equal(count(two.stdout, '<section class="slide">'), 4);
});

test('a slide over the word limit is kept whole and named on stderr with its word count', { skip }, () => {
  const long = Array.from({ length: SLIDE_WORDS + 10 }, (_, i) => `word${i}`).join(' ');
  const doc = { blocks: [{ type: 'heading', level: 2, text: 'Short' }, para('Fine.'), { type: 'heading', level: 2, text: 'Long one' }, para(long)] };
  const r = render(doc);
  assert.equal(r.status, 0, r.stderr);
  const words = Number(r.stderr.match(/slide 2 "Long one" holds (\d+) words/)?.[1]);
  assert.ok(words >= SLIDE_WORDS + 10, r.stderr);
  assert.doesNotMatch(r.stderr, /Short/);
  assert.ok(r.stdout.includes(`word${SLIDE_WORDS + 9}`), 'not cut');
});

test('lang and dir come from meta', { skip }, () => {
  const r = render({ meta: { lang: 'ar', dir: 'rtl' }, blocks: talk.blocks });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<html lang="ar" dir="rtl">/);
  assert.match(render({ meta: { lang: '"><x', dir: 'up' }, blocks: talk.blocks }).stdout, /<html lang="en">/);
});

test('--heading-level is for --format slides, 1 to 6', () => {
  const file = path.join(tmp, 'flags.json');
  fs.writeFileSync(file, JSON.stringify(talk));
  const run = (...args) => spawnSync(process.execPath, [bin, 'render', file, ...args], { cwd: root, encoding: 'utf8' });
  const html = run('--format', 'html', '--heading-level', '2');
  assert.equal(html.status, 2);
  assert.match(html.stderr, /--heading-level is for --format slides/);
  const seven = run('--format', 'slides', '--heading-level', '7');
  assert.equal(seven.status, 2);
  assert.match(seven.stderr, /--heading-level must be 1 to 6, not "7"/);
});
