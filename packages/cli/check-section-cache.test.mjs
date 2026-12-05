// SPDX-License-Identifier: Apache-2.0
// check --cache per section over one doc of 300 sections: lint's section rules run again only on the sections
// that changed (counted through sectionRuns), a section moved down keeps its problems at its new place, a heading
// other sections link to, renamed, checks the doc's links again, and an old cache format is discarded with a
// note. Every run prints what a full run prints. Synthetic docs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { sectionRuns } from './check-cache.js';
import { RUN } from './commands/check.js';
import { main } from './index.js';

// Each check run, as "check file".
const calls = [];
for (const check of Object.keys(RUN)) {
  const real = RUN[check];
  RUN[check] = (file, ...rest) => {
    calls.push(`${check} ${path.basename(file)}`);
    return real(file, ...rest);
  };
}

async function call(dir, args) {
  calls.length = 0;
  const before = sectionRuns.count;
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  r.calls = [...calls];
  r.sections = sectionRuns.count - before;
  r.count = (check) => r.calls.filter((c) => c.startsWith(`${check} `)).length;
  return r;
}

const link = (words, href) => ({ type: 'paragraph', content: [{ type: 'text', value: words, marks: [{ type: 'link', href }] }] });

// Section i: a heading and a paragraph, with problems of section rules (repeated-word, bare-url, insecure-link,
// image-alt) and of doc-wide ones (hidden-characters, duplicate-anchor, link-ambiguous) here and there.
function section(i, heading = `Part ${i}`, words = `Note ${i} on the tide.`) {
  const blocks = [{ type: 'heading', level: 2, text: heading }, { type: 'paragraph', text: i % 7 === 0 ? `Moor the the boat ${i}.` : words }];
  if (i % 11 === 0) blocks.push(link('http://example.com/a', 'http://example.com/a'));
  if (i % 13 === 0) blocks.push({ type: 'image', src: 'https://example.com/i.png', alt: '' });
  if (i % 17 === 0) blocks.push({ type: 'paragraph', text: `Zero\u200bwidth ${i}` });
  if (i % 50 === 3) blocks.push({ type: 'heading', level: 3, text: 'Notes' }, link('the guide', `https://example.com/g${i}`));
  if (i === 1) blocks.push(link('the stage', '#part-150'));
  return blocks;
}

function docOf(edit = (i) => section(i)) {
  const blocks = [{ type: 'paragraph', text: 'A long reference doc.' }];
  for (let i = 0; i < 300; i += 1) blocks.push(...edit(i));
  return { title: 'Reference', blocks };
}

// Sections lint runs on with no cache: big.json's, and other.json's one.
const sectionCount = (doc) => 2 + doc.blocks.filter((b) => b.type === 'heading').length;

test('check --cache lints again only the sections that changed and prints what a full run prints', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'check-section-cache-')));
  const put = (doc) => fs.writeFileSync(path.join(dir, 'docs', 'big.json'), JSON.stringify(doc));
  const cacheFile = path.join(dir, '.portable-doc-cache.json');
  try {
    fs.mkdirSync(path.join(dir, '.git'));
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs', 'other.json'), JSON.stringify({ title: 'Other', blocks: [link('the stage', './big.json#part-150')] }));
    let doc = docOf();
    put(doc);
    const fullRun = async () => (await call(dir, ['check', 'docs'])).stdout;

    let full = await fullRun();
    for (const rule of ['repeated-word', 'bare-url', 'insecure-link', 'image-alt', 'hidden-characters', 'duplicate-anchor', 'link-ambiguous']) assert.match(full, new RegExp(`^docs/big\\.json: lint ${rule} `, 'm'), rule);
    let r = await call(dir, ['check', 'docs', '--cache']);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.equal(r.stdout, full);
    assert.equal(r.sections, sectionCount(doc));

    // Nothing changed: no doc and no section is checked.
    r = await call(dir, ['check', 'docs', '--cache']);
    assert.deepEqual(r.calls, []);
    assert.equal(r.sections, 0);
    assert.equal(r.stdout, full);

    // One section edited: lint runs its other rules on the doc once, and its section rules on that section only.
    doc = docOf((i) => section(i, `Part ${i}`, i === 200 ? 'Row the the oars.' : `Note ${i} on the tide.`));
    put(doc);
    r = await call(dir, ['check', 'docs', '--cache']);
    assert.equal(r.count('lint'), 1);
    assert.equal(r.sections, 1);
    const repeats = (text) => text.split('\n').filter((l) => l.includes(' lint repeated-word ')).length;
    const before = repeats(full);
    full = await fullRun();
    assert.equal(repeats(full), before + 1);
    assert.equal(r.stdout, full);

    // A section put in near the top moves every one after it: only it is linted, the rest keep their problems at their new places.
    doc = docOf((i) => (i === 2 ? [...section(1000), ...section(i)] : section(i, `Part ${i}`, i === 200 ? 'Row the the oars.' : `Note ${i} on the tide.`)));
    put(doc);
    r = await call(dir, ['check', 'docs', '--cache']);
    assert.equal(r.sections, 1);
    full = await fullRun();
    assert.equal(r.stdout, full);

    // The heading section 1 and another doc link to, renamed: the links are checked again and found missing.
    doc = docOf((i) => (i === 150 ? section(i, 'Stage 150') : section(i)));
    put(doc);
    r = await call(dir, ['check', 'docs', '--cache']);
    assert.equal(r.count('links'), 2);
    full = await fullRun();
    assert.match(full, /^docs\/big\.json: links missing at /m);
    assert.match(full, /^docs\/other\.json: links missing at /m);
    assert.equal(r.stdout, full);

    // A cache in the older format is discarded with a note, and every section linted again.
    const old = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    fs.writeFileSync(cacheFile, JSON.stringify({ ...old, format: 1 }));
    r = await call(dir, ['check', 'docs', '--cache']);
    assert.match(r.stderr, /^[^\n]*\.portable-doc-cache\.json: was written in an older cache format; checking every doc\n$/);
    assert.equal(r.sections, sectionCount(doc));
    assert.equal(r.stdout, full);
    assert.equal(JSON.parse(fs.readFileSync(cacheFile, 'utf8')).format, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
