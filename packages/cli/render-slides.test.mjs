// render --format slides: one offline HTML deck, a slide per top-level section, its one script
// allowed by hash, a slide per printed page; --heading-level moves where slides start.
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
const run = (args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-slides-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// Synthetic: an intro paragraph and three h2 sections, the first with an h3 inside.
const para = (text) => ({ type: 'paragraph', text });
const talk = {
  title: 'Harbour talk',
  meta: { lang: 'nb', dir: 'ltr' },
  blocks: [
    para('Why the harbour matters.'),
    { type: 'heading', level: 2, text: 'Tides' },
    para('They turn twice a day.'),
    { type: 'heading', level: 3, text: 'Spring tides' },
    para('Higher at full moon.'),
    { type: 'heading', level: 2, text: 'Boats' },
    para('Small ones moor inside.'),
    { type: 'heading', level: 2, text: 'Questions' },
    para('Ask the harbour master.'),
  ],
};
const write = (name, doc) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, JSON.stringify(doc));
  return file;
};
const sections = (html) => html.split('<section class="slide">').length - 1;

test('render --format slides writes a title slide and one slide per h2, with lang and dir from meta', () => {
  const out = path.join(tmp, 'talk.html');
  const r = run(['render', write('talk.json', talk), '--format', 'slides', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const html = fs.readFileSync(out, 'utf8');
  assert.match(html, /^<!doctype html>\n<html lang="nb" dir="ltr">/);
  assert.equal(sections(html), 4);
  assert.match(html, /<section class="slide"><div class="bp-paper-surface"><h1>Harbour talk<\/h1><p[^>]*>Why the harbour matters\.<\/p>/);
  assert.match(html, /Spring tides<\/h3>/, 'the h3 stays on its slide');
  assert.match(html, /<title>Harbour talk<\/title>/);
  assert.doesNotMatch(html, /<link\b|<script\s+src=/, 'nothing fetched');
});

test('the policy allows the one inline script by its hash; print gives a slide per page; keys and hash move', () => {
  const r = run(['render', write('talk.json', talk), '--format', 'slides']);
  assert.equal(r.status, 0, r.stderr);
  const html = r.stdout;
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(html)?.[1];
  assert.ok(policy, 'a Content-Security-Policy');
  const hash = crypto.createHash('sha256').update(scripts[0]).digest('base64');
  assert.match(policy, new RegExp(`script-src 'sha256-${hash.replace(/[+/=]/g, '\\$&')}';`));
  assert.match(policy, /default-src 'none'/);
  assert.match(html, /@media print\{\.slide\{display:flex!important;min-height:auto;break-after:page\}/);
  for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', "' '", 'Home', 'End']) assert.ok(scripts[0].includes(key), key);
  assert.match(scripts[0], /location\.hash/);
});

test('--heading-level 3 starts a slide at the h3 too; it is for slides only, 1 to 6', () => {
  const r = run(['render', write('talk.json', talk), '--format', 'slides', '--heading-level', '3']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(sections(r.stdout), 5);
  assert.equal(sections(run(['render', write('talk.json', talk), '--format', 'slides', '--heading-level', '2']).stdout), 4);
  const wrong = run(['render', write('talk.json', talk), '--format', 'html', '--heading-level', '3']);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /--heading-level is for --format slides/);
  const range = run(['render', write('talk.json', talk), '--format', 'slides', '--heading-level', '7']);
  assert.equal(range.status, 2);
  assert.match(range.stderr, /--heading-level takes a whole number from 1 to 6, not "7"/);
});

test('an overlong slide is kept whole and named on stderr by its word count', () => {
  const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ');
  const doc = { blocks: [{ type: 'heading', level: 2, text: 'Short' }, para('Fine.'), { type: 'heading', level: 2, text: 'Long one' }, para(long)] };
  const r = run(['render', write('long.json', doc), '--format', 'slides']);
  assert.equal(r.status, 0, r.stderr);
  const notice = /^.*long\.json: slide 2 "Long one" holds (\d+) words, more than 150 fit on a screen; it is kept whole and scrolls\n$/.exec(r.stderr);
  assert.ok(notice, r.stderr);
  assert.ok(Number(notice[1]) >= 200, 'counted by words');
  assert.ok(r.stdout.includes('word199'), 'nothing cut');
});
