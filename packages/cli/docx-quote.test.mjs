import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { toDocx } from './docx.js';
import { unzip } from './zip.js';

// A quote in Word: its words in the Quote style, then a line "— " and its speaker (attribution), linked to its
// source (cite) when that is a web address; with no speaker, the address itself.
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-docx-quote-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const quote = (extra, type = 'blockquote') => ({ blocks: [{ type, content: [{ type: 'text', value: 'Ship small.' }], ...extra }] });
const partsOf = (bytes) => new Map(unzip(bytes).map((e) => [e.name, e.data.toString('utf8')]));
const words = (xml) => [...xml.matchAll(/<w:t xml:space="preserve">([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');

// The Quote paragraph's lines (split at its line break), each line's links as [words, address], and the notes.
function written(bytes) {
  const parts = partsOf(bytes);
  const doc = parts.get('word/document.xml');
  const rels = parts.get('word/_rels/document.xml.rels');
  const para = doc.match(/<w:p><w:pPr><w:pStyle w:val="Quote"\/><\/w:pPr>(.*?)<\/w:p>/)?.[1];
  assert.ok(para, 'a Quote paragraph');
  const lines = para.split('<w:br/>').map(words);
  const links = [...para.matchAll(/<w:hyperlink r:id="(rId\d+)">(.*?)<\/w:hyperlink>/g)].map((m) => [words(m[2]), rels.match(new RegExp(`Id="${m[1]}" Type="[^"]+/hyperlink" Target="([^"]*)" TargetMode="External"`))?.[1]]);
  return { lines, links };
}

test('render --format docx writes a quote\'s speaker after a dash, linked to its source', () => {
  const file = path.join(tmp, 'talk.json');
  fs.writeFileSync(file, JSON.stringify(quote({ attribution: 'Ada Lovelace', cite: 'https://example.com/talk' })));
  const out = path.join(tmp, 'talk.docx');
  const r = spawnSync(process.execPath, [path.join(here, 'bin', 'portable-doc.mjs'), 'render', file, '--format', 'docx', '-o', out], { cwd: here, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(written(fs.readFileSync(out)), { lines: ['Ship small.', '— Ada Lovelace'], links: [['Ada Lovelace', 'https://example.com/talk']] });
});

test('a quote\'s speaker with no source is plain; a source with no speaker is its address, linked', () => {
  assert.deepEqual(written(toDocx(quote({ attribution: 'Ada Lovelace' })).data), { lines: ['Ship small.', '— Ada Lovelace'], links: [] });
  assert.deepEqual(written(toDocx(quote({ cite: 'https://example.com/talk' })).data), { lines: ['Ship small.', '— https://example.com/talk'], links: [['https://example.com/talk', 'https://example.com/talk']] });
  assert.deepEqual(written(toDocx(quote({ attribution: 'Ada Lovelace', cite: 'https://example.com/talk' }, 'pullquote')).data), { lines: ['Ship small.', '— Ada Lovelace'], links: [['Ada Lovelace', 'https://example.com/talk']] });
  assert.deepEqual(written(toDocx(quote({})).data), { lines: ['Ship small.'], links: [] });
});

test('a source that is no web address is never a link, and is kept as words', () => {
  assert.deepEqual(written(toDocx(quote({ cite: 'javascript:alert(1)' })).data), { lines: ['Ship small.', '— javascript:alert(1)'], links: [] });
  assert.deepEqual(written(toDocx(quote({ attribution: 'Ada Lovelace', cite: 'javascript:alert(1)' })).data), { lines: ['Ship small.', '— Ada Lovelace, javascript:alert(1)'], links: [] });
  assert.deepEqual(written(toDocx(quote({ attribution: 'Ada', cite: 'Notes on the Engine' })).data), { lines: ['Ship small.', '— Ada, Notes on the Engine'], links: [] });
  assert.doesNotMatch(partsOf(toDocx(quote({ cite: 'javascript:alert(1)' })).data).get('word/_rels/document.xml.rels'), /hyperlink/);
});
