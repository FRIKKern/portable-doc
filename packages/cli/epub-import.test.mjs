// SPDX-License-Identifier: Apache-2.0
// import book.epub: a book that `book` wrote reads back as one doc, or one doc per chapter with --split;
// a DRM-protected book and a zip bomb are refused.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ENTRY_CAP_MB, unzip, zip } from './zip.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: here, encoding: 'utf8' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-epub-import-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const text = (value) => ({ type: 'text', value });
const book = path.join(tmp, 'handbook.epub');
const headings = (blocks) => blocks.filter((b) => b.type === 'heading').map((b) => b.content.map((t) => t.value ?? '').join(''));
const hrefs = (doc) => [...JSON.stringify(doc).matchAll(/"(?:href|src)":"([^"]*)"/g)].map((m) => m[1]);

before(() => {
  const dir = path.join(tmp, 'handbook');
  fs.mkdirSync(path.join(dir, 'img'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'img', 'map.png'), png);
  fs.writeFileSync(
    path.join(dir, 'a-first.json'),
    JSON.stringify({
      title: 'First',
      blocks: [
        { type: 'heading', level: 2, text: 'Start' },
        { type: 'paragraph', content: [text('Go to '), { type: 'wikilink', target: 'Second#later', alias: 'the later part', children: [] }, text('.')] },
        { type: 'image', src: './img/map.png', alt: 'Map' },
      ],
    }),
  );
  fs.writeFileSync(path.join(dir, 'b-second.json'), JSON.stringify({ title: 'Second', blocks: [{ type: 'heading', level: 2, text: 'Later' }, { type: 'paragraph', text: 'The end.' }] }));
  const r = run(['book', dir, '-o', book]);
  assert.equal(r.status, 0, r.stderr);
});

test('import book.epub -o doc.json: both chapters in spine order, the title and language, the image beside the doc, the cross-chapter link an #anchor', () => {
  const out = path.join(tmp, 'one', 'doc.json');
  fs.mkdirSync(path.dirname(out));
  const r = run(['import', book, '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(doc.title, 'handbook');
  assert.equal(doc.meta.lang, 'en');
  assert.deepEqual(headings(doc.blocks), ['Start', 'Later']);
  const links = hrefs(doc);
  assert.ok(links.includes('#later'), `the wikilink reads #later: ${links}`);
  const src = links.find((h) => h.startsWith('./doc-images/'));
  assert.ok(src, `an image under doc-images/: ${links}`);
  assert.deepEqual(fs.readFileSync(path.join(tmp, 'one', src)), png);
  assert.equal(run(['validate', out]).status, 0);
});

test('import book.epub --split -o folder: one doc per chapter, the cross-chapter link to the other doc', () => {
  const out = path.join(tmp, 'split');
  const r = run(['import', book, '--split', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  const files = fs.readdirSync(out).filter((f) => f.endsWith('.json')).sort();
  assert.deepEqual(files, ['01-first.json', '02-second.json']);
  const [first, second] = files.map((f) => JSON.parse(fs.readFileSync(path.join(out, f), 'utf8')));
  assert.deepEqual([first.title, second.title], ['First', 'Second']);
  assert.deepEqual(headings(second.blocks), ['Later']);
  assert.ok(hrefs(first).includes('./02-second.json#later'), hrefs(first).join(' '));
  const src = hrefs(first).find((h) => h.startsWith('./handbook-images/'));
  assert.deepEqual(fs.readFileSync(path.join(out, src)), png);
});

test('a book with META-INF/encryption.xml naming a DRM cipher is refused', () => {
  const entries = unzip(fs.readFileSync(book)).map((e) => ({ name: e.name, data: e.data, store: e.name === 'mimetype' }));
  const enc = '<?xml version="1.0"?><encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></enc:EncryptedData></encryption>';
  const locked = path.join(tmp, 'locked.epub');
  fs.writeFileSync(locked, zip([...entries, { name: 'META-INF/encryption.xml', data: enc }]));
  const r = run(['import', locked, '-o', path.join(tmp, 'locked.json')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /DRM-protected/);
  assert.ok(!fs.existsSync(path.join(tmp, 'locked.json')));
});

test('a zip bomb is refused by the zip caps', () => {
  const entries = unzip(fs.readFileSync(book)).map((e) => ({ name: e.name, data: e.data, store: e.name === 'mimetype' }));
  const bomb = path.join(tmp, 'bomb.epub');
  fs.writeFileSync(bomb, zip([...entries, { name: 'EPUB/bomb.bin', data: Buffer.alloc((ENTRY_CAP_MB + 1) * 1024 * 1024) }]));
  const r = run(['import', bomb, '-o', path.join(tmp, 'bomb.json')]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, new RegExp(`EPUB/bomb\\.bin: inflates past ${ENTRY_CAP_MB} MB`));
});
