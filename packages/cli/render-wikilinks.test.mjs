// render --wikilinks <folder> and book turn a [[Target]] naming a doc there into a link to that doc's output:
// guide.html#install in html, guide.md#install in markdown, chapter-N.xhtml#install in a book. One naming no doc
// stays as written and is listed on stderr with did-you-mean.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import zlib from 'node:zlib';
import { main } from './index.js';
import { toMarkdown } from '@portable-doc/text';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const wiki = (target, alias) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see ' }, { type: 'wikilink', target, children: [{ type: 'text', value: target }], ...(alias ? { alias } : {}) }] });

// A folder of two docs: guide.json titled Guide with an Install heading, notes.json linking to it and to a doc not there.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-wikilinks-'));
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'render-wikilinks-out-'));
after(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(out, { recursive: true, force: true });
});
fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify({ title: 'Guide', blocks: [heading('Install')] }));
fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify({ title: 'Notes', blocks: [wiki('Guide'), wiki('guide#install', 'install it'), wiki('Gide')] }));
const notes = path.join(dir, 'notes.json');
const unmatched = /notes\.json: \[\[Gide\]\] at \/blocks\/2 matches no doc, did you mean \[\[Guide\]\]\?/;

test('render --format html --wikilinks writes <a href="guide.html#install">, and leaves [[Gide]] unresolved and listed', async () => {
  const r = await call(['render', notes, '--format', 'html', '--wikilinks', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<a href="guide\.html"[^>]*>Guide<\/a>/);
  assert.match(r.stdout, /<a href="guide\.html#install"[^>]*>install it<\/a>/);
  assert.match(r.stdout, /bp-wikilink--unresolved">Gide</);
  assert.match(r.stderr, unmatched);
});

test('render --format markdown --wikilinks writes [words](guide.md#install); [[Gide]] stays as written', async () => {
  const r = await call(['render', notes, '--format', 'markdown', '--wikilinks', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /see \[Guide\]\(guide\.md\)/);
  assert.match(r.stdout, /see \[install it\]\(guide\.md#install\)/);
  assert.match(r.stdout, /see \[\[Gide\]\]/);
  assert.match(r.stderr, unmatched);
});

test('without --wikilinks nothing changes, and --wikilinks is refused for email and --round-trip', async () => {
  const r = await call(['render', notes, '--format', 'markdown']);
  assert.match(r.stdout, /see \[\[Guide\]\]/);
  assert.equal(r.stderr, '');
  assert.equal((await call(['render', notes, '--format', 'email', '--wikilinks', dir])).status, 2);
  assert.equal((await call(['render', notes, '--round-trip', '--wikilinks', dir])).status, 2);
  assert.equal((await call(['render', notes, '--wikilinks', notes])).status, 2);
});

test('toMarkdown resolveWikilink links a wikilink mark too, and round-trip mode refuses it', () => {
  const doc = [{ type: 'paragraph', content: [{ type: 'text', value: 'the guide', marks: [{ type: 'wikilink', attrs: { target: 'Guide' } }] }] }];
  assert.equal(toMarkdown(doc, { resolveWikilink: (t) => (t === 'Guide' ? 'guide.md' : undefined) }), '[the guide](guide.md)\n');
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', resolveWikilink: () => 'x' }), TypeError);
});

// The entries of a zip by their local headers, inflated: { name: text }.
function unzip(bytes) {
  const entries = {};
  let at = 0;
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const method = bytes.readUInt16LE(at + 8);
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    entries[bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8')] = (method === 8 ? zlib.inflateRawSync(body) : body).toString('utf8');
    at = start + size;
  }
  return entries;
}

test('book links [[guide#install]] to the Guide chapter and lists [[Gide]]', async () => {
  const epub = path.join(out, 'notes.epub');
  const r = await call(['book', dir, '-o', epub]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, unmatched);
  const chapter = unzip(fs.readFileSync(epub))['EPUB/chapter-2.xhtml'];
  assert.ok(chapter, 'notes is the second chapter');
  assert.match(chapter, /<a href="chapter-1\.xhtml#install"[^>]*>install it<\/a>/);
  assert.match(chapter, /<a href="chapter-1\.xhtml"[^>]*>Guide<\/a>/);
});
