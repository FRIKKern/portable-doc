import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, input = '') => spawnSync(process.execPath, [bin, ...args], { cwd: root, input, encoding: 'utf8' });

const linked = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
const doc = JSON.stringify({
  title: 'Harbour guide',
  meta: { lang: 'en' },
  blocks: [
    { type: 'paragraph', content: [{ type: 'text', value: 'Read ' }, linked('the tide tables', 'https://example.com/tides'), { type: 'text', value: ' first.' }] },
    { type: 'image', src: 'https://example.com/quay.png', alt: 'The north quay at dawn' },
  ],
});

test('render --links reference gives [words][1] and a reference list', () => {
  const r = run(['render', '--links', 'reference'], doc);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\[the tide tables\]\[1\]/);
  assert.match(r.stdout, /^\[1\]: https:\/\/example\.com\/tides$/m);
});

test('render --front-matter starts with --- and the title', () => {
  const r = run(['render', '--front-matter'], doc);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^---\ntitle: Harbour guide\n/);
  assert.match(run(['render'], doc).stdout, /^(?!---)/, 'without the flag there is no front matter');
});

test('render --format text --links notes --images alt gives [1] notes and the alt words, no image address', () => {
  const r = run(['render', '--format', 'text', '--width', '72', '--links', 'notes', '--images', 'alt'], doc);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /the tide tables \[1\]/);
  assert.match(r.stdout, /^\[1\] https:\/\/example\.com\/tides$/m);
  assert.match(r.stdout, /The north quay at dawn/);
  assert.doesNotMatch(r.stdout, /quay\.png/);
});

test('each flag where it does not apply exits 2', () => {
  for (const args of [
    ['--format', 'text', '--front-matter'],
    ['--format', 'html', '--links', 'reference'],
    ['--format', 'html', '--images', 'alt'],
    ['--links', 'notes'],
    ['--format', 'text', '--links', 'reference'],
    ['--images', 'small'],
    ['--round-trip', '--links', 'reference'],
  ]) {
    const r = run(['render', ...args], doc);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--(front-matter|links|images)/, args.join(' '));
  }
});

test('render --flavor hugo opens with +++ TOML, and is a usage error off markdown, with --callouts or with another value', () => {
  const r = run(['render', '--flavor', 'hugo', '--front-matter'], doc);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^\+\+\+\ntitle = "Harbour guide"\nlang = "en"\n\+\+\+\n/);
  for (const args of [['--format', 'text', '--flavor', 'hugo'], ['--round-trip', '--flavor', 'hugo'], ['--flavor', 'hugo', '--callouts', 'github'], ['--flavor', 'pelican']]) {
    const bad = run(['render', ...args], doc);
    assert.equal(bad.status, 2, args.join(' '));
    assert.match(bad.stderr, /--flavor/, args.join(' '));
  }
});

test('render --flavor jekyll opens with --- YAML and a layout, writes a kramdown callout and keeps Liquid in the words inert', () => {
  const input = JSON.stringify({
    title: 'Harbour guide',
    blocks: [
      { type: 'callout', tone: 'warning', content: [{ type: 'text', value: 'Mind the rocks.' }] },
      { type: 'paragraph', content: [{ type: 'text', value: 'See {{ site.tides }}.' }] },
    ],
  });
  const r = run(['render', '--flavor', 'jekyll'], input);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '---\ntitle: Harbour guide\nlayout: page\n---\n> Mind the rocks.\n{: .warning }\n\nSee {% raw %}{{ site.tides }}.{% endraw %}\n');
});

test('render --flavor myst writes a heading id as a target, a #link to it as a {ref} role and a titled callout as an admonition directive', () => {
  const input = JSON.stringify({
    blocks: [
      { type: 'heading', level: 2, id: 'tides', content: [{ type: 'text', value: 'Tides' }] },
      { type: 'paragraph', content: [linked('the tides', '#tides')] },
      { type: 'callout', tone: 'warning', title: 'Low water', content: [{ type: 'text', value: 'Mind the rocks.' }] },
    ],
  });
  const r = run(['render', '--flavor', 'myst'], input);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '(tides)=\n## Tides\n\n{ref}`the tides <tides>`\n\n```{admonition} Low water\n:class: warning\n\nMind the rocks.\n```\n');
});
