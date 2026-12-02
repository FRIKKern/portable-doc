import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const notes = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-wikilinks-'));
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-wikilinks-out-'));
after(() => [notes, outDir].forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: notes, encoding: 'utf8' });

const wiki = (target, words) => ({ type: 'wikilink', target, children: [{ type: 'text', value: words }] });
fs.writeFileSync(path.join(notes, 'guide.json'), JSON.stringify({ title: 'Guide', blocks: [{ type: 'heading', level: 2, text: 'Install' }, { type: 'paragraph', content: [{ type: 'text', value: 'Run it.' }] }] }));
fs.writeFileSync(path.join(notes, 'start.json'), JSON.stringify({
  title: 'Start',
  blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Follow ' }, wiki('Guide#install', 'the install steps'), { type: 'text', value: ', then ' }, wiki('Gide', 'Gide'), { type: 'text', value: '.' }] }],
}));

test('render --format html --wikilinks . links a matching [[Target#heading]] to its doc and lists an unknown one', () => {
  const r = run(['render', 'start.json', '--format', 'html', '--wikilinks', '.']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /<a href="guide\.html#install" data-wikilink="Guide#install" class="bp-wikilink">the install steps<\/a>/);
  assert.match(r.stdout, /bp-wikilink--unresolved">Gide<\/span>/, 'an unmatched wikilink stays as written');
  assert.match(r.stderr, /start\.json: wikilink \[\[Gide\]\] at \/blocks\/0 matches no doc; did you mean \[\[Guide\]\]\?/);
  assert.doesNotMatch(r.stderr, /Guide#install/);
});

test('render --format markdown --wikilinks . writes [words](guide.md#install) and keeps an unknown [[Target]]', () => {
  const r = run(['render', 'start.json', '--wikilinks', '.']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Follow \[the install steps\]\(guide\.md#install\), then \[\[Gide\]\]\./);
  assert.match(r.stderr, /\[\[Gide\]\] at \/blocks\/0 matches no doc/);
});

test('render --format text --wikilinks . writes the words and the address', () => {
  const r = run(['render', 'start.json', '--format', 'text', '--wikilinks', '.']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /the install steps \(guide\.txt#install\)/);
});

test('without --wikilinks a wikilink is written as before', () => {
  assert.match(run(['render', 'start.json']).stdout, /\[\[Guide#install\|the install steps\]\]/);
});

test('--wikilinks needs a folder, and html, markdown or text without --round-trip', () => {
  assert.equal(run(['render', 'start.json', '--wikilinks', 'guide.json']).status, 2);
  assert.equal(run(['render', 'start.json', '--format', 'email', '--wikilinks', '.']).status, 2);
  assert.equal(run(['render', 'start.json', '--round-trip', '--wikilinks', '.']).status, 2);
});

// The entries of a zip by their local headers, inflated: { name: text }.
function unzip(bytes) {
  const out = {};
  for (let at = 0; bytes.readUInt32LE(at) === 0x04034b50; ) {
    const [method, size, nameLength] = [bytes.readUInt16LE(at + 8), bytes.readUInt32LE(at + 18), bytes.readUInt16LE(at + 26)];
    const start = at + 30 + nameLength + bytes.readUInt16LE(at + 28);
    const body = bytes.subarray(start, start + size);
    out[bytes.subarray(at + 30, at + 30 + nameLength).toString('utf8')] = (method === 8 ? zlib.inflateRawSync(body) : body).toString('utf8');
    at = start + size;
  }
  return out;
}

test('book links a wikilink to the chapter and heading of the doc it names', () => {
  const out = path.join(outDir, 'notes.epub');
  const r = run(['book', '.', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const entries = unzip(fs.readFileSync(out));
  assert.match(entries['EPUB/chapter-1.xhtml'], /<h2[^>]* id="install"/);
  assert.match(entries['EPUB/chapter-2.xhtml'], /<a href="chapter-1\.xhtml#install" data-wikilink="Guide#install" class="bp-wikilink">the install steps<\/a>/);
  assert.match(r.stderr, /start\.json: wikilink \[\[Gide\]\] at \/blocks\/0 matches no doc; did you mean \[\[Guide\]\]\?/);
});
