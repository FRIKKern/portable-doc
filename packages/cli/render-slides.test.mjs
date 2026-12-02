import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// portable-doc render --format slides: one offline HTML deck, a slide per top-level section.

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-slides-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const talk = {
  title: 'Harbour talk',
  blocks: [
    para('Notes from the quay.'),
    { type: 'heading', level: 2, text: 'Tides' },
    para('The tide turns at noon.'),
    { type: 'heading', level: 3, text: 'Spring tides' },
    para('Higher at full moon.'),
    { type: 'heading', level: 2, text: 'Boats' },
    para('Twelve moorings.'),
    { type: 'heading', level: 2, text: 'Weather' },
    para('Wind from the west.'),
  ],
};
const count = (s, part) => s.split(part).length - 1;

test('render --format slides -o writes a title slide and one slide per top-level heading, the CSS and key script inline', () => {
  const file = path.join(tmp, 'talk.json');
  const out = path.join(tmp, 'talk.html');
  fs.writeFileSync(file, JSON.stringify(talk));
  const r = run(['render', file, '--format', 'slides', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '', 'no slide is too long');
  const page = fs.readFileSync(out, 'utf8');
  assert.match(page, /^<!doctype html>\n<html lang="en">/);
  assert.equal(count(page, '<section class="slide">'), 4, 'the intro, then Tides, Boats and Weather');
  assert.match(page, /<title>Harbour talk<\/title>/);
  assert.match(page, /<section class="slide"><div class="bp-paper-surface"><h1>Harbour talk<\/h1><p>Notes from the quay\.<\/p>/, 'the title slide holds the doc title');
  assert.match(page, /Spring tides<\/h3>[\s\S]*?Higher at full moon\.[\s\S]*?<\/section>\n<section class="slide">[^\n]*Boats/, 'a level 3 heading stays on the slide above it');
  const css = fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8');
  assert.ok(page.includes(css.trim()), 'paper-surface.css is inline');
  assert.match(page, /@media print\{[^}]*break-after:page/, 'print gives one slide per page');
  for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', "' '", 'Home', 'End', 'location.hash']) assert.ok(page.includes(key), key);
  assert.doesNotMatch(page, /<link\b|<script\s+src=/, 'nothing loads from elsewhere');
});

test('the deck carries a Content-Security-Policy whose script hash is the one inline script', () => {
  const r = run(['render', '--format', 'slides'], JSON.stringify(talk));
  assert.equal(r.status, 0, r.stderr);
  const meta = r.stdout.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(meta, 'the page holds a Content-Security-Policy meta tag');
  const policy = Object.fromEntries(meta[1].split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));
  const scripts = [...r.stdout.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1, 'one inline script: the keys');
  assert.deepEqual(policy['script-src'], [`'sha256-${crypto.createHash('sha256').update(scripts[0]).digest('base64')}'`]);
  assert.deepEqual(policy['default-src'], ["'none'"]);
  assert.deepEqual(policy['style-src'], ["'unsafe-inline'"]);
});

test('--heading-level 3 starts a slide at each heading of level 3 or above', () => {
  const r = run(['render', '--format', 'slides', '--heading-level', '3'], JSON.stringify(talk));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(count(r.stdout, '<section class="slide">'), 5, 'Spring tides gets its own slide');
  const one = run(['render', '--format', 'slides', '--heading-level', '1'], JSON.stringify(talk));
  assert.equal(count(one.stdout, '<section class="slide">'), 1, 'no level 1 heading: the whole doc is the title slide');
});

test('a slide too long to show is kept whole and named on stderr with its word count', () => {
  const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
  const doc = { blocks: [{ type: 'heading', level: 2, text: 'Short' }, para('Fine.'), { type: 'heading', level: 2, text: 'Long' }, para(long)] };
  const r = run(['render', '--format', 'slides'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /^<stdin>: slide 2 "Long" holds 201 words, more than a slide shows \(about 120\); it is kept whole, not cut\n$/);
  assert.ok(r.stdout.includes('word199'), 'the last word is still on the slide');
});

test('lang and dir come from meta; --heading-level needs slides and a level from 1 to 6', () => {
  const r = run(['render', '--format', 'slides'], JSON.stringify({ meta: { lang: 'ar', dir: 'rtl' }, blocks: talk.blocks }));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<html lang="ar" dir="rtl">/);
  const html = run(['render', '--format', 'html', '--heading-level', '2'], JSON.stringify(talk));
  assert.equal(html.status, 2);
  assert.match(html.stderr, /--heading-level is for --format slides/);
  const bad = run(['render', '--format', 'slides', '--heading-level', '7'], JSON.stringify(talk));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--heading-level must be a whole number from 1 to 6, not "7"/);
});
