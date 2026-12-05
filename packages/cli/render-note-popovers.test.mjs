// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: each [n] footnote marker links to its note and is described by one role="tooltip"
// popover that the page's script fills from the notes list on hover, focus or a tap; the list stays, the script holds
// no doc text, print hides the popover, and --no-note-popovers leaves the page without script or attributes.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { NOTE_SCRIPT, NOTE_STYLE, markNotes } from './render-note-popovers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });
const page = (args, doc) => run(['--format', 'html', '--standalone', ...args], doc);
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

const DOC = {
  title: 'Tide notes',
  blocks: [
    { type: 'paragraph', text: 'Spring tides peak twice a month[1] and neaps fall between[2].' },
    { type: 'code', lang: 'js', value: 'const peak = levels[1];' },
    { type: 'paragraph', text: 'Charts round to the nearest decimetre[1]; see [9] elsewhere.' },
    { type: 'footnote', notes: [{ text: 'Near the new and full moon.' }, { text: 'At the quarter moons.' }] },
  ],
};

test('--standalone links each listed [n] marker to its note, described by one tooltip, keeping the notes list; the script holds no doc text', () => {
  const r = page([], DOC);
  assert.equal(r.status, 0, r.stderr);
  const refs = [...r.stdout.matchAll(/<a class="pd-note-ref" href="#([^"]+)" aria-describedby="([^"]+)" id="fnref-[^"]+">\[(\d)\]<\/a>/g)].map((m) => [m[1], m[2], m[3]]);
  assert.deepEqual(refs, [['fn-1', 'pd-note-tip', '1'], ['fn-2', 'pd-note-tip', '2'], ['fn-1', 'pd-note-tip', '1']]);
  assert.match(r.stdout, /<div id="pd-note-tip" class="pd-note-tip" role="tooltip" hidden><\/div>/, 'the popover target the markers name');
  assert.match(r.stdout, /<ol class="bp-footnote"><li id="fn-1" class="bp-footnote__note">Near the new and full moon\.<span class="pd-note-backs">[^]*?<\/span><\/li><li id="fn-2" class="bp-footnote__note">At the quarter moons\.<span class="pd-note-backs">[^]*?<\/span><\/li><\/ol>/, 'the notes list is still rendered');
  assert.ok(r.stdout.includes('see [9] elsewhere'), 'a number with no note stays text');
  assert.doesNotMatch(r.stdout, /levels<a/, 'code keeps its brackets');
  assert.ok(r.stdout.includes(NOTE_STYLE));
  const scripts = scriptsOf(r.stdout);
  assert.equal(scripts.length, 2, 'the theme script and the note script');
  assert.equal(scripts[1], NOTE_SCRIPT);
  for (const words of ['Tide', 'tides', 'moon', 'quarter', 'decimetre', 'Charts']) assert.ok(!NOTE_SCRIPT.includes(words), `no "${words}" in the script`);
  assert.doesNotThrow(() => new Function(NOTE_SCRIPT), 'the script parses as a classic script');
});

test('--no-note-popovers removes the script and attributes; no notes, no script; it is only for --format html --standalone', () => {
  const off = page(['--no-note-popovers'], DOC);
  assert.equal(off.status, 0, off.stderr);
  assert.doesNotMatch(off.stdout, /pd-note-ref|pd-note-tip|aria-describedby/);
  assert.ok(off.stdout.includes('twice a month[1]'), 'the marker stays text');
  assert.match(off.stdout, /<ol class="bp-footnote">/);
  assert.equal(scriptsOf(off.stdout).length, 1, 'only the theme script');
  const plain = { title: 'Tides', blocks: [{ type: 'paragraph', text: 'Neaps[1] fall between.' }] };
  assert.equal(page([], plain).stdout, page(['--no-note-popovers'], plain).stdout, 'no notes list, no change');
  assert.doesNotMatch(run(['--format', 'html'], DOC).stdout, /pd-note-ref/);
  for (const args of [['--format', 'html', '--no-note-popovers'], ['--format', 'markdown', '--no-note-popovers']]) assert.equal(run(args, DOC).status, 2, `${args.join(' ')} is a usage error`);
  // A note's own id is kept; the next free one is made when fn-<k> is already taken.
  const own = markNotes('<p>a[1] b[2]</p><ol class="bp-footnote"><li id="fn-2" class="bp-footnote__note">x</li><li class="bp-footnote__note">y</li></ol>');
  assert.equal(own.count, 2);
  assert.match(own.html, /href="#fn-2"[^>]*>\[1\][\s\S]*href="#pd-fn-2"[^>]*>\[2\][\s\S]*<li id="pd-fn-2" class="bp-footnote__note">y/);
});

test('print hides the popover', () => {
  assert.match(NOTE_STYLE, /@media print \{ \.pd-note-tip \{ display: none !important; \}/);
  assert.match(NOTE_STYLE, /\.pd-note-tip\[hidden\] \{ display: none; \}/);
});

test('in the page, focus shows the note from the list in the tooltip; Escape and a press elsewhere close it; a first tap opens it', async () => {
  const { JSDOM } = await import('jsdom');
  const body = markNotes('<p>Peaks[1] and neaps[2].</p><p id="away">Elsewhere</p><ol class="bp-footnote"><li class="bp-footnote__note">Near the new moon.</li><li class="bp-footnote__note">At the quarters.</li></ol>').html;
  const dom = new JSDOM(`<!doctype html><html lang="en"><body>${body}</body></html>`, { runScripts: 'outside-only' });
  const { window } = dom;
  const { document } = window;
  window.eval(NOTE_SCRIPT);
  const tip = document.getElementById('pd-note-tip');
  const [first, second] = document.querySelectorAll('a.pd-note-ref');
  assert.equal(first.getAttribute('aria-describedby'), 'pd-note-tip');
  assert.equal(tip.getAttribute('role'), 'tooltip');
  const send = (target, type, init = {}, extra = {}) => {
    const e = new window.MouseEvent(type, { bubbles: true, cancelable: true, ...init });
    for (const [k, v] of Object.entries(extra)) Object.defineProperty(e, k, { value: v });
    target.dispatchEvent(e);
    return e;
  };
  first.focus();
  first.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
  assert.equal(tip.hidden, false, 'focus opens the popover');
  assert.equal(tip.textContent, 'Near the new moon.', 'it reads the note from the list');
  assert.equal(document.querySelectorAll('li.bp-footnote__note').length, 2, 'the list stays');
  document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(tip.hidden, true, 'Escape closes it');
  send(second, 'pointerover', {}, { pointerType: 'mouse' });
  assert.equal(tip.textContent, 'At the quarters.', 'hover opens the other note');
  send(document.getElementById('away'), 'pointerdown', {}, { pointerType: 'mouse' });
  assert.equal(tip.hidden, true, 'a press elsewhere closes it');
  send(first, 'pointerdown', {}, { pointerType: 'touch' });
  const tap = send(first, 'click');
  assert.equal(tap.defaultPrevented, true, 'a first tap opens the note instead of jumping');
  assert.equal(tip.textContent, 'Near the new moon.');
  send(first, 'pointerdown', {}, { pointerType: 'touch' });
  assert.equal(send(first, 'click').defaultPrevented, false, 'a second tap follows the link to the list');
});
