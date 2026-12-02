// render --wikilinks <folder> and book turn each [[Target]] naming a doc into a link to that doc's output,
// words kept; an unmatched one stays as written and is listed on stderr with did-you-mean.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import zlib from 'node:zlib';
import { toMarkdown } from '@portable-doc/text';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const wiki = (target, words) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see ' }, { type: 'wikilink', target, children: [{ type: 'text', value: words }] }] });

// A folder of two docs: guide.json titled Guide with an Install heading, notes.json linking to it and to a doc there is not.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'render-wikilinks-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const docs = path.join(dir, 'notes');
fs.mkdirSync(docs);
fs.writeFileSync(path.join(docs, 'guide.json'), JSON.stringify({ title: 'Guide', blocks: [heading('Install')] }));
const notes = path.join(docs, 'notes.json');
fs.writeFileSync(notes, JSON.stringify({ title: 'Notes', blocks: [wiki('Guide#install', 'the install steps'), wiki('Gide', 'a typo')] }));

test('render --format html --wikilinks writes <a href="guide.html#install"> and lists the unknown target', async () => {
  const r = await call(['render', notes, '--format', 'html', '--wikilinks', docs]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<a href="guide\.html#install" class="bp-wikilink">the install steps<\/a>/);
  assert.match(r.stdout, /bp-wikilink--unresolved">a typo</);
  assert.match(r.stderr, /\[\[Gide\]\] at \/blocks\/1 names no doc, left as written; did you mean \[\[Guide\]\]\?/);
  assert.doesNotMatch(r.stderr, /install/);
});

test('render --format markdown --wikilinks writes [words](guide.md#install) and keeps [[Gide]]', async () => {
  const r = await call(['render', notes, '--wikilinks', docs]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /see \[the install steps\]\(guide\.md#install\)/);
  assert.match(r.stdout, /see \[\[Gide\|a typo\]\]/);
  assert.match(r.stderr, /\[\[Gide\]\]/);
});

test('without --wikilinks render writes [[Target]] as before; --wikilinks is refused where it cannot apply', async () => {
  assert.match((await call(['render', notes])).stdout, /\[\[Guide#install\|the install steps\]\]/);
  assert.equal((await call(['render', notes, '--format', 'email', '--wikilinks', docs])).status, 2);
  assert.equal((await call(['render', notes, '--round-trip', '--wikilinks', docs])).status, 2);
  assert.equal((await call(['render', notes, '--wikilinks', notes])).status, 2);
});

test('toMarkdown resolveWikilink: an address makes a link, null keeps the wikilink; round-trip refuses it', () => {
  const doc = [wiki('Guide', 'Guide'), wiki('Other', 'Other')];
  const md = toMarkdown(doc, { resolveWikilink: (t) => (t === 'Guide' ? 'guide.md' : null) });
  assert.match(md, /see \[Guide\]\(guide\.md\)/);
  assert.match(md, /see \[\[Other\]\]/);
  assert.throws(() => toMarkdown(doc, { resolveWikilink: 'guide.md' }), TypeError);
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', resolveWikilink: () => null }), TypeError);
});

// One entry of a zip by name, read by its local headers and inflated.
function entry(bytes, wanted) {
  let at = 0;
  while (bytes.readUInt32LE(at) === 0x04034b50) {
    const method = bytes.readUInt16LE(at + 8);
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    if (bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8') === wanted) return (method === 8 ? zlib.inflateRawSync(body) : body).toString('utf8');
    at = start + size;
  }
  return null;
}

test('book links a wikilink to the chapter of its doc, #heading kept, and lists the unknown one', async () => {
  const out = path.join(dir, 'notes.epub');
  const r = await call(['book', docs, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /\[\[Gide\]\] at \/blocks\/1 names no doc, left as written; did you mean \[\[Guide\]\]\?/);
  // File-name order: guide.json is chapter 1, notes.json chapter 2.
  const chapter = entry(fs.readFileSync(out), 'chapter-2.xhtml');
  assert.match(chapter, /<a href="chapter-1\.xhtml#install" class="bp-wikilink">the install steps<\/a>/);
});
