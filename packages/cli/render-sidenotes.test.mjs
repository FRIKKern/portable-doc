// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --notes sidenotes (or meta.notes "sidenotes"): an <aside role="note"> numbered like
// its marker after each paragraph holding one; the notes list is still written; CSS shows the asides only above 72em
// and hides them in print; no script; the default page is unchanged.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SIDENOTE_STYLE, addSidenotes, notesMode } from './render-sidenotes.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });
const page = (args, doc) => run(['--format', 'html', '--standalone', ...args], doc);
const asidesOf = (html) => [...html.matchAll(/<aside class="pd-sidenote" role="note"><span class="pd-sidenote__n">(\d+)<\/span> ([^<]*)<\/aside>/g)].map((m) => [m[1], m[2]]);

const DOC = {
  title: 'Tide notes',
  blocks: [
    { type: 'paragraph', text: 'Spring tides peak twice a month[1] and neaps fall between[2].' },
    { type: 'code', lang: 'js', value: 'const peak = levels[1];' },
    { type: 'paragraph', text: 'Charts round to the nearest decimetre[1]; see [9] elsewhere.' },
    { type: 'paragraph', text: 'No marker here.' },
    { type: 'footnote', notes: [{ text: 'Near the new and full moon.' }, { text: 'At the quarter moons.' }] },
  ],
};

const BODY = '<p>Peaks twice a month[1] and between[2].</p><pre><code>levels[1]</code></pre><p class="x">Again[1], not [9].</p><p>None.</p>'
  + '<ol class="bp-footnote"><li id="fn-a" class="bp-footnote__note">New <em id="k">and</em> full.</li><li class="bp-footnote__note">Quarters.</li></ol>';

test('addSidenotes writes an aside per note after each paragraph holding its marker, numbered to match, keeping the list', () => {
  const r = addSidenotes(BODY);
  assert.equal(r.count, 3);
  assert.ok(r.html.startsWith('<p data-pd-sidenoted>Peaks twice a month[1] and between[2].</p><aside class="pd-sidenote" role="note"><span class="pd-sidenote__n">1</span> New <em>and</em> full.</aside><aside class="pd-sidenote" role="note"><span class="pd-sidenote__n">2</span> Quarters.</aside><pre>'), r.html);
  assert.ok(r.html.includes('<p class="x" data-pd-sidenoted>Again[1], not [9].</p><aside class="pd-sidenote" role="note"><span class="pd-sidenote__n">1</span> New <em>and</em> full.</aside><p>None.</p>'));
  assert.ok(r.html.includes('<ol class="bp-footnote" data-pd-sidenoted><li id="fn-a" class="bp-footnote__note">New <em id="k">and</em> full.</li>'), 'the list stays, ids and all');
  assert.equal(r.html.match(/id="k"/g).length, 1, 'copies carry no ids');
  assert.doesNotMatch(r.html, /<code>levels\[1\]<\/code><\/pre><aside/, 'a marker in code is not a marker');
});

test('a note no paragraph marks keeps the list showing on wide screens; no list or no marker leaves the html as it was', () => {
  const one = addSidenotes('<p>Only[1].</p><ol class="bp-footnote"><li class="bp-footnote__note">A.</li><li class="bp-footnote__note">B.</li></ol>');
  assert.equal(one.count, 1);
  assert.ok(one.html.includes('<ol class="bp-footnote"><li'), 'note 2 has no aside, so the list is not hidden');
  for (const html of ['<p>Only[1].</p>', '<p>None.</p><ol class="bp-footnote"><li class="bp-footnote__note">A.</li></ol>', '<p><a href="#x">[1]</a></p><ol class="bp-footnote"><li class="bp-footnote__note">A.</li></ol>']) {
    assert.deepEqual(addSidenotes(html), { html, count: 0 });
  }
});

test('the CSS shows asides only above 72em, hides the full list there, and hides asides in print', () => {
  assert.match(SIDENOTE_STYLE, /^<style>\n\.pd-sidenote \{ display: none; \}/);
  assert.match(SIDENOTE_STYLE, /@media screen and \(min-width: 72em\) \{[^@]*\.pd-sidenote \{ display: block; float: right; clear: right;[^@]*ol\.bp-footnote\[data-pd-sidenoted\] \{ display: none; \}/);
  assert.match(SIDENOTE_STYLE, /@media print \{ \.pd-sidenote \{ display: none !important; \} \}/);
  assert.doesNotMatch(SIDENOTE_STYLE, /<script/);
});

test('notesMode: the flag wins, else meta.notes "sidenotes", else end', () => {
  assert.equal(notesMode({ meta: { notes: 'sidenotes' } }), 'sidenotes');
  assert.equal(notesMode({ meta: { notes: 'sidenotes' } }, 'end'), 'end');
  assert.equal(notesMode({ meta: {} }, 'sidenotes'), 'sidenotes');
  for (const doc of [{}, [], null, { meta: { notes: 'margin' } }, { meta: null }]) assert.equal(notesMode(doc), 'end');
});

test('render --notes sidenotes writes the asides and their style, the list too, and no extra script', () => {
  const r = page(['--notes', 'sidenotes', '--no-note-popovers'], DOC);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(asidesOf(r.stdout), [['1', 'Near the new and full moon.'], ['2', 'At the quarter moons.'], ['1', 'Near the new and full moon.']]);
  assert.match(r.stdout, /<ol class="bp-footnote" data-pd-sidenoted><li class="bp-footnote__note">Near the new and full moon\.<\/li>/);
  assert.ok(r.stdout.includes(SIDENOTE_STYLE));
  assert.equal([...r.stdout.matchAll(/<script>/g)].length, 1, 'only the theme script');
});

test('meta.notes sidenotes does the same with no flag; the default and --notes end leave the page unchanged', () => {
  const flagged = page(['--notes', 'sidenotes'], DOC);
  const meta = page([], { ...DOC, meta: { notes: 'sidenotes' } });
  assert.equal(meta.status, 0, meta.stderr);
  assert.deepEqual(asidesOf(meta.stdout), asidesOf(flagged.stdout));
  assert.ok(meta.stdout.includes(SIDENOTE_STYLE));
  const plain = page([], DOC);
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(page(['--notes', 'end'], DOC).stdout, plain.stdout);
  assert.doesNotMatch(plain.stdout, /pd-sidenote|data-pd-sidenoted/);
  assert.equal(page(['--notes', 'end'], { ...DOC, meta: { notes: 'sidenotes' } }).stdout.includes('pd-sidenote'), false, 'the flag wins over meta');
});

test('--notes is for --format html --standalone and takes end or sidenotes', () => {
  const loose = run(['--format', 'html', '--notes', 'sidenotes'], DOC);
  assert.equal(loose.status, 2);
  assert.match(loose.stderr, /--notes is for --format html --standalone/);
  const bad = page(['--notes', 'margin'], DOC);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /--notes must be end or sidenotes, not "margin"/);
});
