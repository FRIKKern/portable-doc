// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: an image wider than the text column is marked for one fixed script that wraps
// it in an "Enlarge: <alt>" button opening a modal <dialog> with the image, its caption and a Close button, focus
// returned on close; a narrow image is not; meta.imageZoom false turns it off; --image-zoom adds images with no
// width; the script holds no doc text; print shows images plainly.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { TEXT_WIDTH, ZOOM_SCRIPT, ZOOM_STYLE, markImages, metaImageZoom, returnFocus, wireImageZoom } from './render-image-zoom.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });

const WIDE = { type: 'figure', caption: 'Figure 1. The quay at dawn', child: { type: 'image', src: 'img/quay.png', alt: 'The quay', width: 1600 } };
const NARROW = { type: 'image', src: 'img/buoy.png', alt: 'A buoy', width: 400 };
const UNSIZED = { type: 'image', src: 'img/net.png', alt: 'A net' };
const DOC = { title: 'Harbour views', blocks: [WIDE, NARROW, UNSIZED] };
const page = (args, doc = DOC) => run(['--format', 'html', '--standalone', ...args], doc);
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const marked = (html) => [...html.matchAll(/<img src="([^"]*)"[^>]* data-pd-zoom[^>]*>/g)].map((m) => m[1]);

test('a 1600-px image is marked for the zoom script on a standalone page; a 400-px one and one with no width are not', () => {
  const r = page([]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(marked(r.stdout), ['img/quay.png']);
  assert.ok(r.stdout.includes(ZOOM_STYLE));
  const scripts = scriptsOf(r.stdout);
  assert.equal(scripts.length, 2, 'the theme script and the zoom script');
  assert.equal(scripts[1], ZOOM_SCRIPT);
  for (const words of ['quay', 'buoy', 'Harbour', 'dawn', 'img/']) assert.ok(!ZOOM_SCRIPT.toLowerCase().includes(words.toLowerCase()), `no "${words}" in the script`);
});

test('--image-zoom adds images with no width; meta.imageZoom false, plain html and narrow-only pages get no script', () => {
  const flag = page(['--image-zoom']);
  assert.equal(flag.status, 0, flag.stderr);
  assert.deepEqual(marked(flag.stdout), ['img/quay.png', 'img/net.png']);
  const off = page([], { ...DOC, meta: { imageZoom: false } });
  assert.equal(off.status, 0, off.stderr);
  assert.doesNotMatch(off.stdout, /data-pd-zoom|pd-zoom-dialog/);
  assert.equal(scriptsOf(off.stdout).length, 1, 'only the theme script');
  const narrow = page([], { title: 'Small', blocks: [NARROW, UNSIZED] });
  assert.equal(narrow.stdout, page([], { title: 'Small', blocks: [NARROW, UNSIZED], meta: { imageZoom: false } }).stdout, 'nothing to enlarge, no script');
  assert.doesNotMatch(run(['--format', 'html'], DOC).stdout, /data-pd-zoom/, 'only standalone pages');
  for (const args of [['--format', 'html', '--image-zoom'], ['--format', 'markdown', '--image-zoom']]) assert.equal(run(args, DOC).status, 2, `${args.join(' ')} is a usage error`);
});

test('markImages reads the width the renderer writes; meta.imageZoom is on unless false', () => {
  const img = (dims) => `<img src="a.png" alt="A" data-bp-lightboxable="true" style="max-width:100%;height:auto"${dims}>`;
  assert.match(markImages(img(` width="${TEXT_WIDTH + 1}"`)), /data-pd-zoom/);
  assert.match(markImages(img(' width="1200px" height="300"')), /data-pd-zoom/);
  assert.doesNotMatch(markImages(img(` width="${TEXT_WIDTH}"`)), /data-pd-zoom/, 'as wide as the column');
  assert.doesNotMatch(markImages(img(' width="100%"')), /data-pd-zoom/, 'a relative width is not known in pixels');
  assert.doesNotMatch(markImages(img('')), /data-pd-zoom/);
  assert.match(markImages(img(''), { all: true }), /data-pd-zoom/);
  assert.deepEqual([false, 'false', true, undefined].map((v) => metaImageZoom({ meta: { imageZoom: v } })), [false, false, true, true]);
  assert.equal(metaImageZoom([]), true);
});

test('in the page, the script makes an Enlarge button that opens a dialog with the caption, and Escape returns focus', async () => {
  const { JSDOM } = await import('jsdom');
  const body = markImages(
    `<figure><img src="quay.png" alt="The quay" data-bp-lightboxable="true" style="max-width:100%;height:auto" width="1600"><figcaption class="bp-figcaption"><b>Figure 1.</b> The quay at dawn</figcaption></figure>` +
      `<img src="buoy.png" alt="A buoy" data-bp-lightboxable="true" style="max-width:100%;height:auto" width="400">`,
  );
  const dom = new JSDOM(`<!doctype html><html lang="en"><body><main>${body}</main></body></html>`, { runScripts: 'outside-only', url: 'https://example.org/docs/' });
  const { document, HTMLDialogElement, Event, KeyboardEvent } = dom.window;
  // jsdom's dialog has no top layer; this stand-in opens and closes it the way a browser reports it.
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close() {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  assert.equal(document.querySelector('button'), null, 'nothing before the script runs');
  dom.window.eval(ZOOM_SCRIPT);
  const buttons = document.querySelectorAll('main button.pd-zoom[type="button"]');
  assert.equal(buttons.length, 1, 'only the wide image');
  assert.equal(buttons[0].getAttribute('aria-label'), 'Enlarge: The quay');
  assert.equal(buttons[0].querySelector('img').getAttribute('src'), 'quay.png', 'the image stays inside its button');
  const dialog = document.querySelector('dialog.pd-zoom-dialog');
  assert.equal(dialog.hasAttribute('open'), false);
  buttons[0].focus();
  buttons[0].click();
  assert.equal(dialog.hasAttribute('open'), true);
  assert.equal(dialog.getAttribute('aria-label'), 'The quay');
  const big = dialog.querySelector('figure img');
  assert.equal(big.src, 'https://example.org/docs/quay.png', "the image's own address, no other");
  assert.equal(big.getAttribute('width'), null, 'shown at its natural size');
  assert.equal(dialog.querySelector('figcaption').innerHTML, '<b>Figure 1.</b> The quay at dawn');
  assert.equal(document.activeElement, dialog.querySelector('button.pd-zoom-close'), 'focus moves into the dialog');
  assert.equal(document.activeElement.textContent, 'Close');
  dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(dialog.hasAttribute('open'), false, 'Escape closes it');
  assert.equal(document.activeElement, buttons[0], 'focus goes back to the image');
  buttons[0].click();
  dialog.querySelector('button.pd-zoom-close').click();
  assert.equal(dialog.hasAttribute('open'), false, 'Close closes it');
  assert.equal(document.activeElement, buttons[0]);
  assert.ok(ZOOM_SCRIPT.includes(String(wireImageZoom)) && ZOOM_SCRIPT.includes(String(returnFocus)), 'the script is these helpers');
  assert.match(ZOOM_SCRIPT, /showModal\(\)/, 'a native modal dialog: the page behind is inert');
  assert.doesNotThrow(() => new Function(ZOOM_SCRIPT), 'the script parses as a classic script');
});

test('print shows images plainly: no dialog, no zoom cursor', () => {
  assert.match(ZOOM_STYLE, /@media print \{ button\.pd-zoom \{ cursor: auto; \} \.pd-zoom-dialog \{ display: none !important; \} \}/);
  assert.match(ZOOM_STYLE, /button\.pd-zoom \{[^}]*padding: 0; border: 0; background: none;/, 'the button adds no frame around the image');
});
