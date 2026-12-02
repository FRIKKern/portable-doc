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
    para('Small ones moor inside.'),
    { type: 'heading', level: 2, text: 'Weather' },
    para('Wind from the west.'),
  ],
};
const file = path.join(tmp, 'talk.json');
fs.writeFileSync(file, JSON.stringify(talk));

test('render --format slides writes one deck: a title slide, then a slide per top-level heading', () => {
  const out = path.join(tmp, 'talk.html');
  const r = run(['render', file, '--format', 'slides', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const page = fs.readFileSync(out, 'utf8');
  assert.match(page, /^<!doctype html>\n<html lang="nb" dir="ltr">/);
  assert.equal(count(page, '<section class="slide">'), 4);
  assert.match(page, /<title>Harbour talk<\/title>/);
  assert.match(page, /<section class="slide"><div class="bp-paper-surface"><h1>Harbour talk<\/h1><p\b[^>]*>An intro before any heading\./);
  assert.match(page, /<h3>Spring tides<\/h3>[^]*?<\/section>\n<section class="slide"><div class="bp-paper-surface"><h2>Boats<\/h2>/, 'a level 3 heading stays on its slide');
  assert.doesNotMatch(page, /<link\b|<script\s+src=/, 'nothing fetched');
  assert.match(page, /@media print\{[^}]*break-after:page/, 'a slide per printed page');
  for (const key of ['ArrowRight', 'PageDown', 'Home', 'End', "' '", 'location.hash']) assert.ok(page.includes(key), key);
});

test('the Content-Security-Policy runs the inline script by its hash and loads nothing else', () => {
  const page = run(['render', file, '--format', 'slides']).stdout;
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(page)?.[1];
  assert.ok(policy, 'a policy');
  const scripts = [...page.matchAll(/<script>([^]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  const hash = crypto.createHash('sha256').update(scripts[0]).digest('base64');
  assert.match(policy, new RegExp(`script-src 'sha256-${hash.replace(/[+/]/g, '\\$&')}';`));
  assert.match(policy, /default-src 'none'/);
});

test('--heading-level 3 starts a slide at level 3 headings too; it is for slides only, 1 to 6', () => {
  const r = run(['render', file, '--format', 'slides', '--heading-level', '3']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(count(r.stdout, '<section class="slide">'), 5);
  assert.equal(run(['render', file, '--format', 'html', '--heading-level', '3']).status, 2);
  const bad = run(['render', file, '--format', 'slides', '--heading-level', '7']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--heading-level must be a whole number from 1 to 6, not "7"/);
});

test('an overlong slide is named on stderr by its word count, and kept whole', () => {
  const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
  const doc = [{ type: 'heading', level: 2, text: 'Short' }, para('Fine.'), { type: 'heading', level: 2, text: 'Crowded' }, para(long)];
  const r = run(['render', '-', '--format', 'slides'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /slide 2 "Crowded" has 201 words, more than about 150 fit one screen/);
  assert.doesNotMatch(r.stderr, /Short/);
  assert.ok(r.stdout.includes('word199'), 'not cut');
});
