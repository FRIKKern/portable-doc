// SPDX-License-Identifier: Apache-2.0
// rename <folder> <new folder>: every file under the folder keeps its place under the new one, and each link
// into, out of and within it still names the same file afterwards.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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

const link = (id, href) => ({ type: 'paragraph', id, content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href }] }] });
const head = (id) => ({ type: 'heading', id, level: 2, content: [{ type: 'text', value: id }] });
const hrefs = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).blocks.flatMap((b) => (b.content?.[0]?.marks ?? []).map((m) => m.href).concat(b.src ?? []));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/** A git repo: index.json and api.json at the top, guides/ holding three docs and an image. */
function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rename-folder-')));
  const at = (name) => path.join(dir, name);
  const put = (name, doc) => (fs.mkdirSync(path.dirname(at(name)), { recursive: true }), fs.writeFileSync(at(name), typeof doc === 'string' || Buffer.isBuffer(doc) ? doc : JSON.stringify(doc)));
  put('index.json', { title: 'Index', blocks: [link('in', './guides/a.json#start'), link('api', './api.json')] });
  put('api.json', { title: 'API', blocks: [head('calls'), link('back', './guides/c.json')] });
  put('guides/a.json', { title: 'A', blocks: [head('start'), link('out', '../api.json#calls'), link('near', './b.json')] });
  put('guides/b.json', { title: 'B', blocks: [link('to-c', 'c.json#end'), { type: 'image', id: 'map', src: './img/map.png', alt: 'A map' }] });
  put('guides/c.json', { title: 'C', blocks: [head('end'), link('up', '../index.json')] });
  put('guides/img/map.png', PNG);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['add', '-A'], { cwd: dir });
  return { dir, at };
}

test('rename moves a folder: each file keeps its place, links in, out and within it still resolve, git sees the moves', async () => {
  const { dir, at } = repo();
  try {
    const kept = fs.readFileSync(at('guides/b.json'), 'utf8');
    const r = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir, '--json']);
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.deepEqual(out.files.map((f) => path.relative(dir, f.to)), ['handbook/guides/a.json', 'handbook/guides/b.json', 'handbook/guides/c.json', 'handbook/guides/img/map.png']);
    assert.deepEqual(out.changed.map((c) => [path.relative(dir, c.file), c.from, c.to]).sort(), [
      ['api.json', './guides/c.json', './handbook/guides/c.json'],
      ['handbook/guides/a.json', '../api.json#calls', '../../api.json#calls'],
      ['handbook/guides/c.json', '../index.json', '../../index.json'],
      ['index.json', './guides/a.json#start', './handbook/guides/a.json#start'],
    ]);
    assert.equal(fs.existsSync(at('guides')), false);
    assert.deepEqual(fs.readFileSync(at('handbook/guides/img/map.png')), PNG);
    // Links between moved docs name the same files from the same places, so b.json is moved as it was.
    assert.equal(fs.readFileSync(at('handbook/guides/b.json'), 'utf8'), kept);
    assert.deepEqual(hrefs(at('handbook/guides/a.json')), ['../../api.json#calls', './b.json']);
    assert.deepEqual(hrefs(at('index.json')), ['./handbook/guides/a.json#start', './api.json']);
    const tracked = execFileSync('git', ['ls-files'], { cwd: dir, encoding: 'utf8' }).trim().split('\n');
    assert.ok(tracked.includes('handbook/guides/img/map.png') && !tracked.some((f) => f.startsWith('guides/')), tracked.join(' '));

    const check = await call(['links', '--check', dir]);
    assert.equal(check.status, 0, check.stdout + check.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rename of a folder: --dry-run writes nothing, into itself and onto a file there are refused, --force overwrites', async () => {
  const { dir, at } = repo();
  const files = ['index.json', 'api.json', 'guides/a.json', 'guides/b.json', 'guides/c.json'];
  const snapshot = () => files.map((f) => fs.readFileSync(at(f), 'utf8'));
  try {
    const was = snapshot();
    const dry = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir, '--dry-run']);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /img\/map\.png -> .*handbook\/guides\/img\/map\.png \(dry run\)\n/);
    assert.match(dry.stdout, /index\.json: \/blocks\/0: \.\/guides\/a\.json#start -> \.\/handbook\/guides\/a\.json#start\n/);
    assert.equal(fs.existsSync(at('handbook')), false);
    assert.deepEqual(snapshot(), was);

    const into = await call(['rename', at('guides'), at('guides/old'), '--root', dir]);
    assert.equal(into.status, 2);
    assert.match(into.stderr, /a folder cannot move into itself/);

    fs.mkdirSync(at('handbook/guides'), { recursive: true });
    fs.writeFileSync(at('handbook/guides/b.json'), '{"blocks":[]}');
    const onto = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir]);
    assert.equal(onto.status, 2);
    assert.match(onto.stderr, /b\.json is there already; give --force to overwrite it/);
    assert.deepEqual(snapshot(), was);

    const forced = await call(['rename', at('guides'), at('handbook/guides'), '--root', dir, '--force']);
    assert.equal(forced.status, 0, forced.stderr);
    assert.deepEqual(hrefs(at('handbook/guides/b.json')), ['c.json#end', './img/map.png']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
