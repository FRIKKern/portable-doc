import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

const blocks = [
  { type: 'heading', level: 1, id: 'guide', text: 'Guide' },
  { type: 'paragraph', id: 'intro', text: 'A short guide.' },
  { type: 'heading', level: 2, id: 'install', text: 'Install' },
  { type: 'paragraph', id: 'run', text: 'Run the installer.' },
  { type: 'heading', level: 2, id: 'use', text: 'Use' },
  { type: 'paragraph', id: 'open', text: 'Open it.' },
];

/** Runs `fn` with a temp folder holding doc.json, then removes the folder. */
async function withDoc(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'section-'));
  try {
    const file = path.join(dir, 'doc.json');
    fs.writeFileSync(file, JSON.stringify({ blocks }, null, 2));
    return await fn(file, dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('section #install prints that section as Markdown and stops at the next h2', () =>
  withDoc(async (file) => {
    const r = await call(['section', file, '#install']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^## Install\n\nRun the installer\.\n$/);
    assert.doesNotMatch(r.stdout, /Use|Open it|Guide/);
    const json = await call(['section', file, '/blocks/2', '--format', 'json']);
    assert.equal(json.status, 0, json.stderr);
    assert.deepEqual(JSON.parse(json.stdout), blocks.slice(2, 4));
  }));

test('section --list gives every top-level heading with its anchor, words and line', () =>
  withDoc(async (file) => {
    const r = await call(['section', file, '--list']);
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.trimEnd().split('\n');
    assert.equal(lines.length, 3, r.stdout);
    assert.match(lines[0], /^h1 #guide {2}Guide {2}\d+ words {2}line 3$/);
    assert.match(lines[1], /^h2 #install {2}Install {2}\d+ words {2}line 14$/);
    assert.match(lines[2], /^h2 #use {2}Use {2}\d+ words {2}line \d+$/);
    const json = JSON.parse((await call(['section', file, '--list', '--format', 'json'])).stdout);
    assert.deepEqual(json.map((s) => s.anchor), ['guide', 'install', 'use']);
  }));

test('the printed Markdown, edited, goes back with --replace --write: heading id kept, the rest of the doc unchanged', () =>
  withDoc(async (file, dir) => {
    const printed = (await call(['section', file, '#install'])).stdout;
    const md = path.join(dir, 'install.md');
    fs.writeFileSync(md, printed.replace('Run the installer.', 'Run the new installer.\n\nThen restart.'));
    const r = await call(['section', file, '#install', '--replace', md, '--write']);
    assert.equal(r.status, 0, r.stderr);
    const after = JSON.parse(fs.readFileSync(file, 'utf8')).blocks;
    assert.equal(after.length, 7);
    assert.deepEqual(after.slice(0, 2), blocks.slice(0, 2));
    assert.deepEqual(after.slice(5), blocks.slice(4));
    assert.equal(after[2].id, 'install');
    assert.equal(after[2].level, 2);
    assert.match(JSON.stringify(after[2]), /Install/);
    assert.match(JSON.stringify(after[3]), /Run the new installer\./);
    assert.match(JSON.stringify(after[4]), /Then restart\./);
    const ids = after.map((b) => b.id);
    assert.ok(ids.every((id) => typeof id === 'string' && id !== ''), ids.join(' '));
    assert.equal(new Set(ids).size, ids.length, ids.join(' '));
    assert.equal((await call(['validate', file])).status, 0);
  }));

test('an unknown section is exit 2, naming the closest', () =>
  withDoc(async (file) => {
    const r = await call(['section', file, '#instal']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /no section #instal\nDid you mean #install\?/);
  }));
