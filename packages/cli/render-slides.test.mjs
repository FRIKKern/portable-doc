import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-slides-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const talk = {
  title: 'Harbour talk',
  meta: { lang: 'nb', dir: 'ltr' },
  blocks: [
    para('An intro before any heading.'),
    { type: 'heading', level: 2, text: 'Tides' },
    para('The tide turns at noon.'),
    { type: 'heading', level: 3, text: 'Spring tides' },
    para('Higher at full moon.'),
    { type: 'heading', level: 2, text: 'Boats' },
    para('Moored by the pier.'),
    { type: 'heading', level: 2, text: 'Weather' },
    para('Wind from the west.'),
  ],
};
const sections = (html) => html.split('<section class="slide">').length - 1;
const css = fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8');

test('render --format slides writes one deck: a title slide, then a slide per top-level section', () => {
  const file = path.join(tmp, 'talk.json');
  const out = path.join(tmp, 'talk.html');
  fs.writeFileSync(file, JSON.stringify(talk));
  const r = run(['render', '--format', 'slides', file, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const page = fs.readFileSync(out, 'utf8');
  assert.match(page, /^<!doctype html>\n<html lang="nb" dir="ltr">/);
  assert.equal(sections(page), 4);
  assert.match(page, /<title>Harbour talk<\/title>/);
  assert.match(page, /<section class="slide"><div class="bp-paper-surface"><h1>Harbour talk<\/h1><p>An intro before any heading\.<\/p>/);
  assert.match(page, /<h3>Spring tides<\/h3>/, 'a level 3 heading stays on its h2 slide');
  assert.ok(css.length > 0 && page.includes(css.trim()), 'paper-surface.css is inline');
  assert.match(page, /@media print\{[^\n]*break-after:page/);
  assert.match(page, /addEventListener\('keydown'/);
  for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', 'Home', 'End', "' '"]) assert.ok(page.includes(key), key);
  assert.match(page, /location\.hash/);
  assert.doesNotMatch(page, /<link\b|<script\s+src=/, 'nothing loads from elsewhere');
});

test('the deck\'s Content-Security-Policy lets only its one inline script run, by its hash', () => {
  const r = run(['render', '--format', 'slides'], JSON.stringify(talk));
  assert.equal(r.status, 0, r.stderr);
  const meta = r.stdout.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(meta, 'the page holds a Content-Security-Policy meta tag');
  const policy = Object.fromEntries(meta[1].split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));
  const scripts = [...r.stdout.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  assert.deepEqual(policy['script-src'], [`'sha256-${crypto.createHash('sha256').update(scripts[0]).digest('base64')}'`]);
  assert.deepEqual(policy['default-src'], ["'none'"]);
  assert.deepEqual(policy['style-src'], ["'unsafe-inline'"]);
});

test('--heading-level 3 starts a slide at the level 3 heading too', () => {
  const r = run(['render', '--format', 'slides', '--heading-level', '3'], JSON.stringify(talk));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(sections(r.stdout), 5);
});

test('a slide too long for one screen is kept whole and named on stderr by its word count', () => {
  const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
  const doc = { blocks: [...talk.blocks, { type: 'heading', level: 2, text: 'Long one' }, para(long)] };
  const r = run(['render', '--format', 'slides'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  const notice = r.stderr.match(/^<stdin>: slide 5 "Long one" holds (\d+) words, over 150; it may not fit one screen, kept whole\n$/);
  assert.ok(notice, r.stderr);
  assert.ok(Number(notice[1]) >= 200, notice[1]);
  assert.ok(r.stdout.includes('word199'), 'the slide is not cut');
});

test('--heading-level is for --format slides, 1 to 6; both are usage errors, exit 2', () => {
  const other = run(['render', '--format', 'html', '--heading-level', '2'], JSON.stringify(talk));
  assert.equal(other.status, 2);
  assert.match(other.stderr, /--heading-level is for --format slides/);
  const bad = run(['render', '--format', 'slides', '--heading-level', '7'], JSON.stringify(talk));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--heading-level must be 1 to 6, not "7"/);
});
