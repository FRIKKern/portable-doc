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
const count = (s, part) => s.split(part).length - 1;

const para = (text) => ({ type: 'paragraph', text });
const talk = {
  title: 'Harbour talk',
  blocks: [
    para('A short talk about the harbour.'),
    { type: 'heading', level: 2, text: 'Tides' },
    para('The tide turns at noon.'),
    { type: 'heading', level: 3, text: 'Spring tides' },
    para('Twice a month they run high.'),
    { type: 'heading', level: 2, text: 'Boats' },
    para('Moor on the east wall.'),
    { type: 'heading', level: 2, text: 'Weather' },
    para('Fog comes in from the west.'),
  ],
};

test('render --format slides -o writes one deck: a title slide, then a slide per top-level section', () => {
  const file = path.join(tmp, 'talk.json');
  const out = path.join(tmp, 'talk.html');
  fs.writeFileSync(file, JSON.stringify(talk));
  const r = run(['render', file, '--format', 'slides', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const page = fs.readFileSync(out, 'utf8');
  assert.match(page, /^<!doctype html>\n<html lang="en">/);
  assert.equal(count(page, '<section class="slide">'), 4);
  assert.match(page, /<title>Harbour talk<\/title>/);
  assert.match(page, /<section class="slide"><div class="bp-paper-surface"><h1>Harbour talk<\/h1>\n[^]*A short talk/, 'the title slide holds the doc title');
  assert.match(page, /<h3>Spring tides<\/h3>/, 'a level 3 heading stays on its slide');
  assert.doesNotMatch(page, /<link\b|<script\s+src=/, 'nothing fetched');
});

test('the deck runs only its own key script, by its hash, and moves by arrows, space, page keys, Home and End', () => {
  const r = run(['render', '--format', 'slides'], JSON.stringify(talk));
  assert.equal(r.status, 0, r.stderr);
  const meta = r.stdout.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(meta, 'the deck holds a Content-Security-Policy meta tag');
  const policy = Object.fromEntries(meta[1].split(';').map((d) => d.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));
  const scripts = [...r.stdout.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  assert.deepEqual(policy['script-src'], [`'sha256-${crypto.createHash('sha256').update(scripts[0]).digest('base64')}'`]);
  assert.deepEqual(policy['default-src'], ["'none'"]);
  for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', 'Home', 'End', "' '"]) assert.ok(scripts[0].includes(key), key);
  assert.match(scripts[0], /location\.hash/, 'the slide number is the URL hash');
});

test('the deck prints a slide per page', () => {
  const r = run(['render', '--format', 'slides'], JSON.stringify(talk));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /@media print\{\.slide\{[^}]*break-after:page/);
});

test('--heading-level 3 starts a slide at each level 3 heading too', () => {
  const r = run(['render', '--format', 'slides', '--heading-level', '3'], JSON.stringify(talk));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(count(r.stdout, '<section class="slide">'), 5);
  const one = run(['render', '--format', 'slides', '--heading-level', '1'], JSON.stringify(talk));
  assert.equal(count(one.stdout, '<section class="slide">'), 1, 'no level 1 heading: one title slide');
});

test('--heading-level outside 1 to 6, or with another format, is a usage error', () => {
  const bad = run(['render', '--format', 'slides', '--heading-level', '7'], JSON.stringify(talk));
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--heading-level must be a whole number from 1 to 6, not "7"/);
  const html = run(['render', '--format', 'html', '--heading-level', '2'], JSON.stringify(talk));
  assert.equal(html.status, 2);
  assert.match(html.stderr, /--heading-level is for --format slides/);
});

test('a slide over 150 words is named on stderr by its word count and kept whole', () => {
  const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
  const doc = { blocks: [...talk.blocks, { type: 'heading', level: 2, text: 'Long one' }, para(long)] };
  const r = run(['render', '--format', 'slides'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  const line = r.stderr.match(/^<stdin>: slide 5 "Long one" has (\d+) words, more than 150 fit on a screen; it is kept whole/m);
  assert.ok(line, r.stderr);
  assert.ok(Number(line[1]) >= 200, line[1]);
  assert.equal(count(r.stderr, '\n'), 1, 'only the long slide');
  assert.ok(r.stdout.includes(long), 'not cut');
});

test('the deck takes lang and dir from meta as the page writer does', () => {
  const r = run(['render', '--format', 'slides'], JSON.stringify({ ...talk, meta: { lang: 'ar', dir: 'rtl' } }));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<html lang="ar" dir="rtl">/);
});
