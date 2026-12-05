import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { contentsList, fillTemplate, templateNames, unknownNames } from './render-template.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-template-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const write = (name, text) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, text);
  return file;
};

const doc = {
  title: 'Tides <script>alert(1)</script>',
  meta: { lang: 'nb', dir: 'ltr', date: '2026-12-01', author: 'Ada & "Bo"', tags: ['sea'] },
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour' },
    { type: 'paragraph', text: 'The tide turns at noon.' },
    { type: 'heading', level: 2, text: 'Moorings' },
    { type: 'heading', level: 1, text: 'Weather' },
  ],
};
const every = '<html lang="{{lang}}" dir="{{dir}}"><title>{{title}}</title><meta name="description" content="{{description}}"><time>{{date}}</time><p>{{ meta.author }}</p><nav>{{contents}}</nav><main>{{body}}</main></html>\n';

test('fillTemplate fills every name, escaping all but body and contents', () => {
  const out = fillTemplate(every, { doc, title: doc.title, body: '<p>raw</p>' });
  assert.equal(
    out,
    '<html lang="nb" dir="ltr"><title>Tides &#60;script&#62;alert(1)&#60;/script&#62;</title><meta name="description" content="Harbour The tide turns at noon. Moorings Weather"><time>2026-12-01</time><p>Ada &#38; &#34;Bo&#34;</p>' +
      '<nav><ul><li><a href="#harbour">Harbour</a><ul><li><a href="#moorings">Moorings</a></li></ul></li><li><a href="#weather">Weather</a></li></ul></nav><main><p>raw</p></main></html>\n',
  );
});

test('a value holding {{name}} is not filled again; lang falls back to en, dir and date to empty', () => {
  assert.equal(fillTemplate('{{title}}|{{lang}}|{{dir}}|{{date}}|{{contents}}', { doc: [], title: '{{body}}', body: 'B' }), '{{body}}|en|||');
});

test('templateNames lists the built-in names and meta.<key> for string meta only; unknownNames the rest', () => {
  assert.deepEqual(templateNames(doc), ['title', 'body', 'contents', 'lang', 'dir', 'description', 'date', 'social', 'themeCss', 'updated', 'editUrl', 'meta.lang', 'meta.dir', 'meta.date', 'meta.author']);
  assert.deepEqual(unknownNames('{{titel}} {{meta.tags}} {{title}} {{titel}}', doc), ['titel', 'meta.tags']);
});

test('contentsList repeats get -2 as heading ids do, and an empty doc gives no list', () => {
  assert.equal(contentsList([{ type: 'heading', level: 2, text: 'Setup' }, { type: 'heading', level: 2, text: 'Setup' }]), '<ul><li><a href="#setup">Setup</a></li><li><a href="#setup-2">Setup</a></li></ul>');
  assert.equal(contentsList([]), '');
});

test('render --format html --template fills the page, title escaped, headings carrying the ids contents links to', () => {
  const file = write('tides.json', JSON.stringify(doc));
  const page = write('page.html', every);
  const out = path.join(tmp, 'tides.html');
  const r = run(['render', file, '--format', 'html', '--template', page, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const html = fs.readFileSync(out, 'utf8');
  assert.match(html, /<title>Tides &#60;script&#62;alert\(1\)&#60;\/script&#62;<\/title>/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /<p>Ada &#38; &#34;Bo&#34;<\/p>/);
  assert.match(html, /<html lang="nb" dir="ltr">/);
  assert.match(html, /<main><div class="bp-paper-surface">/);
  assert.match(html, /<h1 id="harbour">/);
  assert.match(html, /<a href="#moorings">Moorings<\/a>/);
});

test('render --template works with --section: only that section in body and contents', () => {
  const file = write('tides-section.json', JSON.stringify(doc));
  const page = write('section.html', '<nav>{{contents}}</nav>{{body}}');
  const r = run(['render', file, '--format', 'html', '--template', page, '--section', 'weather']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^<nav><ul><li><a href="#weather">Weather<\/a><\/li><\/ul><\/nav>/);
  assert.doesNotMatch(r.stdout, /Harbour/);
});

test('an unknown {{name}} exits 2, naming it, the closest and every name there is', () => {
  const file = write('tides-unknown.json', JSON.stringify(doc));
  const page = write('typo.html', '<title>{{titel}}</title>{{body}}');
  const r = run(['render', file, '--format', 'html', '--template', page]);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /no value for \{\{titel\}\}, did you mean \{\{title\}\}\?; names: title, body, contents, lang, dir, description, date, social, themeCss, updated, editUrl, meta\.lang, meta\.dir, meta\.date, meta\.author\n$/);
});

test('--template without --format html, with --standalone, or unreadable exits 2', () => {
  const file = write('plain.json', JSON.stringify(doc));
  const page = write('ok.html', '{{body}}');
  assert.equal(run(['render', file, '--template', page]).status, 2);
  assert.match(run(['render', file, '--template', page]).stderr, /--template is for --format html/);
  assert.match(run(['render', file, '--format', 'html', '--standalone', '--template', page]).stderr, /give one/);
  const missing = run(['render', file, '--format', 'html', '--template', path.join(tmp, 'none.html')]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /none\.html: cannot read: no such file/);
});

test('the sample template uses only names every doc has', () => {
  const sample = fs.readFileSync(path.join(here, 'templates', 'page.html'), 'utf8');
  assert.deepEqual(unknownNames(sample, []), []);
  assert.match(sample, /\{\{body\}\}/);
});
