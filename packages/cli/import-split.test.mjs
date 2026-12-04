// SPDX-License-Identifier: Apache-2.0
// import --split <level> -o <folder>: one file imported as usual, then cut as split cuts it, with index.json and links between parts moved.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { run } from './commands/import.js';
import { splitLevel } from './import-split.js';
import { zip } from './zip.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-import-split-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await run(args, io);
  return r;
}
const load = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const hrefs = (doc) => [...JSON.stringify(doc).matchAll(/"href":"([^"]+)"/g)].map((m) => m[1]);

const handbook = `---
title: Handbook
author: Ann
---

Read this first, then [the setup](#setup).

## Setup

Install it, then [use it](#use-it).

## Use it

Run it. Back to [setup](#setup), on to [questions](#faq).

## FAQ

Ask away.
`;

test('a Markdown file with three ## sections splits at 2 into three docs and an index, each link to another part ./part.json#anchor', async () => {
  const file = path.join(tmp, 'handbook.md');
  fs.writeFileSync(file, handbook);
  const whole = path.join(tmp, 'whole.json');
  assert.equal((await call([file, '-o', whole])).status, 0);
  const meta = load(whole).meta;
  assert.ok(meta);
  const folder = path.join(tmp, 'parts');
  const r = await call([file, '--split', '2', '-o', folder]);
  assert.equal(r.status, 0, r.stderr);
  const names = ['index.json', '01-setup.json', '02-use-it.json', '03-faq.json'];
  assert.equal(r.stdout, names.map((n) => `${path.join(folder, n)}\n`).join(''));
  assert.deepEqual(fs.readdirSync(folder).sort(), [...names].sort());
  const [index, setup, use, faq] = names.map((n) => load(path.join(folder, n)));
  assert.deepEqual([setup.title, use.title, faq.title], ['Setup', 'Use it', 'FAQ']);
  for (const part of [index, setup, use, faq]) assert.deepEqual(part.meta, meta);
  assert.equal(index.title, 'Handbook');
  // Content before the first ## lands in index.json, its link moved, then the list of parts.
  assert.match(JSON.stringify(index.blocks[0]), /Read this first/);
  assert.deepEqual(hrefs(index), ['./01-setup.json#setup', './01-setup.json', './02-use-it.json', './03-faq.json']);
  assert.deepEqual(hrefs(setup), ['./02-use-it.json#use-it']);
  assert.deepEqual(hrefs(use), ['./01-setup.json#setup', './03-faq.json#faq']);
  assert.deepEqual(hrefs(faq), []);
  assert.match(r.stderr, /01-setup\.json: .*: link #use-it -> \.\/02-use-it\.json#use-it/);
});

test('an -o folder already there is refused without --force, and written into with it', async () => {
  const file = path.join(tmp, 'again.md');
  fs.writeFileSync(file, handbook);
  const folder = path.join(tmp, 'there');
  fs.mkdirSync(folder);
  const refused = await call([file, '--split=2', '-o', folder]);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /already there \(--force writes into it\)/);
  assert.deepEqual(fs.readdirSync(folder), []);
  const forced = await call([file, '--split=2', '-o', folder, '--force']);
  assert.equal(forced.status, 0, forced.stderr);
  assert.equal(fs.readdirSync(folder).length, 4);
});

test('a .docx with Heading 1 sections splits at 1; the paragraph before the first heading lands in index.json', async () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const p = (words, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${words}</w:t></w:r></w:p>`;
  const body = [p('Before any chapter.'), p('Tides', 'Heading1'), p('Low and high.'), p('Reefs', 'Heading1'), p('Coral.')].join('');
  const styles = `<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>`;
  const file = path.join(tmp, 'guide.docx');
  fs.writeFileSync(file, zip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
    { name: 'word/document.xml', data: `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}</w:body></w:document>` },
    { name: 'word/styles.xml', data: styles },
  ]));
  const folder = path.join(tmp, 'guide');
  const r = await call([file, '--split', '1', '-o', folder]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(folder).sort(), ['01-tides.json', '02-reefs.json', 'index.json']);
  const index = load(path.join(folder, 'index.json'));
  assert.match(JSON.stringify(index.blocks[0]), /Before any chapter/);
  assert.deepEqual(hrefs(index), ['./01-tides.json', './02-reefs.json']);
  const tides = load(path.join(folder, '01-tides.json'));
  assert.equal(tides.title, 'Tides');
  assert.equal(tides.blocks[0].type, 'heading');
  assert.match(JSON.stringify(tides.blocks), /Low and high/);
});

test('--split takes a level from 1 to 3 and -o a folder; a bare --split (an EPUB\'s) is left to the parser', async () => {
  const file = path.join(tmp, 'handbook.md');
  await assert.rejects(call([file, '--split', '4', '-o', path.join(tmp, 'four')]), /--split takes a whole number from 1 to 3, not "4"/);
  await assert.rejects(call([file, '--split', '2']), /--split <level> needs -o naming a folder/);
  await assert.rejects(call([file, '-o', path.join(tmp, 'x.json'), '--force']), /--force goes with --split <level>/);
  assert.deepEqual(splitLevel(['book.epub', '--split', '-o', 'out']), { args: ['book.epub', '--split', '-o', 'out'], level: undefined });
  assert.deepEqual(splitLevel(['a.md', '--split', '3', '-o', 'out']), { args: ['a.md', '-o', 'out'], level: '3' });
});
