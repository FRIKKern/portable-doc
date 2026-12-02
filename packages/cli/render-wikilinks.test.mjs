// render --wikilinks <folder> and book link each [[Target]] that names a doc, as links --check matches it,
// to that doc's output, its words kept; one that names none stays as written and is listed on stderr.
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
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-wikilinks-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const wiki = (target, words) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see ' }, { type: 'wikilink', target, children: [{ type: 'text', value: words }] }] });

// A folder of two docs: guide.json titled Guide with an Install heading, notes.json linking to it and to a doc that is not there.
const dir = path.join(tmp, 'notes');
fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify({ title: 'Guide', blocks: [heading('Install')] }));
fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify({ title: 'Notes', blocks: [wiki('Guide#install', 'the install steps'), wiki('Gide', 'Gide')] }));
const notes = path.join(dir, 'notes.json');

test('render --format html --wikilinks links [[Guide#install]] to guide.html#install, words kept; [[Gide]] is listed', () => {
  const r = run(['render', notes, '--format', 'html', '--wikilinks', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<a href="guide\.html#install" class="bp-wikilink">the install steps<\/a>/);
  assert.match(r.stdout, /data-wikilink="Gide"/);
  assert.match(r.stderr, /wikilink \[\[Gide\]\] at \/blocks\/1 names no doc, left as written; did you mean \[\[Guide\]\]\?/);
  assert.doesNotMatch(r.stderr, /Guide#install/);
});

test('render --format markdown --wikilinks writes [words](guide.md#install) and keeps [[Gide]] as written', () => {
  const r = run(['render', notes, '--format', 'markdown', '--wikilinks', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'see [the install steps](guide.md#install)\n\nsee [[Gide]]\n');
  assert.match(r.stderr, /\[\[Gide\]\] at \/blocks\/1 .*did you mean \[\[Guide\]\]\?/);
});

test('without --wikilinks markdown keeps [[Guide#install|words]]; --wikilinks is a usage error with latex or a file', () => {
  const plain = run(['render', notes, '--format', 'markdown']);
  assert.equal(plain.stdout, 'see [[Guide#install|the install steps]]\n\nsee [[Gide]]\n');
  assert.equal(plain.stderr, '');
  assert.equal(run(['render', notes, '--format', 'latex', '--wikilinks', dir]).status, 2);
  assert.equal(run(['render', notes, '--wikilinks', notes]).status, 2);
});

test('toMarkdown resolveWikilink links a target it gives an address, keeps one it does not; round-trip refuses it', () => {
  const doc = [wiki('Guide', 'the guide'), wiki('Gone', 'Gone')];
  const resolveWikilink = (target) => (target === 'Guide' ? 'guide.md' : undefined);
  assert.equal(toMarkdown(doc, { resolveWikilink }), 'see [the guide](guide.md)\n\nsee [[Gone]]\n');
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', resolveWikilink }), TypeError);
});

// The entries of a zip by their local headers: { name: text }.
function unzip(bytes) {
  const out = {};
  let at = 0;
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    out[bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8')] = (bytes.readUInt16LE(at + 8) === 8 ? zlib.inflateRawSync(body) : body).toString('utf8');
    at = start + size;
  }
  return out;
}

test('book links [[Guide#install]] to the Guide chapter and its heading, and lists [[Gide]]', () => {
  const out = path.join(tmp, 'notes.epub');
  const r = run(['book', dir, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /\[\[Gide\]\] at \/blocks\/1 names no doc, left as written; did you mean \[\[Guide\]\]\?/);
  const entries = unzip(fs.readFileSync(out));
  // guide.json comes first in file-name order, so it is chapter 1 and notes.json chapter 2.
  assert.match(entries['EPUB/chapter-1.xhtml'], /id="install"/);
  assert.match(entries['EPUB/chapter-2.xhtml'], /<a href="chapter-1\.xhtml#install" class="bp-wikilink">the install steps<\/a>/);
});
