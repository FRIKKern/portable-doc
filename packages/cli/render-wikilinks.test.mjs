// render --wikilinks <folder> and book turn each [[target]] naming a doc (title or file name, #heading in it)
// into a link to that doc's output, words kept; an unmatched one stays as written and is listed with did-you-mean.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { after, test } from 'node:test';
import { toMarkdown } from '@portable-doc/text';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'render-wikilinks-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const wiki = (target, alias) => ({ type: 'wikilink', target, children: [{ type: 'text', value: target }], ...(alias ? { alias } : {}) });
const para = (...content) => ({ type: 'paragraph', content });

// guide.json, titled User guide, with an Install heading; notes.json linking to it three ways and to a doc not there.
const dir = path.join(tmp, 'notes');
fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify({ title: 'User guide', blocks: [heading('Install')] }));
fs.writeFileSync(path.join(dir, 'notes.json'), JSON.stringify({
  title: 'Notes',
  blocks: [para({ type: 'text', value: 'Read ' }, wiki('Guide#install', 'the install steps'), { type: 'text', value: ', ' }, wiki('User guide'), { type: 'text', value: ' and ' }, wiki('Gide'))],
}));
const notes = path.join(dir, 'notes.json');

test('render --format html --wikilinks links [[Guide#install]] to guide.html#install, words kept, and lists [[Gide]]', async () => {
  const r = await call(['render', notes, '--format', 'html', '--wikilinks', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<a href="guide\.html#install"[^>]*>the install steps<\/a>/);
  assert.match(r.stdout, /<a href="guide\.html"[^>]*>User guide<\/a>/);
  assert.match(r.stdout, /bp-wikilink--unresolved">Gide</);
  assert.match(r.stderr, /\[\[Gide\]\] at \/blocks\/0 names no doc, kept as written; did you mean \[\[guide\]\]\?/);
});

test('render --format markdown --wikilinks writes [words](guide.md#install) and keeps [[Gide]] as written', async () => {
  const r = await call(['render', notes, '--wikilinks', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'Read [the install steps](guide.md#install), [User guide](guide.md) and [[Gide]]\n');
  assert.match(r.stderr, /\[\[Gide\]\].*did you mean \[\[guide\]\]\?/);
});

test('without --wikilinks nothing changes; --wikilinks is for html or markdown, a folder, and not with --round-trip', async () => {
  const plain = await call(['render', notes]);
  assert.equal(plain.stdout, 'Read [[Guide#install|the install steps]], [[User guide]] and [[Gide]]\n');
  assert.equal(plain.stderr, '');
  assert.equal((await call(['render', notes, '--format', 'text', '--wikilinks', dir])).status, 2);
  assert.equal((await call(['render', notes, '--wikilinks', notes])).status, 2);
  assert.equal((await call(['render', notes, '--round-trip', '--wikilinks', dir])).status, 2);
});

test('toMarkdown resolveWikilink: an address links, null keeps [[target]]; round-trip refuses it', () => {
  const doc = [para(wiki('A'), { type: 'text', value: ' ' }, wiki('B'))];
  assert.equal(toMarkdown(doc, { resolveWikilink: (t) => (t === 'A' ? 'a.md' : null) }), '[A](a.md) [[B]]\n');
  assert.throws(() => toMarkdown(doc, { resolveWikilink: 'a.md' }), TypeError);
  assert.throws(() => toMarkdown(doc, { mode: 'round-trip', resolveWikilink: () => null }), TypeError);
});

// The zip entries' data by name, read by their local headers.
function unzip(bytes) {
  const out = new Map();
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50; ) {
    const method = bytes.readUInt16LE(at + 8);
    const size = bytes.readUInt32LE(at + 18);
    const nameLength = bytes.readUInt16LE(at + 26);
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    out.set(bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8'), (method === 8 ? zlib.inflateRawSync(body) : body).toString('utf8'));
    at = start + size;
  }
  return out;
}

test('book links a wikilink to its doc\'s chapter, chapter-1.xhtml#install, and lists one naming no doc', async () => {
  const out = path.join(tmp, 'notes.epub');
  const r = await call(['book', dir, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const chapter = unzip(fs.readFileSync(out)).get('chapter-2.xhtml');
  assert.match(chapter, /<a href="chapter-1\.xhtml#install"[^>]*>the install steps<\/a>/);
  assert.match(chapter, /<a href="chapter-1\.xhtml"[^>]*>User guide<\/a>/);
  assert.match(r.stderr, /\[\[Gide\]\].*did you mean \[\[guide\]\]\?/);
});
