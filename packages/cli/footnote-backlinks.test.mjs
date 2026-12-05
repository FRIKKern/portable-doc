// SPDX-License-Identifier: Apache-2.0
// Footnotes link both ways in HTML: render --standalone and the email writer give each linked [n] marker an id
// (fnref-n, then fnref-n-2 where note n is cited again), and each cited note ends with a back link to each of its
// markers, named "Back to reference n" (a, b, c when cited more than once), so a reader returns to where they were.
// Ids stay unique on a page that holds two docs' notes and markers.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toEmailHtml } from '@portable-doc/text';
import { markNotes } from './render-note-popovers.js';

const BACK = /<a [^>]*?href="#([^"]+)" aria-label="([^"]+)"[^>]*>([^<]*)<\/a>/g;
/** Each back link in `html` as [target, accessible name, text]. */
const backs = (html) => [...html.matchAll(BACK)].map((m) => [m[1], m[2], m[3]]);
/** The inside of the element with id `id`, up to its closing </li>. */
const note = (html, id) => new RegExp(`<li id="${id}"[^>]*>([\\s\\S]*?)</li>`).exec(html)?.[1] ?? null;
const ids = (html) => [...html.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);

// What the React renderer writes for a doc whose note 1 is cited once and note 2 twice.
const PAGE =
  '<p>Tides peak twice a month[1] and neaps fall between[2].</p><p>Charts round down[2].</p>' +
  '<ol class="bp-footnote"><li class="bp-footnote__note">Near the new and full moon.</li><li class="bp-footnote__note">At the quarter moons.</li></ol>';

test('render --standalone: a note cited once ends with one back link to fnref-1, named for it', () => {
  const { html, count } = markNotes(PAGE);
  assert.equal(count, 3);
  assert.match(html, /<a class="pd-note-ref" href="#fn-1" aria-describedby="pd-note-tip" id="fnref-1">\[1\]<\/a>/);
  assert.deepEqual(backs(note(html, 'fn-1')), [['fnref-1', 'Back to reference 1', '\u21a9']]);
  assert.match(note(html, 'fn-1'), /^Near the new and full moon\.<span class="pd-note-backs"> <a /, 'the back link ends the note');
});

test('render --standalone: a note cited twice has two back links, to fnref-2 and fnref-2-2, a then b', () => {
  const { html } = markNotes(PAGE);
  assert.deepEqual(
    [...html.matchAll(/href="#fn-2" aria-describedby="pd-note-tip" id="([^"]+)"/g)].map((m) => m[1]),
    ['fnref-2', 'fnref-2-2'],
  );
  assert.deepEqual(backs(note(html, 'fn-2')), [
    ['fnref-2', 'Back to reference 2 (a)', '\u21a9a'],
    ['fnref-2-2', 'Back to reference 2 (b)', '\u21a9b'],
  ]);
  // Each back link's target is a marker on the page.
  for (const [target] of backs(html)) assert.ok(ids(html).includes(target), target);
});

test('render --standalone: ids stay unique on a page with two included docs, and a note no marker cites has no back link', () => {
  // The second doc already holds a marker id fnref-1 and its own notes list.
  const second = '<h2 id="fnref-1">Sources</h2><p>Soil[1].</p><ol class="bp-footnote"><li class="bp-footnote__note">Loam.</li><li class="bp-footnote__note">Clay.</li></ol>';
  const { html } = markNotes(PAGE + second);
  const all = ids(html);
  assert.deepEqual(all.filter((id, i) => all.indexOf(id) !== i), [], 'no id twice');
  // The first notes list is the one the markers link to; the free id beside the taken fnref-1 is pd-fnref-1.
  assert.ok(all.includes('pd-fnref-1'));
  for (const [target] of backs(html)) assert.ok(all.includes(target), target);
  const unread = markNotes('<p>One[1].</p><ol class="bp-footnote"><li class="bp-footnote__note">a</li><li class="bp-footnote__note">b</li></ol>').html;
  assert.equal(note(unread, 'fn-2'), 'b', 'an uncited note gets no back link');
});

test('email writes the same: marker ids fnref-n and fnref-n-2, each note ending with its named back links', () => {
  const t = (value) => ({ type: 'text', value });
  const out = toEmailHtml([
    { type: 'paragraph', content: [t('Tides peak twice a month[1] and neaps fall between[2]; see [9].')] },
    { type: 'paragraph', content: [t('Charts round down[2].')] },
    { type: 'code', value: 'levels[1]' },
    { type: 'footnote', notes: [{ text: 'Near the new and full moon.' }, { text: 'At the quarter moons.' }] },
  ]);
  assert.deepEqual(
    [...out.matchAll(/<a id="([^"]+)" href="#(fn-\d+)"[^>]*>\[(\d+)\]<\/a>/g)].map((m) => [m[1], m[2], m[3]]),
    [['fnref-1', 'fn-1', '1'], ['fnref-2', 'fn-2', '2'], ['fnref-2-2', 'fn-2', '2']],
  );
  assert.ok(out.includes('see [9].'), 'a marker that names no note stays text');
  assert.ok(out.includes('levels[1]</code>'), 'code keeps its brackets');
  assert.deepEqual(backs(note(out, 'fn-1')), [['fnref-1', 'Back to reference 1', '\u21a9']]);
  assert.deepEqual(backs(note(out, 'fn-2')), [
    ['fnref-2', 'Back to reference 2 (a)', '\u21a9a'],
    ['fnref-2-2', 'Back to reference 2 (b)', '\u21a9b'],
  ]);
  assert.doesNotMatch(out, /\sclass=/, 'no class for a mail app to drop');
  const all = ids(out);
  assert.deepEqual(all.filter((id, i) => all.indexOf(id) !== i), [], 'no id twice');
});
