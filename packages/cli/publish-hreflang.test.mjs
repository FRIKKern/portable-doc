// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone on a doc with translations: hreflang links for each language and x-default
// for the source, a language menu with each name in its own language and the current page marked, addresses as
// publish builds them (pageUrl), the pairing translations' own; a doc with no translations gets neither.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pageUrl } from './index-file.js';
import { languageName, languageParts, languageVersions, versionHref } from './page-languages.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-hreflang-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: tmp, encoding: 'utf8' });

const doc = (title, lang) => ({ title, meta: { lang }, blocks: [{ type: 'heading', level: 2, text: title }, { type: 'paragraph', text: `${title} words.` }] });
const docs = path.join(tmp, 'docs');
fs.mkdirSync(docs);
fs.writeFileSync(path.join(docs, 'guide.json'), JSON.stringify(doc('Guide', 'en')));
fs.writeFileSync(path.join(docs, 'guide.nb.json'), JSON.stringify(doc('Veiledning', 'nb')));
fs.writeFileSync(path.join(docs, 'guide.de.json'), JSON.stringify(doc('Anleitung', 'de')));
fs.writeFileSync(path.join(docs, 'faq.json'), JSON.stringify(doc('Questions', 'en')));
const BASE = 'https://docs.example.com/handbook/';
const NAMES = { en: 'English', nb: 'norsk bokmål', de: 'Deutsch' };

const linksOf = (html) => [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map((m) => [m[1], m[2]]);
const menuOf = (html) => html.match(/<nav class="pd-languages" aria-label="Languages">([\s\S]*?)<\/nav>/)?.[1] ?? null;

test('the pairing is translations\' own: a source and its translations, source first, a missing one left out', () => {
  const names = ['faq.json', 'guide.de.json', 'guide.json', 'guide.nb.json'];
  const want = [{ lang: 'en', name: 'guide.json' }, { lang: 'de', name: 'guide.de.json' }, { lang: 'nb', name: 'guide.nb.json' }];
  assert.deepEqual(languageVersions(names, 'guide.nb.json'), want);
  assert.deepEqual(languageVersions(names, 'faq.json'), []);
  assert.deepEqual(languageVersions(['en/a/x.json', 'nb/a/x.json', 'de/b.json'], 'nb/a/x.json'), [{ lang: 'en', name: 'en/a/x.json' }, { lang: 'nb', name: 'nb/a/x.json' }]);
  assert.equal(languageParts([], 'faq.json'), null);
});

test('names are in their own language and addresses are publish\'s pageUrl, else relative', () => {
  for (const [lang, name] of Object.entries(NAMES)) assert.equal(languageName(lang), name);
  assert.equal(versionHref('guide.nb.json', 'guide.json', BASE), pageUrl('guide.nb.json', BASE, '.html'));
  assert.equal(versionHref('nb/a/x.json', 'en/a/x.json', null), '../../nb/a/x.html');
});

for (const [file, lang] of [['guide.json', 'en'], ['guide.nb.json', 'nb'], ['guide.de.json', 'de']]) {
  test(`render --standalone ${file}: three hreflang links plus x-default, and a menu marking ${lang}`, () => {
    const r = run(['render', path.join(docs, file), '--format', 'html', '--standalone', '--base-url', BASE]);
    assert.equal(r.status, 0, r.stderr);
    const want = [['en', 'guide.json'], ['de', 'guide.de.json'], ['nb', 'guide.nb.json'], ['x-default', 'guide.json']];
    assert.deepEqual(linksOf(r.stdout), want.map(([l, n]) => [l, pageUrl(n, BASE, '.html')]));
    const head = r.stdout.slice(0, r.stdout.indexOf('</head>'));
    assert.equal(linksOf(head).length, 4, 'the links are in the head');
    const menu = menuOf(r.stdout);
    assert.ok(menu, 'a nav landmark names the languages');
    assert.deepEqual([...menu.matchAll(/>([^<]+)<\/a>/g)].map((m) => m[1]), [NAMES.en, NAMES.de, NAMES.nb]);
    assert.deepEqual([...menu.matchAll(/hreflang="([^"]+)" lang="[^"]+" aria-current="page"/g)].map((m) => m[1]), [lang]);
  });
}

test('a doc with no translations, or from stdin, gets no hreflang links and no menu', () => {
  for (const args of [[path.join(docs, 'faq.json')], []]) {
    const r = spawnSync(process.execPath, [bin, 'render', ...args, '--format', 'html', '--standalone'], { cwd: tmp, encoding: 'utf8', input: JSON.stringify(doc('Alone', 'en')) });
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /hreflang|pd-languages/);
  }
});
