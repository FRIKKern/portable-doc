// relink --redirects <map.json>: each link to an old anchor the map names, inside its doc and from the
// other docs (relative links and wikilinks), moves to the new anchor; a stale entry is skipped with its line.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const guide = {
  title: 'Guide',
  blocks: [
    { type: 'heading', level: 1, content: text('Guide') },
    { type: 'paragraph', content: text('Jump to it', '#install') },
    { type: 'heading', level: 2, content: text('Installation') },
    { type: 'heading', level: 2, content: text('Usage') },
    { type: 'paragraph', content: text('How to use it', '#usage') },
  ],
};
const notes = {
  title: 'Notes',
  blocks: [
    { type: 'paragraph', content: text('Install first', './guide.json#install') },
    { type: 'paragraph', content: [{ type: 'wikilink', target: 'Guide#Install', children: text('install') }] },
    { type: 'paragraph', content: text('Elsewhere', './other.json#install') },
  ],
};
const MAP = [
  { doc: 'guide.json', from: 'install', to: 'installation' },
  { doc: 'guide.json', from: 'usage', to: 'use' },
];

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relink-redirects-'));
  const docs = path.join(dir, 'docs');
  fs.mkdirSync(docs);
  const files = { guide: path.join(docs, 'guide.json'), notes: path.join(docs, 'notes.json'), other: path.join(docs, 'other.json') };
  fs.writeFileSync(files.guide, `${JSON.stringify(guide, null, 2)}\n`);
  fs.writeFileSync(files.notes, `${JSON.stringify(notes, null, 2)}\n`);
  fs.writeFileSync(files.other, `${JSON.stringify({ title: 'Other', blocks: [{ type: 'heading', level: 2, content: text('Start') }] }, null, 2)}\n`);
  const map = path.join(dir, 'redirects.json');
  fs.writeFileSync(map, JSON.stringify(MAP));
  return { dir, docs, map, files };
}

const href = (doc, i) => doc.blocks[i].content[0].marks[0].href;
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

test('relink --redirects rewrites #install inside guide.json and ./guide.json#install elsewhere, wikilinks too', async () => {
  const { dir, docs, map, files } = folder();
  try {
    const r = await call(['relink', '--redirects', map, docs]);
    assert.equal(r.status, 0, r.stderr);
    const g = read(files.guide);
    const n = read(files.notes);
    assert.equal(href(g, 1), '#installation');
    assert.equal(href(n, 0), './guide.json#installation');
    assert.equal(n.blocks[1].content[0].target, 'Guide#installation');
    // A link to another doc's #install is not the one the map names.
    assert.equal(href(n, 2), './other.json#install');
    assert.equal(
      r.stdout,
      [
        `${files.guide}: /blocks/1: #install -> #installation`,
        `${files.notes}: /blocks/0: ./guide.json#install -> ./guide.json#installation`,
        `${files.notes}: /blocks/1: [[Guide#Install]] -> [[Guide#installation]]`,
        '',
      ].join('\n'),
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an entry whose old anchor is still in the doc is skipped with its line, and its links stay', async () => {
  const { dir, docs, map, files } = folder();
  try {
    const r = await call(['relink', '--redirects', map, docs]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /guide\.json#usage -> #use: skipped, #usage is still in the doc, so the redirect is stale\n/);
    assert.equal(href(read(files.guide), 4), '#usage');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('relink --redirects --dry-run lists each change and writes nothing; --json gives the changes and the skipped', async () => {
  const { dir, docs, map, files } = folder();
  try {
    const before = [files.guide, files.notes].map((f) => fs.readFileSync(f, 'utf8'));
    const dry = await call(['relink', '--redirects', map, docs, '--dry-run']);
    assert.equal(dry.status, 0, dry.stderr);
    assert.equal(dry.stdout.split('\n').filter(Boolean).length, 3, dry.stdout);
    const json = await call(['relink', '--redirects', map, docs, '--dry-run', '--json']);
    assert.equal(json.status, 0, json.stderr);
    assert.deepEqual(JSON.parse(json.stdout), [
      { file: files.guide, path: '/blocks/1', from: '#install', to: '#installation' },
      { file: files.notes, path: '/blocks/0', from: './guide.json#install', to: './guide.json#installation' },
      { file: files.notes, path: '/blocks/1', from: '[[Guide#Install]]', to: '[[Guide#installation]]' },
      { skipped: [{ doc: 'guide.json', from: 'usage', to: 'use', why: '#usage is still in the doc, so the redirect is stale' }] },
    ]);
    assert.deepEqual([files.guide, files.notes].map((f) => fs.readFileSync(f, 'utf8')), before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('--dry-run without --redirects, and a file that is not a redirects map, are usage errors', async () => {
  const { dir, docs, files } = folder();
  try {
    assert.equal((await call(['relink', './a.json', './b.json', docs, '--dry-run'])).status, 2);
    const bad = await call(['relink', '--redirects', files.notes, docs]);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /not a redirects map/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
