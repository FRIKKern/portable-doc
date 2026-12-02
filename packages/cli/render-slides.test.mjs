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
    para('Moor them fore and aft.'),
    { type: 'heading', level: 2, text: 'Weather' },
    para('Wind from the west.'),
  ],
};
const css = fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8');
const count = (s, part) => s.split(part).length - 1;
const write = (name, doc) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, JSON.stringify(doc));
  return file;
};

test('render --format slides writes one deck: a title slide, then a slide per top-level section', () => {
  const out = path.join(tmp, 'talk.html');
  const r = run(['render', write('talk.json', talk), '--format', 'slides', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '', 'no slide runs over');
  const page = fs.readFileSync(out, 'utf8');
  assert.match(page, /^<!doctype html>\n<html lang="nb" dir="ltr">/);
  assert.equal(count(page, '<section class="slide">'), 4);
  const slides = page.split('<section class="slide">').slice(1);
  assert.match(slides[0], /<h1>Harbour talk<\/h1>.*An intro before any heading\./s, 'the title slide under the doc title');
  assert.match(slides[1], /Tides<\/h2>.*Spring tides<\/h3>.*Higher at full moon\./s, 'a level 3 heading stays on its slide');
  assert.doesNotMatch(slides[1], /Boats/);
  assert.match(slides[3], /Wind from the west\./);
  assert.match(page, /<title>Harbour talk<\/title>/);
  assert.ok(css.length > 0 && page.includes(css.trim()), 'paper-surface.css is inline');
  assert.doesNotMatch(page, /<link\b|<script\s+src=/, 'nothing fetched');
  assert.match(page, /@media print\{[^}]*\.slide\{[^}]*break-after:page/, 'a slide per printed page');
});

test('the Content-Security-Policy allows the one inline script by its hash', () => {
  const r = run(['render', write('csp.json', talk), '--format', 'slides']);
  assert.equal(r.status, 0, r.stderr);
  const scripts = [...r.stdout.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(r.stdout)?.[1];
  assert.ok(policy, 'a policy');
  const hash = crypto.createHash('sha256').update(scripts[0]).digest('base64');
  assert.match(policy, new RegExp(`script-src 'sha256-${hash.replace(/[+/=]/g, '\\$&')}';`));
  assert.match(policy, /default-src 'none'/);
  for (const key of ["'ArrowRight'", "'PageDown'", "'Home'", "'End'", "' '", 'location.hash']) assert.ok(scripts[0].includes(key), key);
});

test('--heading-level 3 starts a slide at each heading of level 3 or higher', () => {
  const r = run(['render', write('level.json', talk), '--format', 'slides', '--heading-level', '3']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(count(r.stdout, '<section class="slide">'), 5);
  const slides = r.stdout.split('<section class="slide">').slice(1);
  assert.doesNotMatch(slides[1], /Spring tides/);
  assert.match(slides[2], /Spring tides<\/h3>/);
});

test('an overlong slide is named on stderr with its word count, and kept whole', () => {
  const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
  const doc = { blocks: [{ type: 'heading', level: 2, text: 'Short' }, para('Brief.'), { type: 'heading', level: 2, text: 'Long one' }, para(long)] };
  const r = run(['render', write('long.json', doc), '--format', 'slides']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /long\.json: slide 2 "Long one" has 202 words \(over 150\) and may not fit one screen/);
  assert.equal(r.stderr.trim().split('\n').length, 1, 'only the long slide');
  assert.ok(r.stdout.includes('word199'), 'not cut');
});

test('--heading-level is for --format slides, and a level from 1 to 6', () => {
  const file = write('usage.json', talk);
  const html = run(['render', file, '--format', 'html', '--heading-level', '2']);
  assert.equal(html.status, 2);
  assert.match(html.stderr, /--heading-level is for --format slides/);
  const bad = run(['render', file, '--format', 'slides', '--heading-level', '7']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--heading-level must be a whole number from 1 to 6, not "7"/);
});
