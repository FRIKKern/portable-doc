import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-slides-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
const count = (s, part) => s.split(part).length - 1;
const para = (text) => ({ type: 'paragraph', text });
const h = (level, text) => ({ type: 'heading', level, text });

const talk = {
  title: 'A talk',
  meta: { lang: 'nb', dir: 'ltr' },
  blocks: [para('An intro.'), h(2, 'One'), para('first'), h(3, 'One more'), para('nested'), h(2, 'Two'), para('second'), h(2, 'Three'), h(3, 'Three more'), para('third')],
};
const write = (name, doc) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, JSON.stringify(doc));
  return file;
};

test('render --format slides writes a title slide and one slide per top-level section, offline', () => {
  const out = path.join(tmp, 'talk.html');
  const r = run(['render', write('talk.json', talk), '--format', 'slides', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const html = fs.readFileSync(out, 'utf8');
  assert.equal(count(html, '<section class="slide">'), 4);
  assert.match(html, /<html lang="nb" dir="ltr">/);
  assert.match(html, /<title>A talk<\/title>/);
  assert.match(html, /<style>[\s\S]*?\.bp-paper-surface[\s\S]*?<\/style>/, 'paper-surface.css inline');
  assert.match(html, /@media print\{[^}]*break-after:page/);
  assert.doesNotMatch(html, /<link\b|<script\s+src=/, 'nothing fetched');
  for (const key of ['ArrowRight', 'PageDown', "'Home'", "'End'", 'location.hash']) assert.ok(html.includes(key), key);
  // The policy lets only the one inline script run, by its hash.
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)[1];
  assert.match(policy, /default-src 'none'/);
  assert.equal(/script-src ([^;]+)/.exec(policy)[1], `'sha256-${crypto.createHash('sha256').update(scripts[0]).digest('base64')}'`);
});

test('--heading-level 3 starts a slide at each heading of level 3 or above', () => {
  const r = run(['render', write('talk.json', talk), '--format', 'slides', '--heading-level', '3']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(count(r.stdout, '<section class="slide">'), 6);
  const one = run(['render', write('talk.json', talk), '--format', 'slides', '--heading-level', '1']);
  assert.equal(count(one.stdout, '<section class="slide">'), 1, 'no h1: the whole doc is the title slide');
});

test('a slide too long for a screen is kept whole and named on stderr by its word count', () => {
  const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
  const r = run(['render', write('long.json', [h(1, 'Short'), para('ok'), h(1, 'Long'), para(long)]), '--format', 'slides']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(count(r.stdout, '<section class="slide">'), 2);
  assert.ok(r.stdout.includes('word199'), 'not cut');
  assert.match(r.stderr, /^.*long\.json: slide 2 "Long" holds 201 words, over 150; it may not fit one screen\n$/);
});

test('--heading-level is for --format slides, a whole number from 1 to 6', () => {
  const file = write('talk.json', talk);
  for (const args of [['--heading-level', '2'], ['--format', 'slides', '--heading-level', '7'], ['--format', 'slides', '--heading-level', 'two']]) {
    const r = run(['render', file, ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--heading-level/);
  }
});
