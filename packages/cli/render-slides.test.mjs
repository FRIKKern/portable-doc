import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// render --format slides: one offline HTML deck, a slide per top-level section. Needs npm run react:build.

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-slides-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (args) => spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
const count = (s, part) => s.split(part).length - 1;
const css = fs.readFileSync(fileURLToPath(import.meta.resolve('@portable-doc/react/paper-surface.css')), 'utf8');

const text = (value) => [{ type: 'text', value }];
const heading = (level, value) => ({ type: 'heading', level, content: text(value) });
const para = (value) => ({ type: 'paragraph', content: text(value) });
const talk = {
  title: 'A short talk',
  meta: { lang: 'nb', dir: 'ltr' },
  blocks: [
    para('An intro before any heading.'),
    heading(2, 'One'),
    para('The first section.'),
    heading(2, 'Two'),
    para('The second section.'),
    heading(3, 'Two and a half'),
    para('A smaller heading inside the second.'),
    heading(2, 'Three'),
    para('The last section.'),
  ],
};
const write = (name, doc) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, JSON.stringify(doc));
  return file;
};

test('an intro and three h2 sections give four slides in one page: title slide, paper CSS, print CSS, lang and dir', () => {
  const file = write('talk.json', talk);
  const out = path.join(tmp, 'talk.html');
  const r = run(['render', file, '--format', 'slides', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr, '');
  const html = fs.readFileSync(out, 'utf8');
  assert.equal(count(html, '<section class="slide">'), 4);
  assert.match(html, /<section class="slide"><div class="bp-paper-surface"><h1>A short talk<\/h1>[\s\S]*?An intro before any heading/);
  assert.match(html, /<title>A short talk<\/title>/);
  assert.match(html, /<html lang="nb" dir="ltr">/);
  assert.match(html, /@media print\{\.slide\{display:flex!important;break-after:page\}/);
  assert.ok(html.includes(css), 'paper-surface.css inline');
  assert.doesNotMatch(html, /<link\b|<script\s+src=/, 'nothing fetched');
  const two = html.split('<section class="slide">')[3];
  assert.match(two, /Two and a half/, 'an h3 stays on the slide of the h2 above it');
  assert.doesNotMatch(two, /The last section/);
});

test('the Content-Security-Policy runs only the inline script, by its hash; the script moves on keys and the hash', () => {
  const r = run(['render', write('talk.json', talk), '--format', 'slides']);
  assert.equal(r.status, 0, r.stderr);
  const scripts = [...r.stdout.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  const policy = r.stdout.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  const hash = crypto.createHash('sha256').update(scripts[0]).digest('base64');
  assert.ok(policy.includes(`script-src 'sha256-${hash}';`), policy);
  assert.match(policy, /default-src 'none'/);
  for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', 'Home', 'End', "' '"]) assert.ok(scripts[0].includes(key), key);
  assert.match(scripts[0], /location\.hash/);
});

test('--heading-level 3 starts a slide at the h3 too; it is for slides alone and 1 to 6', () => {
  const file = write('talk.json', talk);
  const r = run(['render', file, '--format', 'slides', '--heading-level', '3']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(count(r.stdout, '<section class="slide">'), 5);
  const one = run(['render', file, '--format', 'slides', '--heading-level', '1']);
  assert.equal(count(one.stdout, '<section class="slide">'), 1, 'no h1: the whole doc is the title slide');
  const html = run(['render', file, '--format', 'html', '--heading-level', '3']);
  assert.equal(html.status, 2);
  assert.match(html.stderr, /--heading-level is for --format slides/);
  const seven = run(['render', file, '--format', 'slides', '--heading-level', '7']);
  assert.equal(seven.status, 2);
  assert.match(seven.stderr, /--heading-level must be 1 to 6, not "7"/);
});

test('an overlong slide is kept whole and named on stderr by its word count', () => {
  const long = 'word '.repeat(200).trim();
  const file = write('long.json', { blocks: [heading(2, 'Short'), para('Fits.'), heading(2, 'Long'), para(long)] });
  const r = run(['render', file, '--format', 'slides']);
  assert.equal(r.status, 0, r.stderr);
  const notice = r.stderr.match(/long\.json: slide 2 "Long" has (\d+) words, more than the 150 that fit a screen; it is kept whole/);
  assert.ok(notice, r.stderr);
  assert.ok(Number(notice[1]) >= 200, notice[1]);
  assert.doesNotMatch(r.stderr, /slide 1/);
  assert.ok(r.stdout.includes(long), 'not cut');
});
