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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'render-slides-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (args) => spawnSync(process.execPath, [bin, 'render', ...args], { encoding: 'utf8' });
const count = (s, part) => s.split(part).length - 1;

const para = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const talk = {
  title: 'Harbour talk',
  meta: { lang: 'nb', dir: 'ltr' },
  blocks: [
    para('Why the tide matters.'),
    { type: 'heading', level: 2, text: 'Tides' },
    para('Twice a day.'),
    { type: 'heading', level: 3, text: 'Spring tides' },
    para('At full moon.'),
    { type: 'heading', level: 2, text: 'Boats' },
    para('Moor them long.'),
    { type: 'heading', level: 2, text: 'Questions' },
  ],
};
const file = path.join(tmp, 'talk.json');
fs.writeFileSync(file, JSON.stringify(talk));

test('render --format slides writes one offline deck: a title slide, then one slide per h2', () => {
  const out = path.join(tmp, 'talk.html');
  const r = run([file, '--format', 'slides', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const page = fs.readFileSync(out, 'utf8');
  assert.match(page, /^<!doctype html>\n<html lang="nb" dir="ltr">/);
  assert.equal(count(page, '<section class="slide">'), 4);
  assert.match(page, /<section class="slide"><div class="bp-paper-surface"><h1>Harbour talk<\/h1>/, 'the title slide carries the doc title');
  assert.match(page, /<title>Harbour talk<\/title>/);
  assert.match(page, /Spring tides<\/h3>[\s\S]*At full moon/, 'an h3 stays on its h2 slide');
  assert.doesNotMatch(page, /<link\b|<script\s+src=/, 'nothing fetched');
  assert.match(page, /@media print\{[^}]*\.slide\{[^}]*break-after:page/, 'one slide per printed page');
  for (const key of ['ArrowRight', 'PageDown', 'Home', 'End', 'location.hash']) assert.ok(page.includes(key), key);
});

test('the Content-Security-Policy runs only the inline script, by its hash', () => {
  const page = run([file, '--format', 'slides']).stdout;
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(page)?.[1];
  assert.ok(policy, 'a policy');
  const scripts = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  const hash = crypto.createHash('sha256').update(scripts[0]).digest('base64');
  assert.match(policy, new RegExp(`script-src 'sha256-${hash.replace(/[+/]/g, '\\$&')}';`));
  assert.match(policy, /default-src 'none'/);
});

test('--heading-level 3 starts a slide at the h3 too; it is only for slides and only 1 to 6', () => {
  const r = run([file, '--format', 'slides', '--heading-level', '3']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(count(r.stdout, '<section class="slide">'), 5);
  assert.equal(run([file, '--format', 'html', '--heading-level', '3']).status, 2);
  assert.equal(run([file, '--format', 'slides', '--heading-level', '7']).status, 2);
});

test('a slide over the word limit is kept whole and named on stderr with its word count', () => {
  const long = path.join(tmp, 'long.json');
  fs.writeFileSync(long, JSON.stringify([{ type: 'heading', level: 2, text: 'Everything' }, para('word '.repeat(200).trim())]));
  const r = run([long, '--format', 'slides']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /long\.json: slide 1 "Everything" holds 201 words, over 120; it is not cut/);
  assert.equal(count(r.stdout, 'word '), 199, 'every word is on the slide');
});
