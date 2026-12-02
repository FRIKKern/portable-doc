// render --format slides: one offline HTML deck, a slide per top-level section (or per heading down to
// --heading-level), the CSS and one script inline under a policy that lets only that script run.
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
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: path.join(here, '..', '..'), input, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-slides-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const css = fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8');
const para = (text) => ({ type: 'paragraph', text });
// Synthetic: an intro paragraph, then three h2 sections with an h3 in each.
const talk = {
  title: 'Harbour talk',
  meta: { lang: 'nb', dir: 'ltr' },
  blocks: [
    para('Welcome to the harbour.'),
    ...['Tides', 'Boats', 'Weather'].flatMap((name) => [
      { type: 'heading', level: 2, text: name },
      para(`${name} matter.`),
      { type: 'heading', level: 3, text: `${name} in detail` },
      para(`More on ${name.toLowerCase()}.`),
    ]),
  ],
};
const slides = (html) => html.split('<section class="slide">').length - 1;

test('render --format slides -o writes one deck: a title slide, then a slide per h2, the CSS inline', () => {
  const file = path.join(tmp, 'talk.json');
  const out = path.join(tmp, 'talk.html');
  fs.writeFileSync(file, JSON.stringify(talk));
  const r = run(['render', file, '--format', 'slides', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '', 'no slide is long');
  const page = fs.readFileSync(out, 'utf8');
  assert.match(page, /^<!doctype html>\n<html lang="nb" dir="ltr">/);
  assert.equal(slides(page), 4);
  assert.match(page, /<title>Harbour talk<\/title>/);
  const first = page.split('<section class="slide">')[1];
  assert.match(first, /^<div class="bp-paper-surface"><h1 class="slide-title">Harbour talk<\/h1>\n[\s\S]*Welcome to the harbour\./, 'the title slide: the doc title, then the intro');
  assert.doesNotMatch(first, /Tides/);
  const second = page.split('<section class="slide">')[2];
  assert.match(second, /<h2>Tides<\/h2>[\s\S]*<h3>Tides in detail<\/h3>/, 'an h3 stays on its h2 slide');
  assert.doesNotMatch(second, /Boats/);
  assert.ok(page.includes(css.trim()), 'paper-surface.css inline');
  assert.doesNotMatch(page, /<link\b|<script\s+src=/, 'nothing fetched');
  assert.match(page, /@media print\{\.slide\{[^}]*break-after:page/, 'a slide per printed page');
  for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', "' '", 'Home', 'End', 'location.hash']) assert.ok(page.includes(key), key);
});

test('the deck carries a Content-Security-Policy whose script hash is its one inline script', () => {
  const r = run(['render', '--format', 'slides'], JSON.stringify(talk));
  assert.equal(r.status, 0, r.stderr);
  const meta = r.stdout.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(meta, 'a Content-Security-Policy meta tag');
  const policy = Object.fromEntries(meta[1].split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));
  const scripts = [...r.stdout.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  assert.deepEqual(policy['script-src'], [`'sha256-${crypto.createHash('sha256').update(scripts[0]).digest('base64')}'`]);
  assert.deepEqual(policy['default-src'], ["'none'"]);
  assert.deepEqual(policy['style-src'], ["'unsafe-inline'"]);
});

test('--heading-level 3 starts a slide at each h2 and h3; it is for --format slides alone, 1 to 6', () => {
  const r = run(['render', '--format', 'slides', '--heading-level', '3'], JSON.stringify(talk));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(slides(r.stdout), 7);
  const third = r.stdout.split('<section class="slide">')[3];
  assert.match(third, /<h3>Tides in detail<\/h3>/);
  assert.doesNotMatch(third, /<h2>/);
  assert.equal(slides(run(['render', '--format', 'slides', '--heading-level', '1'], JSON.stringify(talk)).stdout), 1, 'no h1: the title slide alone');
  for (const [args, message] of [
    [['--format', 'html', '--heading-level', '2'], /--heading-level is for --format slides/],
    [['--format', 'slides', '--heading-level', '7'], /--heading-level must be 1 to 6, not "7"/],
  ]) {
    const bad = run(['render', ...args], JSON.stringify(talk));
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, message);
  }
});

test('a slide too long for a screen is kept whole and named on stderr by its word count', () => {
  const words = Array.from({ length: 200 }, () => 'tide').join(' ');
  const doc = { blocks: [{ type: 'heading', level: 2, text: 'Short' }, para('One line.'), { type: 'heading', level: 2, text: 'Long' }, para(words)] };
  const r = run(['render', '--format', 'slides'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '<stdin>: slide 2 "Long" holds 201 words, more than 150; it may overflow the screen and is not cut\n');
  assert.ok(r.stdout.includes(words), 'not cut');
  assert.equal(slides(r.stdout), 2);
});
