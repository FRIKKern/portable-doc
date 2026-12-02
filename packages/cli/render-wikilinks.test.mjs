// render --wikilinks <folder> and book turn each [[Target]] that names a doc (title, file name, Target#heading)
// into a link to that doc's output, words kept; one naming no doc stays as written and is listed on stderr.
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-wikilinks-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: 'utf8' });

const text = (value) => ({ type: 'text', value });
const wiki = (target, words) => ({ type: 'wikilink', target, children: [text(words)] });
const notes = {
  title: 'Notes',
  blocks: [
    { type: 'heading', level: 2, content: [text('Later')] },
    { type: 'paragraph', content: [text('see '), wiki('Guide#install', 'the install steps'), text(', '), wiki('Gide', 'Gide'), text(' and '), wiki('#later', 'below')] },
  ],
};
fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify({ title: 'Guide', blocks: [{ type: 'heading', level: 2, content: [text('Install')] }] }));
fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify(notes));

test('render --format html --wikilinks . links [[Guide#install]] to guide.html#install and lists [[Gide]] with did-you-mean', () => {
  const r = run(['render', 'notes.json', '--format', 'html', '--wikilinks', '.']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<a href="guide\.html#install" class="bp-wikilink">the install steps<\/a>/);
  assert.match(r.stdout, /<a href="#later" class="bp-wikilink">below<\/a>/);
  assert.match(r.stdout, /<span data-wikilink="Gide" class="bp-wikilink bp-wikilink--unresolved">Gide<\/span>/);
  assert.equal(r.stderr, 'notes.json: [[Gide]] at /blocks/1 matches no doc or heading; left as written; did you mean [[Guide]]?\n');
});

test('render --format markdown --wikilinks . writes [words](guide.md#install) and keeps [[Gide]]', () => {
  const r = run(['render', 'notes.json', '--wikilinks', '.']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /see \[the install steps\]\(guide\.md#install\), \[\[Gide\]\] and \[below\]\(#later\)/);
  assert.match(r.stderr, /\[\[Gide\]\] at \/blocks\/1 matches no doc or heading; left as written; did you mean \[\[Guide\]\]\?/);
});

test('without --wikilinks nothing changes; with a format it does not serve, or a file for a folder, it is a usage error', () => {
  assert.match(run(['render', 'notes.json']).stdout, /\[\[Guide#install\|the install steps\]\]/);
  assert.equal(run(['render', 'notes.json', '--format', 'text', '--wikilinks', '.']).status, 2);
  assert.equal(run(['render', 'notes.json', '--wikilinks', 'guide.json']).status, 2);
});

test('toMarkdown takes resolveWikilink: an address links, null keeps [[target]], not a function is a TypeError', () => {
  const resolve = (t) => (t === 'Guide#install' ? 'guide.md#install' : null);
  assert.match(toMarkdown(notes, { resolveWikilink: resolve }), /\[the install steps\]\(guide\.md#install\), \[\[Gide\]\] and \[\[#later\|below\]\]/);
  assert.throws(() => toMarkdown(notes, { resolveWikilink: 'guide.md' }), TypeError);
  assert.throws(() => toMarkdown(notes, { mode: 'round-trip', resolveWikilink: resolve }), TypeError);
});

// The entries of a zip by their local headers, inflated: { name: text }.
function unzip(bytes) {
  const out = {};
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50; ) {
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    out[bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8')] = (bytes.readUInt16LE(at + 8) === 8 ? zlib.inflateRawSync(body) : body).toString('utf8');
    at = start + size;
  }
  return out;
}

test('book links [[Guide#install]] to its chapter at the heading, and lists [[Gide]]', () => {
  const r = run(['book', '.', '-o', 'book.epub']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /notes\.json: \[\[Gide\]\] at \/blocks\/1 matches no doc or heading; left as written; did you mean \[\[Guide\]\]\?/);
  const notesPage = unzip(fs.readFileSync(path.join(dir, 'book.epub')))['EPUB/chapter-2.xhtml'];
  assert.match(notesPage, /<a href="chapter-1\.xhtml#install" class="bp-wikilink">the install steps<\/a>/);
  assert.match(notesPage, /<a href="#later" class="bp-wikilink">below<\/a>/);
});
