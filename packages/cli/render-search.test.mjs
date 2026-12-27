// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --search: the page holds its search index and the reader inline, the reader
// ranks the page's sections as portable-doc search ranks the doc, no doc text breaks out of a script, the box is
// hidden with scripts off and in print, and an index over 2 MB is refused. A hit inside a closed tab or <details> opens
// every one around it, and around the matched text, before the page scrolls.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAX_SEARCH_BYTES, SEARCH_SCRIPT, searchParts } from './render-search.js';
import { wireTabSync } from './render-tabs.js';
import { searchFile } from './search-reader.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-render-search-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const PLACES = ['harbour', 'lighthouse', 'quay', 'ferry', 'pier', 'dock', 'beacon'];
const THINGS = ['tide', 'rope', 'anchor', 'buoy', 'sail'];
// 40 sections, each its heading and two paragraphs, the words spread unevenly so the ranking has work to do.
const DOC = {
  title: 'Harbour manual',
  blocks: [{ type: 'paragraph', text: 'Read this manual before work on the harbour.' }],
};
for (let i = 0; i < 40; i++) {
  const place = PLACES[i % PLACES.length];
  const thing = THINGS[i % THINGS.length];
  DOC.blocks.push(
    { type: 'heading', level: 2, text: `${place} ${thing} ${i}` },
    { type: 'paragraph', text: `Check the ${thing} at the ${place} ${'every morning '.repeat(1 + (i % 3))}before the shift.` },
    { type: 'paragraph', text: `${'The tide log '.repeat(i % 4)}keeps the ${place} safe; rope ${i} goes to the store.` },
  );
}
const QUERIES = ['harbour tide', 'rope store', 'beacon anchor morning', 'lighthouse'];

const docFile = path.join(tmp, 'manual.json');
fs.writeFileSync(docFile, JSON.stringify(DOC));
const page = (args = [], input = JSON.stringify(DOC)) => run(['render', '--format', 'html', '--standalone', '--search', ...args], input);
const indexOf = (html) => JSON.parse(html.match(/<script type="application\/json" id="pd-search-index">([\s\S]*?)<\/script>/)[1]);
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const hash = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;
const rank = (rows) => rows.map(({ file, url, ...row }) => row);

test('a 40-section doc rendered with --standalone --search holds its index and the reader inline, run by hash', () => {
  const r = page();
  assert.equal(r.status, 0, r.stderr);
  const html = r.stdout;
  assert.deepEqual(indexOf(html), searchParts(DOC).index, 'the index the page holds is the one index builds');
  assert.equal(indexOf(html).sections.length, 41, 'the lead paragraph and 40 headed sections');
  const scripts = scriptsOf(html);
  assert.equal(scripts.length, 2, 'the theme script and the search script');
  assert.equal(scripts[1], SEARCH_SCRIPT);
  assert.match(SEARCH_SCRIPT, /function searchFile\(/, 'the reader is inline');
  const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  assert.ok(policy.includes(`script-src ${scripts.map(hash).join(' ')};`), 'the policy allows both scripts by hash, nothing else');
  assert.doesNotMatch(html, /<link |src="http|fetch\(/, 'nothing loads from elsewhere');
  // Each section the box can jump to has its heading id on the page.
  for (const s of indexOf(html).sections) if (s[2] !== null) assert.ok(html.includes(` id="${s[2]}"`), `#${s[2]} is on the page`);
  assert.doesNotThrow(() => new Function(SEARCH_SCRIPT), 'the page script parses as a classic script');
});

test('the reader on the page index ranks the same top sections as portable-doc search on the doc', () => {
  const index = searchParts(DOC).index;
  for (const words of QUERIES) {
    const r = run(['search', words, docFile, '--json']);
    assert.equal(r.status, 0, r.stderr);
    const searched = JSON.parse(r.stdout);
    assert.ok(searched.length > 1, `"${words}" finds sections`);
    assert.deepEqual(rank(searchFile(index, words)), rank(searched), `"${words}" ranks alike`);
  }
});

test('doc text holding </script> or <!-- cannot leave the index data block', () => {
  const evil = '</script><script>alert(1)</script><!-- <script>';
  const doc = { title: 'x', blocks: [{ type: 'heading', level: 2, text: `Head ${evil}` }, { type: 'paragraph', text: `Body ${evil}` }] };
  const parts = searchParts(doc);
  assert.equal(parts.end.indexOf('</script'), parts.end.length - '</script>'.length, 'the data block closes once, at its end');
  assert.doesNotMatch(parts.end, /<!--|<script>/);
  const r = page([], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.match(/<\/script>/g).length, 4, 'only the theme, JSON-LD, data and search scripts close');
  assert.equal(indexOf(r.stdout).sections[0][1], `Head ${evil}`, 'the text reads back whole');
});

test('with scripts off and in print the box is hidden; --search needs --standalone html', () => {
  const parts = searchParts(DOC);
  assert.match(parts.top, /^<div class="pd-search" id="pd-search" role="search" hidden>/, 'hidden until the script shows it');
  assert.match(parts.script, /box\.hidden = false;/);
  assert.match(parts.style, /@media print \{ \.pd-search \{ display: none !important; \} \}/);
  const r = page(['--print']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(parts.top) && r.stdout.includes(parts.style), 'the box and its print rule are on a --print page');
  assert.equal(run(['render', '--format', 'html', '--search'], JSON.stringify(DOC)).status, 2);
  assert.equal(run(['render', '--format', 'markdown', '--standalone', '--search'], JSON.stringify(DOC)).status, 2);
});

// A page as the renderer writes it, its tabs wired: headings in tabs, tabs in a tab, a <details>, and tabs with no heading.
const para = (text) => ({ type: 'paragraph', text });
const head = (text, level = 2) => ({ type: 'heading', level, text });
const tabsHtml = (...tabs) =>
  `<div class="bp-tabs"><div class="bp-tabs__strip" role="tablist">${tabs.map(([l]) => `<button type="button" class="bp-tabs__tab" role="tab">${l}</button>`).join('')}</div>` +
  `<div class="bp-tabs__panels">${tabs.map(([, html]) => `<div class="bp-tabs__panel">${html}</div>`).join('')}</div></div>`;
const tabsBlock = (...tabs) => ({ type: 'tabs', tabs: tabs.map(([label, ...blocks]) => ({ label, blocks })) });
const HIDDEN = {
  title: 'Port',
  blocks: [
    para('Read this first.'),
    tabsBlock(['North', para('The kelp store.')], ['South', para('The squid store.')]),
    head('Install'),
    para('Pick a system.'),
    tabsBlock(['macOS', para('Fetch the bundle.')], ['Linux', para('Fetch the bundle.'), para('Then run mussel twice.')]),
    head('Berths'),
    tabsBlock(['Day', head('Day berths', 3), para('Call the pilot.')], ['Night', head('Night berths', 3), tabsBlock(['Day', head('Lamp', 4), para('White lamp.')], ['Night', head('Flare', 4), para('Red flare.')])], ['Ice', para('Ask for the icebreaker.')]),
    head('Notes'),
    { type: 'expandable', summary: 'Old notes', blocks: [para('The barnacle scraper is gone.')] },
  ],
};
const HIDDEN_HTML =
  '<p>Read this first.</p>' + tabsHtml(['North', '<p>The kelp store.</p>'], ['South', '<p>The squid store.</p>']) +
  '<h2 id="install">Install</h2><p>Pick a system.</p>' + tabsHtml(['macOS', '<p>Fetch the bundle.</p>'], ['Linux', '<p>Fetch the bundle.</p><p>Then run <code>mussel</code> twice.</p>']) +
  '<h2 id="berths">Berths</h2>' +
  tabsHtml(['Day', '<h3 id="day-berths">Day berths</h3><p>Call the pilot.</p>'], ['Night', `<h3 id="night-berths">Night berths</h3>${tabsHtml(['Day', '<h4 id="lamp">Lamp</h4><p>White lamp.</p>'], ['Night', '<h4 id="flare">Flare</h4><p>Red flare.</p>'])}`], ['Ice', '<p>Ask for the icebreaker.</p>']) +
  '<h2 id="notes">Notes</h2><details class="bp-expandable"><summary>Old notes</summary><div class="bp-expandable__body"><p>The barnacle scraper is gone.</p></div></details>';
const hiddenPage = async () => {
  const { JSDOM } = await import('jsdom');
  const parts = searchParts(HIDDEN);
  const { window } = new JSDOM(`<!doctype html><body>${parts.top}<main>${HIDDEN_HTML}</main>${parts.end}</body>`, { url: 'https://docs.example/port.html', runScripts: 'outside-only' });
  const { document } = window;
  const scrolled = [];
  const inView = (el) => !el.closest('[hidden]') && [...document.querySelectorAll('details:not([open])')].every((d) => !d.contains(el) || d === el.parentElement);
  window.Element.prototype.scrollIntoView = function scrollIntoView() {
    if (this.closest('main')) scrolled.push([this.id || this.textContent, inView(this)]);
  };
  window.eval(parts.script);
  const kept = new Map();
  wireTabSync(document, () => ({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) }));
  const input = document.getElementById('pd-search-q');
  /** Search `words` and press Enter: where the page scrolled, the matched words then in view, and the open tab of each block. */
  const enter = (words) => {
    scrolled.length = 0;
    input.value = words;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return {
      scrolled: scrolled.map((s) => [...s]),
      marks: [...document.querySelectorAll('main mark.pd-hit')].filter((m) => inView(m) && !m.closest('[role="tablist"]')).map((m) => m.textContent),
      open: [...document.querySelectorAll('[role="tablist"] [aria-selected="true"]')].map((t) => t.textContent),
    };
  };
  return { window, document, enter, kept };
};

test('a hit on a heading inside tabs opens the tab and the tabs around it before the page scrolls; nothing is kept', async () => {
  const { window, enter, kept } = await hiddenPage();
  const r = enter('flare');
  assert.deepEqual(r.scrolled, [['flare', true]], 'the heading was in view when the page scrolled to it');
  assert.deepEqual(r.marks, ['Flare', 'flare']);
  assert.deepEqual(r.open, ['North', 'macOS', 'Night', 'Night'], 'only the tabs around the hit');
  const lamp = enter('lamp');
  assert.deepEqual([lamp.scrolled, lamp.open], [[['lamp', true]], ['North', 'macOS', 'Night', 'Day']], 'the inner tab, with the outer\'s labels, does not pull the outer along');
  assert.equal(kept.size, 0, 'a hit is not the reader\'s choice of tab');
  window.close();
});

test('a hit whose heading shows but whose text is in a closed tab or <details> opens that, the text the snippet is from', async () => {
  const { window, document, enter } = await hiddenPage();
  const linux = enter('mussel');
  assert.deepEqual(linux, { scrolled: [['install', true]], marks: ['mussel'], open: ['North', 'Linux', 'Day', 'Day'] });
  assert.deepEqual(enter('bundle').open[1], 'Linux', 'the open tab holds the word as well: it stays');
  assert.deepEqual(enter('macos bundle').open[1], 'macOS', 'the tab\'s own name counts');
  assert.deepEqual(enter('linux').open[1], 'Linux', 'a word only in the tab\'s name opens that tab');
  const lead = enter('squid');
  assert.deepEqual([lead.marks, lead.open[0]], [['squid'], 'South'], 'text before the first heading too');
  assert.equal(document.querySelector('details').open, false);
  const old = enter('barnacle');
  assert.deepEqual([old.scrolled, old.marks, document.querySelector('details').open], [[['notes', true]], ['barnacle'], true]);
  window.close();
});

test('a section that starts in one tab and holds the words in another scrolls to the words', async () => {
  const { window, enter } = await hiddenPage();
  // "Ice" has no heading of its own, so its text is under the last heading before it, inside the Night tab.
  const r = enter('icebreaker');
  assert.deepEqual([r.scrolled, r.marks, r.open[2]], [[['Ask for the icebreaker.', true]], ['icebreaker'], 'Ice']);
  window.close();
});

test('an index over 2 MB is refused, naming its size', () => {
  const para = 'alpha bravo charlie delta echo foxtrot golf hotel '.repeat(250);
  const doc = { title: 'big', blocks: [] };
  for (let i = 0; i < 200; i++) doc.blocks.push({ type: 'heading', level: 2, text: `Part ${i}` }, { type: 'paragraph', text: para });
  assert.match(searchParts(doc).refused, /^the search index is 2\.\d MB \(\d+ bytes\), over the 2 MB a page holds inline$/);
  assert.ok(searchParts(doc, { max: MAX_SEARCH_BYTES * 2 }).index, 'under a higher cap it is built');
  const r = page([], JSON.stringify(doc));
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /not rendered, the search index is 2\.\d MB \(\d+ bytes\), over the 2 MB a page holds inline/);
});
