// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: an image wider than the text column gets the zoom script, which makes it an
// "Enlarge: <alt>" button opening a modal dialog with the image, its caption and Close, focus going back on close;
// a narrow image does not, --image-zoom zooms every image, meta.imageZoom false none; the script holds no doc text
// and print shows the images plainly.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { COLUMN_PX, ZOOM_SCRIPT, ZOOM_STYLE, markImages, metaImageZoom, openZoom } from './render-image-zoom.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });
const page = (args, doc) => run(['--format', 'html', '--standalone', ...args], doc);
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

const WIDE = { type: 'image', src: 'https://example.com/harbour-map.png', alt: 'Harbour map with berths', width: 1600, height: 900 };
const NARROW = { type: 'image', src: 'https://example.com/buoy.png', alt: 'Buoy icon', width: 120 };
const UNSIZED = { type: 'image', src: 'https://example.com/quay.png', alt: 'Quay photo' };
const FIGURE = { type: 'figure', caption: 'Figure 2. Berths by depth', child: { ...WIDE, src: 'https://example.com/depths.png', alt: 'Depth chart' } };
const DOC = { title: 'Harbour guide', blocks: [{ type: 'paragraph', text: 'Moorings for visiting boats.' }, WIDE, NARROW, UNSIZED, FIGURE] };

test('a 1600-px-wide image is marked for the zoom script, a narrow or unsized one is not, and the script holds no doc text', () => {
  const r = page([], DOC);
  assert.equal(r.status, 0, r.stderr);
  const marked = r.stdout.match(/<img data-pd-zoom src="[^"]*"/g);
  assert.deepEqual(marked, ['<img data-pd-zoom src="https://example.com/harbour-map.png"', '<img data-pd-zoom src="https://example.com/depths.png"']);
  assert.match(r.stdout, /<img src="https:\/\/example\.com\/buoy\.png"/, 'a narrow image stays plain');
  assert.match(r.stdout, /<img src="https:\/\/example\.com\/quay\.png"/, 'an unsized image stays plain');
  assert.ok(r.stdout.includes(ZOOM_STYLE));
  const scripts = scriptsOf(r.stdout);
  assert.equal(scripts.length, 2, 'the theme script and the zoom script');
  assert.equal(scripts[1], ZOOM_SCRIPT);
  for (const words of ['Harbour', 'harbour-map', 'berths', 'Berths', 'Depth', 'Moorings', 'example.com']) assert.ok(!ZOOM_SCRIPT.includes(words), `no "${words}" in the script`);
  assert.doesNotThrow(() => new Function(ZOOM_SCRIPT), 'the script parses as a classic script');
});

test('--image-zoom zooms every image; meta.imageZoom false removes it; without --standalone nothing changes', () => {
  const all = page(['--image-zoom'], DOC);
  assert.equal(all.status, 0, all.stderr);
  assert.equal(all.stdout.match(/<img data-pd-zoom /g).length, 4);
  const off = page([], { ...DOC, meta: { imageZoom: false } });
  assert.equal(off.status, 0, off.stderr);
  assert.doesNotMatch(off.stdout, /data-pd-zoom|pd-zoom-open/);
  assert.equal(scriptsOf(off.stdout).length, 1, 'only the theme script');
  const narrow = { title: 'Buoys', blocks: [NARROW, UNSIZED] };
  assert.equal(page([], narrow).stdout, page([], { ...narrow, meta: { imageZoom: false } }).stdout, 'no wide image, no script');
  assert.doesNotMatch(run(['--format', 'html'], DOC).stdout, /data-pd-zoom/);
  for (const args of [['--format', 'html', '--image-zoom'], ['--format', 'markdown', '--image-zoom']]) assert.equal(run(args, DOC).status, 2, `${args.join(' ')} is a usage error`);
  assert.deepEqual([false, 'false', true, 'true', undefined, 'no'].map((v) => metaImageZoom({ meta: { imageZoom: v } })), ['off', 'off', 'all', 'all', 'wide', 'wide']);
  const tag = (w) => `<img src="a.png" alt="A" data-bp-lightboxable="true" style="max-width:100%;height:auto" width="${w}">`;
  assert.equal(markImages(tag(COLUMN_PX)).count, 0, 'as wide as the column fits');
  assert.equal(markImages(tag(`${COLUMN_PX + 1}px`)).count, 1);
  assert.equal(markImages(tag(1600), 'off').count, 0);
});

test('in the page, the image becomes an Enlarge button whose dialog shows it with its caption and returns focus on close', async () => {
  const { JSDOM } = await import('jsdom');
  const body = markImages(`<p>Moorings</p><figure><img src="depths.png" alt="Depth chart" data-bp-lightboxable="true" style="max-width:100%;height:auto" width="1600"><figcaption class="bp-figcaption"><b>Figure 2.</b> Berths by depth</figcaption></figure>`).html;
  const dom = new JSDOM(`<!doctype html><html lang="en"><body>${body}</body></html>`, { runScripts: 'outside-only' });
  const { window } = dom;
  const { document } = window;
  // jsdom may lack the modal dialog; a stand-in opens and closes it as a browser does, firing close.
  const proto = (window.HTMLDialogElement ?? window.HTMLElement).prototype;
  if (typeof document.createElement('dialog').showModal !== 'function') {
    proto.showModal = function showModal() { this.setAttribute('open', ''); };
    proto.close = function close() { this.removeAttribute('open'); this.dispatchEvent(new window.Event('close')); };
  }
  window.eval(ZOOM_SCRIPT);
  const button = document.querySelector('figure > button.pd-zoom-open[type="button"]');
  assert.ok(button, 'the image is inside a button');
  assert.equal(button.getAttribute('aria-label'), 'Enlarge: Depth chart');
  assert.equal(button.querySelector('img').getAttribute('src'), 'depths.png');
  button.click();
  const dialog = document.querySelector('dialog.pd-zoom');
  assert.ok(dialog?.hasAttribute('open'), 'the dialog opens modal');
  assert.equal(dialog.getAttribute('aria-label'), 'Depth chart');
  assert.equal(dialog.querySelector('.pd-zoom-frame img').getAttribute('src'), 'depths.png', 'the image\'s own src');
  assert.equal(dialog.querySelector('.pd-zoom-caption').textContent, 'Figure 2. Berths by depth');
  assert.equal(document.activeElement, dialog.querySelector('button.pd-zoom-close'), 'focus moves to Close');
  dialog.querySelector('button.pd-zoom-close').click();
  assert.equal(document.querySelector('dialog'), null, 'closing removes the dialog');
  assert.equal(document.activeElement, button, 'focus goes back to the image');
  // The helper itself, as the script embeds it: showModal (inert page, Escape closes) and focus back on close.
  assert.ok(ZOOM_SCRIPT.includes(String(openZoom)));
  assert.match(String(openZoom), /\.showModal\(\)/);
  assert.match(String(openZoom), /addEventListener\('close'[\s\S]*button\.focus\(\)/);
  assert.match(ZOOM_STYLE, /@media print \{ button\.pd-zoom-open \{ cursor: auto; \} dialog\.pd-zoom \{ display: none !important; \} \}/, 'print shows the images plainly');
});
