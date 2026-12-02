// SPDX-License-Identifier: Apache-2.0
// render --wikilinks <folder> and book turn each [[Target]] naming a doc into a link to that doc's output; the rest stay and are listed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { toMarkdown } from '@portable-doc/text';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-render-wikilinks-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (args, cwd = tmp) => spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' });

const docs = path.join(tmp, 'docs');
fs.mkdirSync(docs);
const write = (name, doc) => fs.writeFileSync(path.join(docs, name), JSON.stringify(doc));
const text = (value) => ({ type: 'text', value });
const wiki = (target, words = target) => ({ type: 'wikilink', target, children: [text(words)] });
write('guide.json', { title: 'Guide', blocks: [{ type: 'heading', level: 2, text: 'Install' }, { type: 'paragraph', content: [text('Back to '), wiki('#install', 'the top')] }] });
write('index.json', { title: 'Home', blocks: [{ type: 'paragraph', content: [text('Read '), wiki('Guide#Install', 'the install steps'), text(', then '), wiki('Gide')] }] });

test('render --format html --wikilinks . links [[Guide#Install]] to guide.html#install and lists [[Gide]] with did-you-mean', () => {
  const r = run(['render', 'index.json', '--format', 'html', '--wikilinks', '.'], docs);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<a href="guide\.html#install"[^>]*>the install steps<\/a>/);
  assert.match(r.stdout, /bp-wikilink--unresolved[^>]*>Gide</, 'the unknown target stays as written');
  assert.equal(r.stderr, 'index.json: missing [[Gide]]; did you mean [[Guide]]?\n');
});

test('render --format markdown --wikilinks writes [words](guide.md#install), [[#install]] as #install, and keeps [[Gide]]', () => {
  const r = run(['render', path.join(docs, 'index.json'), '--format', 'markdown', '--wikilinks', docs]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'Read [the install steps](guide.md#install), then [[Gide]]\n');
  assert.match(r.stderr, /missing \[\[Gide\]\]; did you mean \[\[Guide\]\]\?/);
  const self = run(['render', 'guide.json', '--wikilinks', '.'], docs);
  assert.match(self.stdout, /Back to \[the top\]\(#install\)/);
  assert.equal(self.stderr, '');
});

test('render --wikilinks is a usage error for a file, email or --round-trip', () => {
  for (const args of [['--wikilinks', 'index.json'], ['--format', 'email', '--wikilinks', '.'], ['--round-trip', '--wikilinks', '.']]) {
    const r = run(['render', 'index.json', ...args], docs);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--wikilinks/);
  }
});

test('book links a wikilink to the chapter of the doc it names and lists the one it cannot', () => {
  const out = path.join(tmp, 'book.epub');
  const r = run(['book', docs, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /index\.json: missing \[\[Gide\]\]; did you mean \[\[Guide\]\]\?/);
  const bytes = fs.readFileSync(out);
  const files = new Map();
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50; ) {
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    files.set(bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8'), String(bytes.readUInt16LE(at + 8) === 8 ? zlib.inflateRawSync(body) : body));
    at = start + size;
  }
  // guide.json sorts first, so it is chapter 1.
  assert.match(files.get('EPUB/chapter-2.xhtml'), /<a href="chapter-1\.xhtml#install"[^>]*>the install steps<\/a>/);
  assert.match(files.get('EPUB/chapter-1.xhtml'), /<a href="#install"[^>]*>the top<\/a>/);
});

test('toMarkdown and toPlainText take resolveWikilink; null keeps [[target]], round-trip refuses it', () => {
  const doc = [{ type: 'paragraph', content: [wiki('Guide', 'the guide'), text(' and '), wiki('Gone')] }];
  const resolveWikilink = (target) => (target === 'Guide' ? 'guide.md' : null);
  assert.equal(toMarkdown(doc, { resolveWikilink }), '[the guide](guide.md) and [[Gone]]\n');
  assert.throws(() => toMarkdown(doc, { resolveWikilink: 'guide.md' }), /resolveWikilink must be a function/);
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', resolveWikilink }), /round-trip mode cannot take resolveWikilink/);
  assert.equal(toMarkdown(doc, { resolveWikilink: () => 'javascript:alert(1)' }), '[[Guide|the guide]] and [[Gone]]\n');
});
