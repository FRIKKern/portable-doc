import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { toMarkdown } from '@portable-doc/text';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-render-wikilinks-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: tmp, encoding: 'utf8' });

const wiki = (target, alias) => ({ type: 'wikilink', target, ...(alias ? { alias } : {}), children: [] });
fs.writeFileSync(path.join(tmp, 'guide.json'), JSON.stringify({ title: 'Guide', blocks: [{ type: 'heading', level: 2, id: 'install', text: 'Install' }, { type: 'paragraph', content: [{ type: 'text', value: 'Run it.' }] }] }));
fs.writeFileSync(
  path.join(tmp, 'notes.json'),
  JSON.stringify({ title: 'Notes', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'See ' }, wiki('Guide#install', 'the install steps'), { type: 'text', value: ' and ' }, wiki('Gide')] }] }),
);

test('render --format html --wikilinks . links a matched [[Guide#install]] to guide.html#install, words kept', () => {
  const r = run(['render', 'notes.json', '--format', 'html', '--wikilinks', '.']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<a href="guide\.html#install"[^>]*>the install steps<\/a>/);
  assert.match(r.stdout, /bp-wikilink--unresolved">Gide</);
});

test('render --format markdown --wikilinks . writes [words](guide.md#install) and keeps an unmatched [[Gide]]', () => {
  const r = run(['render', 'notes.json', '--format', 'markdown', '--wikilinks', '.']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\[the install steps\]\(guide\.md#install\)/);
  assert.match(r.stdout, /\[\[Gide\]\]/);
});

test('an unknown target is listed on stderr with the nearest real one', () => {
  const r = run(['render', 'notes.json', '--wikilinks', '.']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /\[\[Gide\]\] names no doc, left as written; did you mean \[\[Guide\]\]\?/);
  assert.doesNotMatch(r.stderr, /Guide#install/);
});

test('--wikilinks is refused for other formats and for a path that is not a folder', () => {
  assert.equal(run(['render', 'notes.json', '--format', 'text', '--wikilinks', '.']).status, 2);
  assert.equal(run(['render', 'notes.json', '--wikilinks', 'guide.json']).status, 2);
});

test('toMarkdown resolveWikilink: a matched wikilink is a link, one given null stays [[target]]', () => {
  const doc = [{ type: 'paragraph', content: [wiki('Guide'), { type: 'text', value: ' ' }, wiki('Nowhere')] }];
  const md = toMarkdown(doc, { resolveWikilink: (t) => (t === 'Guide' ? 'guide.md' : null) });
  assert.equal(md, '[Guide](guide.md) [[Nowhere]]\n');
  assert.throws(() => toMarkdown(doc, { resolveWikilink: 'guide.md' }), TypeError);
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', resolveWikilink: () => null }), TypeError);
});

// One stored or deflated entry of a zip by name, read by its local headers.
function entry(bytes, wanted) {
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50; ) {
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    if (bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8') === wanted) return (bytes.readUInt16LE(at + 8) === 8 ? zlib.inflateRawSync(body) : body).toString('utf8');
    at = start + size;
  }
  return null;
}

test('book links a [[Guide#install]] to its chapter and lists the unmatched one', () => {
  // The book is written in the folder: book reads only its .json docs.
  const out = path.join(tmp, 'notes.epub');
  const r = run(['book', '.', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  // guide.json is chapter 1 and notes.json chapter 2, in file-name order.
  const notes = entry(fs.readFileSync(out), 'EPUB/chapter-2.xhtml');
  assert.match(notes, /<a href="chapter-1\.xhtml#install"[^>]*>the install steps<\/a>/);
  assert.match(r.stderr, /\[\[Gide\]\] names no doc/);
});
