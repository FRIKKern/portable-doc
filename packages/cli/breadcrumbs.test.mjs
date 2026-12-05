// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --breadcrumbs: guides/setup/install.json shows Home › Guides › Setup › Install
// above the page, each folder linking to its index doc's page and the page last with aria-current; a folder without an
// index doc shows its name unlinked; a root doc shows none; --no-breadcrumbs removes them; the links resolve.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { breadcrumbNav, breadcrumbTrail, titleCase, wantsBreadcrumbs } from './render-breadcrumbs.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const doc = (title) => JSON.stringify({ title, blocks: [{ type: 'paragraph', text: `About ${title.toLowerCase()}.` }] });

/** A docs folder: a portable-doc.json root with an index, guides/ with an index, guides/setup/ with one, tools/ without. */
function site() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pdbc-')));
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  put('portable-doc.json', '{}\n');
  put('index.json', doc('Handbook'));
  put('intro.json', doc('Intro'));
  put('guides/index.json', doc('Guides'));
  put('guides/setup/index.json', doc('Setup'));
  put('guides/setup/install.json', doc('Install'));
  put('field-tools/gauges/calibrate.json', doc('Calibrate'));
  return root;
}

test('guides/setup/install.json: Home › Guides › Setup › Install, each folder linking its index page', () => {
  const root = site();
  const trail = breadcrumbTrail(root, path.join(root, 'guides/setup/install.json'), 'Install');
  assert.deepEqual(trail, [
    { name: 'Home', href: '../../index.html' },
    { name: 'Guides', href: '../index.html' },
    { name: 'Setup', href: 'index.html' },
    { name: 'Install', href: null, current: true },
  ]);
  const nav = breadcrumbNav(trail);
  assert.match(nav, /^<nav class="pd-breadcrumbs" aria-label="Breadcrumb"><ol>/);
  assert.match(nav, /<li><span aria-current="page">Install<\/span><\/li><\/ol><\/nav>$/);
  assert.equal(nav.match(/aria-current/g).length, 1);
  assert.doesNotMatch(nav, /›|&gt;/, 'separators are CSS, not text a screen reader reads');
});

test('a folder without an index doc shows its name title-cased, unlinked', () => {
  const root = site();
  const trail = breadcrumbTrail(root, path.join(root, 'field-tools/gauges/calibrate.json'), 'Calibrate');
  assert.deepEqual(trail.map((s) => [s.name, s.href]), [['Home', '../../index.html'], ['Field Tools', null], ['Gauges', null], ['Calibrate', null]]);
  assert.match(breadcrumbNav(trail), /<li>Field Tools<\/li><li>Gauges<\/li>/);
  assert.equal(titleCase('getting_started-now'), 'Getting Started Now');
});

test('a root doc has no trail; an index doc is its folder\'s own page', () => {
  const root = site();
  assert.deepEqual(breadcrumbTrail(root, path.join(root, 'intro.json'), 'Intro'), []);
  assert.deepEqual(breadcrumbTrail(root, path.join(root, 'index.json'), 'Handbook'), []);
  assert.deepEqual(breadcrumbTrail(root, '-', 'x'), []);
  assert.deepEqual(breadcrumbTrail(root, path.join(root, 'guides/setup/index.json'), 'Setup').map((s) => [s.name, s.href]), [['Home', '../../index.html'], ['Guides', '../index.html'], ['Setup', null]]);
});

test('titles are escaped; --no-breadcrumbs beats meta.breadcrumbs and --breadcrumbs', () => {
  assert.match(breadcrumbNav([{ name: 'Home', href: 'index.html' }, { name: '<b>&"x"', href: null, current: true }]), /&#60;b&#62;&#38;&#34;x&#34;/);
  assert.equal(wantsBreadcrumbs({ meta: { breadcrumbs: true } }), true);
  assert.equal(wantsBreadcrumbs({ meta: { breadcrumbs: true } }, { noBreadcrumbs: true }), false);
  assert.equal(wantsBreadcrumbs({}, { breadcrumbs: true }), true);
  assert.equal(wantsBreadcrumbs({}), false);
});

// The CLI cases render real pages, so they need the React build (npm run react:build), as CI has.
const render = (root, file, args) => spawnSync(process.execPath, [bin, 'render', path.join(root, file), '--format', 'html', '--standalone', ...args], { cwd: root, encoding: 'utf8' });
const navOf = (html) => html.slice(html.indexOf('<body>')).match(/<nav class="pd-breadcrumbs"[\s\S]*?<\/nav>/)?.[0] ?? null;

test('render --standalone --breadcrumbs puts the trail above <main>, and its links resolve to index docs', () => {
  const root = site();
  const out = path.join(root, 'guides/setup/install.html');
  const r = render(root, 'guides/setup/install.json', ['--breadcrumbs', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const page = fs.readFileSync(out, 'utf8');
  const nav = navOf(page);
  assert.ok(nav, 'the page has a trail');
  const body = page.slice(page.indexOf('<body>'));
  assert.ok(body.indexOf('pd-breadcrumbs') < body.indexOf('<main>'), 'above the page');
  assert.deepEqual([...nav.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1].replace(/<[^>]+>/g, '')), ['Home', 'Guides', 'Setup', 'Install']);
  assert.match(nav, /<span aria-current="page">Install<\/span><\/li><\/ol>/);
  const hrefs = [...nav.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(hrefs, ['../../index.html', '../index.html', 'index.html']);
  for (const href of hrefs) {
    assert.ok(!path.isAbsolute(href) && !/^[a-z]+:/i.test(href), `${href} is relative`);
    assert.ok(fs.existsSync(path.join(path.dirname(out), href).replace(/\.html$/, '.json')), `${href} is an index doc's page`);
  }
});

test('meta.breadcrumbs true turns it on; --no-breadcrumbs and a root doc show none; the flags need --standalone', () => {
  const root = site();
  fs.writeFileSync(path.join(root, 'guides/setup/install.json'), JSON.stringify({ ...JSON.parse(doc('Install')), meta: { breadcrumbs: true } }));
  const on = render(root, 'guides/setup/install.json', []);
  assert.equal(on.status, 0, on.stderr);
  assert.ok(navOf(on.stdout), 'meta.breadcrumbs true');
  const off = render(root, 'guides/setup/install.json', ['--no-breadcrumbs']);
  assert.equal(off.status, 0, off.stderr);
  assert.equal(navOf(off.stdout), null, '--no-breadcrumbs');
  const top = render(root, 'intro.json', ['--breadcrumbs']);
  assert.equal(top.status, 0, top.stderr);
  assert.equal(navOf(top.stdout), null, 'a root doc');
  const plain = render(root, 'guides/index.json', []);
  assert.equal(navOf(plain.stdout), null, 'off unless asked');
  for (const flag of ['--breadcrumbs', '--no-breadcrumbs']) {
    const bad = spawnSync(process.execPath, [bin, 'render', path.join(root, 'intro.json'), '--format', 'html', flag], { cwd: root, encoding: 'utf8' });
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, new RegExp(`${flag} is for --format html --standalone`));
  }
  const both = render(root, 'intro.json', ['--breadcrumbs', '--no-breadcrumbs']);
  assert.equal(both.status, 2);
});
