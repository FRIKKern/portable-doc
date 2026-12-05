// SPDX-License-Identifier: Apache-2.0
// A doc kept in several languages, paired as portable-doc translations pairs them: render --format html --standalone
// gives its page an hreflang link per language and x-default for the source, at the addresses publish builds, and a
// language menu naming each language in itself with this page's marked. A doc with no translation gets neither.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { languageVersions } from './commands/translations.js';
import { pageUrl } from './index-file.js';
import { languageName, languageParts, versionHref, versionsOf } from './page-languages.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const BASE = 'https://docs.example.com/guide/';
const doc = (title, lang) => ({ title, ...(lang ? { meta: { lang } } : {}), blocks: [{ type: 'heading', level: 1, text: title }, { type: 'paragraph', text: 'Ferries leave on the hour.' }] });

function folder(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hreflang-'));
  for (const [name, value] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  }
  return dir;
}
const SITE = { 'guide.json': doc('Ferry guide'), 'guide.nb.json': doc('Fergeguide', 'nb'), 'guide.de.json': doc('Fährenführer', 'de'), 'other.json': doc('Other') };

test('languageVersions pairs a doc with its translations, the source first, from any of them', () => {
  const names = Object.keys(SITE);
  const want = [{ lang: 'en', name: 'guide.json' }, { lang: 'de', name: 'guide.de.json' }, { lang: 'nb', name: 'guide.nb.json' }];
  for (const name of ['guide.json', 'guide.nb.json', 'guide.de.json']) assert.deepEqual(languageVersions(names, name), want);
  assert.deepEqual(languageVersions(names, 'other.json'), []);
  assert.deepEqual(languageVersions(['en/a.json', 'nb/a.json', 'en/b.json'], 'nb/a.json'), [{ lang: 'en', name: 'en/a.json' }, { lang: 'nb', name: 'nb/a.json' }]);
});

test('each language is named in itself', () => {
  assert.equal(languageName('en'), 'English');
  assert.equal(languageName('nb'), 'norsk bokmål');
  assert.equal(languageName('de'), 'Deutsch');
});

test("addresses match publish's page addresses, relative without a base", () => {
  for (const name of ['guide.json', 'guide.nb.json', 'guide.de.json']) assert.equal(versionHref('guide.json', name, new URL(BASE)), pageUrl(name, BASE, '.html'));
  assert.equal(versionHref('guide.nb.json', 'guide.json'), 'guide.html');
  assert.equal(versionHref('nb/a.json', 'en/a.json'), '../en/a.html');
  assert.equal(versionHref('nb/a.json', 'en/a.json', new URL('https://docs.example.com/nb/')), pageUrl('en/a.json', 'https://docs.example.com/', '.html'));
});

test('versionsOf reads the folder: suffix and language folders; a lone doc has none', () => {
  const dir = folder(SITE);
  assert.deepEqual(versionsOf(path.join(dir, 'guide.nb.json'))?.versions.map((v) => v.lang), ['en', 'de', 'nb']);
  assert.equal(versionsOf(path.join(dir, 'other.json')), null);
  assert.equal(versionsOf('-'), null);
  const folders = folder({ 'en/a.json': doc('A'), 'nb/a.json': doc('A', 'nb') });
  assert.deepEqual(versionsOf(path.join(folders, 'nb', 'a.json')), { here: 'nb/a.json', versions: [{ lang: 'en', name: 'en/a.json' }, { lang: 'nb', name: 'nb/a.json' }] });
  const parts = languageParts(versionsOf(path.join(folders, 'nb', 'a.json')));
  assert.match(parts.head, /hreflang="x-default" href="\.\.\/en\/a\.html"/);
});

const render = (file) => {
  const r = spawnSync(process.execPath, [bin, 'render', file, '--format', 'html', '--standalone', '--base-url', BASE], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

test('render --standalone: each language page has three hreflang links plus x-default and a menu with its own marked', () => {
  const dir = folder(SITE);
  for (const [name, current] of [['guide.json', 'English'], ['guide.nb.json', 'norsk bokmål'], ['guide.de.json', 'Deutsch']]) {
    const page = render(path.join(dir, name));
    const head = page.slice(0, page.indexOf('</head>'));
    const links = [...head.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map((m) => [m[1], m[2]]);
    assert.deepEqual(links, [['en', pageUrl('guide.json', BASE, '.html')], ['de', pageUrl('guide.de.json', BASE, '.html')], ['nb', pageUrl('guide.nb.json', BASE, '.html')], ['x-default', pageUrl('guide.json', BASE, '.html')]]);
    const nav = /<nav class="pd-languages" aria-label="Languages">([\s\S]*?)<\/nav>/.exec(page);
    // The page's stylesheet names <main> in a comment, so the body's <main> is looked for after <body>.
    assert.ok(nav && nav.index > page.indexOf('<body>') && nav.index < page.indexOf('<main>', page.indexOf('<body>')), 'the menu tops the page');
    assert.deepEqual([...nav[1].matchAll(/>([^<>]+)<\/a>/g)].map((m) => m[1]), ['English', 'Deutsch', 'norsk bokmål']);
    const marked = [...nav[1].matchAll(/<a [^>]*aria-current="page"[^>]*>([^<]+)<\/a>/g)].map((m) => m[1]);
    assert.deepEqual(marked, [current]);
  }
});

test('render --standalone: a doc with no translations gets no hreflang links and no menu', () => {
  const page = render(path.join(folder(SITE), 'other.json'));
  assert.doesNotMatch(page, /hreflang|pd-languages/);
});
