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

const para = (text) => ({ type: 'paragraph', text });
const section = (name) => [{ type: 'heading', level: 2, text: name }, para(`About ${name}.`), { type: 'heading', level: 3, text: `${name} detail` }, para('More.')];
const talk = { title: 'Harbour talk', meta: { lang: 'nb', dir: 'ltr' }, blocks: [para('A short talk.'), ...section('Tides'), ...section('Boats'), ...section('Weather')] };
const slides = (html) => html.split('<section class="slide">').length - 1;

test('render --format slides -o writes one deck: a title slide, then a slide per top-level heading', () => {
  const file = path.join(tmp, 'talk.json');
  const out = path.join(tmp, 'talk.html');
  fs.writeFileSync(file, JSON.stringify(talk));
  const r = run(['render', file, '--format', 'slides', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const page = fs.readFileSync(out, 'utf8');
  assert.match(page, /^<!doctype html>\n<html lang="nb" dir="ltr">/);
  assert.equal(slides(page), 4);
  assert.match(page, /<title>Harbour talk<\/title>/);
  assert.match(page, /<section class="slide"><div class="bp-paper-surface"><h1>Harbour talk<\/h1>[^]*?A short talk\.[^]*?<\/section>\n<section class="slide"><div class="bp-paper-surface"><h2[^>]*>Tides<\/h2>/);
  assert.match(page, /Weather detail<\/h3>/, 'a smaller heading stays on its slide');
  assert.match(page, /@media print\{[^}]*break-after:page/);
  for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', 'Home', 'End', "k===' '"]) assert.ok(page.includes(key), key);
  assert.match(page, /location\.hash/);
  assert.doesNotMatch(page, /<link\b|<script\s+src=/, 'nothing fetched');
});

test('the deck\'s Content-Security-Policy allows its one inline script by hash, and nothing else', () => {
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

test('--heading-level 3 starts a slide at each level 3 heading too', () => {
  const r = run(['render', '--format', 'slides', '--heading-level', '3'], JSON.stringify(talk));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(slides(r.stdout), 7);
  for (const [args, message] of [
    [['--format', 'html', '--heading-level', '3'], /--heading-level is for --format slides/],
    [['--format', 'slides', '--heading-level', '7'], /--heading-level must be a whole number from 1 to 6, not "7"/],
  ]) {
    const bad = run(['render', ...args], JSON.stringify(talk));
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, message);
  }
});

test('a slide too long for a screen is kept whole and named on stderr by its words', () => {
  const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
  const r = run(['render', '--format', 'slides'], JSON.stringify([{ type: 'heading', level: 2, text: 'Short' }, para('Fine.'), { type: 'heading', level: 2, text: 'Long' }, para(long)]));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /^<stdin>: slide 2 "Long" has 201 words, more than about 150 fit on a screen; it is kept whole/);
  assert.doesNotMatch(r.stderr, /Short/);
  assert.ok(r.stdout.includes('word199'), 'not cut');
});
