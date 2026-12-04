// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: an image known to be wider than the text column becomes a button named
// "Enlarge: <alt>" that opens it full size in a modal dialog with its caption, focus going back on close; narrow
// and unknown widths stay plain unless --image-zoom; meta.imageZoom false turns the default off; the one script is
// fixed, holds no doc text and is allowed by hash; print shows the images plainly.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { SEARCH_SCRIPT } from './render-search.js';
import { TEXT_COLUMN, ZOOM_SCRIPT, ZOOM_STYLE, markZoom, zoomMode } from './render-image-zoom.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', '-', '--format', 'html', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });
const hash = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const policyOf = (html) => html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];

const docOf = ({ alt = 'Harbour map', caption = 'The harbour at low tide', src = './harbour.png', meta } = {}) => ({
  title: 'Harbour notes',
  ...(meta ? { meta } : {}),
  blocks: [
    { type: 'paragraph', text: 'The map shows every berth.' },
    { type: 'figure', caption, child: { type: 'image', src, alt, width: 1600, height: 900 } },
    { type: 'image', src: './icon.png', alt: 'Small icon', width: 120, height: 120 },
    { type: 'image', src: './photo.png', alt: 'Photo with no size' },
  ],
});

const page = (args, doc = docOf()) => {
  const r = run(['--standalone', ...args], doc);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

// The page in a DOM, with the zoom script run as the browser runs it. jsdom has no showModal, so it is stood in for.
const zoomed = (html) => {
  const dom = new JSDOM(html, { runScripts: 'outside-only' });
  const { window } = dom;
  const shown = [];
  window.HTMLDialogElement.prototype.showModal = function showModal() {
    shown.push(this);
    this.setAttribute('open', '');
  };
  window.HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open');
    this.dispatchEvent(new window.Event('close'));
  };
  window.eval(ZOOM_SCRIPT);
  return { document: window.document, shown };
};

test('a 1600 px image gets an Enlarge button named with its alt; narrow and unknown widths stay plain', () => {
  const html = page([]);
  assert.equal((html.match(/data-bp-lightboxable="true" data-pd-zoom/g) ?? []).length, 1, 'only the wide image is marked');
  const scripts = scriptsOf(html);
  assert.equal(scripts.length, 2, 'the theme script and the zoom script');
  assert.equal(scripts[1], ZOOM_SCRIPT);
  assert.ok(policyOf(html).includes(`script-src ${scripts.map(hash).join(' ')};`), 'both scripts allowed by hash, nothing else');
  assert.ok(html.includes(ZOOM_STYLE));
  const { document } = zoomed(html);
  const buttons = document.querySelectorAll('main button.pd-zoom-open');
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].getAttribute('aria-label'), 'Enlarge: Harbour map');
  assert.equal(buttons[0].type, 'button');
  assert.equal(buttons[0].querySelector('img').getAttribute('src'), './harbour.png');
  assert.equal(document.querySelectorAll('button img[alt="Small icon"], button img[alt="Photo with no size"]').length, 0);
});

test('activating the button opens a modal dialog with the image, its caption and Close, and focus returns on close', () => {
  const { document, shown } = zoomed(page([]));
  const button = document.querySelector('button.pd-zoom-open');
  button.focus();
  button.click();
  const dialog = document.querySelector('dialog.pd-zoom');
  assert.deepEqual(shown, [dialog], 'opened with showModal: the page behind is inert and Escape closes it');
  assert.ok(dialog.hasAttribute('open'));
  const big = dialog.querySelector('figure img');
  assert.equal(big.getAttribute('src'), button.querySelector('img').src, "the image's own address, no other");
  assert.equal(big.alt, 'Harbour map');
  const caption = dialog.querySelector('figcaption');
  assert.equal(caption.textContent, 'The harbour at low tide');
  assert.equal(dialog.getAttribute('aria-labelledby'), caption.id);
  const close = dialog.querySelector('button.pd-zoom-close');
  assert.equal(close.textContent, 'Close');
  assert.equal(document.activeElement, close, 'focus moves into the dialog');
  close.click();
  assert.ok(!dialog.hasAttribute('open'));
  assert.equal(document.activeElement, button, 'focus goes back to the image');
});

test('an image with no caption names the dialog by its alt', () => {
  const { document } = zoomed(page(['--image-zoom']));
  document.querySelector('button[aria-label="Enlarge: Small icon"]').click();
  const dialog = document.querySelector('dialog.pd-zoom');
  assert.equal(dialog.getAttribute('aria-label'), 'Small icon');
  assert.equal(dialog.hasAttribute('aria-labelledby'), false);
  assert.equal(dialog.querySelector('figcaption').hidden, true);
});

test('meta.imageZoom false removes it; --image-zoom zooms every image, width known or not', () => {
  const off = page([], docOf({ meta: { imageZoom: false } }));
  assert.ok(!off.includes('data-pd-zoom'));
  assert.equal(scriptsOf(off).length, 1, 'the theme script alone');
  assert.ok(!off.includes('pd-zoom-open'));
  const all = page(['--image-zoom']);
  assert.equal((all.match(/data-bp-lightboxable="true" data-pd-zoom/g) ?? []).length, 3);
  assert.equal(zoomed(all).document.querySelectorAll('button.pd-zoom-open').length, 3);
});

test('the script is fixed: no doc text, the same for every doc', () => {
  const a = page([]);
  const b = page([], docOf({ alt: 'Ferry berth </script>', caption: 'Quay plan', src: 'https://example.com/quay.png' }));
  assert.equal(scriptsOf(a)[1], scriptsOf(b)[1]);
  for (const words of ['Harbour', 'harbour', 'Ferry', 'Quay', 'example.com']) assert.ok(!ZOOM_SCRIPT.includes(words), words);
  assert.doesNotThrow(() => new vm.Script(ZOOM_SCRIPT), 'a classic script');
});

test('print CSS shows images plainly and hides the dialog', () => {
  const print = ZOOM_STYLE.slice(ZOOM_STYLE.indexOf('@media print'));
  assert.match(print, /\.pd-zoom-open \{[^}]*cursor: auto/);
  assert.match(print, /dialog\.pd-zoom \{ display: none; \}/);
  assert.ok(page(['--print']).includes(ZOOM_STYLE));
});

test('with --search the two share one script, each in its own scope, allowed by hash', () => {
  const html = page(['--search']);
  const scripts = scriptsOf(html);
  assert.equal(scripts.length, 2);
  assert.equal(scripts[1], `${SEARCH_SCRIPT}\n;\n${ZOOM_SCRIPT}`);
  assert.ok(policyOf(html).includes(hash(scripts[1])));
  assert.doesNotThrow(() => new vm.Script(scripts[1]));
});

test('--image-zoom is for --format html --standalone', () => {
  const r = run(['--image-zoom'], docOf());
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--image-zoom is for --format html --standalone/);
});

test('markZoom reads the width the renderer wrote; text widths and other images are left alone', () => {
  const tag = (w) => `<img src="a.png" alt="x &gt; y" data-bp-lightboxable="true" style="max-width:100%;height:auto"${w}>`;
  assert.equal(markZoom(tag(` width="${TEXT_COLUMN + 1}"`), 'wide').count, 1);
  assert.equal(markZoom(tag(` width="${TEXT_COLUMN}"`), 'wide').count, 0, 'as wide as the column fits it');
  assert.equal(markZoom(tag(' width="100%"'), 'wide').count, 0);
  assert.equal(markZoom(tag(' width="2000"'), 'off').count, 0);
  assert.equal(markZoom('<img src="logo.png" width="2000">', 'all').count, 0, 'only article images');
  assert.equal(zoomMode(false, { imageZoom: false }), 'off');
  assert.equal(zoomMode(true, { imageZoom: false }), 'all');
  assert.equal(zoomMode(false, undefined), 'wide');
});
