import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const count = (s, part) => s.split(part).length - 1;

// An intro paragraph, then three h2 sections with an h3 inside each.
const talk = {
  title: 'Talk',
  meta: { lang: 'nb', dir: 'ltr' },
  blocks: [
    para('Hello all.'),
    ...['One', 'Two', 'Three'].flatMap((name) => [
      { type: 'heading', level: 2, text: name },
      para(`About ${name}.`),
      { type: 'heading', level: 3, text: `${name} detail` },
      para(`More on ${name}.`),
    ]),
  ],
};

function render(doc, ...args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-slides-'));
  const file = path.join(dir, 'talk.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  const r = spawnSync(process.execPath, [bin, 'render', file, '--format', 'slides', '-o', path.join(dir, 'talk.html'), ...args], { encoding: 'utf8' });
  return { ...r, html: r.status === 0 ? fs.readFileSync(path.join(dir, 'talk.html'), 'utf8') : '' };
}

test('render --format slides writes one deck: a title slide, then a slide per h2, lang and dir from meta', () => {
  const r = render(talk);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  assert.equal(count(r.html, '<section class="slide">'), 4);
  assert.match(r.html, /^<!doctype html>\n<html lang="nb" dir="ltr">/);
  assert.match(r.html, /<title>Talk<\/title>/);
  const slides = r.html.split('<section class="slide">').slice(1);
  assert.match(slides[0], /Hello all\./);
  assert.match(slides[1], /One detail[\s\S]*More on One\./, 'the h3 stays on its h2 slide');
  assert.doesNotMatch(slides[1], /About Two/);
  assert.match(r.html, /\.bp-paper-surface/, 'paper-surface.css inline');
  assert.doesNotMatch(r.html, /<link\b|<script\s+src=/, 'nothing fetched');
});

test('the page CSP allows its one inline script by hash, and print gives a slide per page', () => {
  const { html } = render(talk);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)?.[1];
  assert.ok(policy, 'a CSP meta');
  const hash = crypto.createHash('sha256').update(scripts[0]).digest('base64');
  assert.match(policy, new RegExp(`script-src 'sha256-${hash.replace(/[+/]/g, '\\$&')}';`));
  assert.match(policy, /default-src 'none'/);
  assert.match(scripts[0], /addEventListener\('keydown'/);
  for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', 'Home', 'End', "' '"]) assert.ok(scripts[0].includes(key), key);
  assert.match(scripts[0], /location\.hash/);
  assert.match(html, /@media print\{\.slide\{[^}]*break-after:page/);
});

test('--heading-level 3 starts a slide at each h3 too', () => {
  const r = render(talk, '--heading-level', '3');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(count(r.html, '<section class="slide">'), 7);
  const slides = r.html.split('<section class="slide">').slice(1);
  assert.doesNotMatch(slides[1], /More on One/);
  assert.match(slides[2], /One detail[\s\S]*More on One\./);
});

test('an overlong slide is named on stderr by its words and kept whole', () => {
  const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
  const r = render({ title: 'Long talk', blocks: [{ type: 'heading', level: 2, text: 'Short' }, para('Brief.'), { type: 'heading', level: 2, text: 'Long' }, para(long)] });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /talk\.json: slide 2 "Long" holds 201 words, more than 120 fit on one; it is kept whole, not cut\n$/);
  assert.equal(r.stderr.split('\n').length, 2, 'one notice');
  assert.match(r.html, /word199/);
});

test('--heading-level is for --format slides, 1 to 6', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-slides-'));
  const file = path.join(dir, 'talk.json');
  fs.writeFileSync(file, JSON.stringify(talk));
  const md = spawnSync(process.execPath, [bin, 'render', file, '--heading-level', '2'], { encoding: 'utf8' });
  assert.equal(md.status, 2);
  assert.match(md.stderr, /--heading-level is for --format slides/);
  const bad = spawnSync(process.execPath, [bin, 'render', file, '--format', 'slides', '--heading-level', '7'], { encoding: 'utf8' });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--heading-level must be 1 to 6, not "7"/);
});
