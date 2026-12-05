// SPDX-License-Identifier: Apache-2.0
// portable-doc badge: flat SVG badges of a docs folder, graded by the metric's limits, escaped,
// accessible and the same bytes on every run.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { colourOf, textWidth } from './commands/badge.js';
import { main } from './index.js';
import { elements, parseXml } from './xml-read.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-badge-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const link = (href) => ({ type: 'text', value: `the ${href.slice(2, -5)} page`, marks: [{ type: 'link', href }] });
const CLEAN = { title: 'Harbour', meta: { lang: 'en' }, blocks: [{ type: 'heading', level: 1, text: 'Harbour' }, { type: 'paragraph', text: 'The tide table.' }] };
// Three dead links: three problems.
const DEAD = { title: 'Fuel', meta: { lang: 'en' }, blocks: [{ type: 'heading', level: 1, text: 'Fuel' }, { type: 'paragraph', content: [link('./north.json'), { type: 'text', value: ', ' }, link('./south.json'), { type: 'text', value: ', ' }, link('./west.json')] }] };

function folder(name, docs) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  for (const [file, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, file), JSON.stringify(doc));
  return dir;
}
const messy = folder('messy', { 'harbour.json': CLEAN, 'fuel.json': DEAD });
const tidy = folder('tidy', { 'harbour.json': CLEAN });

async function badge(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['badge', ...args], io);
  return r;
}

/** The badge's root element, its title text, its two texts (label, value) as written and its rects' fills. */
function read(svg) {
  const root = parseXml(svg);
  const all = [...elements(root)];
  return { root, title: all.find((e) => e.name === 'title')?.text, texts: all.filter((e) => e.name === 'text').map((e) => e.text), fills: all.filter((e) => e.name === 'rect').map((e) => e.attrs.fill) };
}

test('--metric problems on a folder with 3 problems reads problems | 3 in amber', async () => {
  const r = await badge([messy, '--metric', 'problems']);
  assert.equal(r.status, 0, r.stderr);
  const b = read(r.stdout);
  assert.deepEqual(b.texts, ['problems', '3']);
  assert.equal(b.fills[0], '#a15c00');
  assert.equal(b.root.attrs['aria-label'], 'problems: 3');
  assert.equal(b.title, 'problems: 3');
  assert.equal(b.root.attrs.role, 'img');
});

test('0 problems is green, and --ok and --warn move the limits', async () => {
  assert.equal(read((await badge([tidy, '--metric', 'problems'])).stdout).fills[0], '#2e7d32');
  assert.equal(read((await badge([messy, '--metric', 'problems', '--ok', '3'])).stdout).fills[0], '#2e7d32');
  assert.equal(read((await badge([messy, '--metric', 'problems', '--warn', '2'])).stdout).fills[0], '#c62828');
  assert.equal(colourOf('a11y', 95), 'green');
  assert.equal(colourOf('a11y', 75), 'amber');
  assert.equal(colourOf('a11y', 50), 'red');
  assert.equal(colourOf('words', 50), 'blue');
  const wrong = await badge([messy, '--metric', 'problems', '--ok', '5', '--warn', '2']);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /--warn must be at or over --ok/);
});

test('--label changes the left text, and a label with < & is escaped', async () => {
  assert.deepEqual(read((await badge([messy, '--metric', 'problems', '--label', 'doc issues'])).stdout).texts, ['doc issues', '3']);
  const r = await badge([messy, '--metric', 'problems', '--label', 'a < b & "c"']);
  assert.match(r.stdout, /a &lt; b &amp; &quot;c&quot;/);
  assert.doesNotMatch(r.stdout, /a < b/);
  const b = read(r.stdout);
  assert.deepEqual(b.texts, ['a &lt; b &amp; &quot;c&quot;', '3']);
  assert.equal(b.root.attrs['aria-label'], 'a < b & "c": 3');
});

test('two runs give identical bytes, and the width comes from the fixed table', async () => {
  const one = await badge([messy, '--metric', 'words']);
  const two = await badge([messy, '--metric', 'words']);
  assert.equal(one.stdout, two.stdout);
  assert.equal(textWidth('il'), 6);
  assert.equal(textWidth('problems'), Math.ceil((69 + 47 + 67 + 69 + 30 + 66 + 107 + 57) / 10));
  assert.equal(read(one.stdout).root.attrs.width, `${textWidth('words') + 10 + textWidth(read(one.stdout).texts[1]) + 10}`);
});

test('several metrics write one file each into the -o folder', async () => {
  const out = path.join(tmp, 'badges');
  const r = await badge([messy, '--metric', 'docs', '--metric', 'links,a11y', '-o', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readdirSync(out).sort(), ['a11y.svg', 'docs.svg', 'links.svg']);
  assert.deepEqual(read(fs.readFileSync(path.join(out, 'docs.svg'), 'utf8')).texts, ['docs', '2']);
  assert.deepEqual(read(fs.readFileSync(path.join(out, 'links.svg'), 'utf8')).texts, ['links', '3 dead']);
  assert.equal(read(fs.readFileSync(path.join(out, 'a11y.svg'), 'utf8')).texts[0], 'accessibility');
});

test('usage errors: no metric, an unknown one, several without -o, stdin', async () => {
  for (const [args, words] of [
    [[messy], /give --metric/],
    [[messy, '--metric', 'stars'], /--metric takes docs, words, problems, links, a11y, not stars/],
    [[messy, '--metric', 'docs,words'], /several metrics need -o/],
    [['-', '--metric', 'docs'], /does not read stdin/],
    [[messy, '--metric', 'docs', '--ok', '1'], /docs and words are counts/],
  ]) {
    const r = await badge(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, words);
  }
});
