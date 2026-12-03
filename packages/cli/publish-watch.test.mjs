// SPDX-License-Identifier: Apache-2.0
// publish --watch: after the first publish, a saved doc writes only the files whose bytes changed (its page, and
// mkdocs.yml only when a title changes); the site folder is never watched; --prune removes a deleted doc's page;
// Ctrl-C exits 0.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { run } from './commands/publish.js';
import { main } from './index.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const OLD = 1_000_000; // seconds: an mtime no write of today's can have
const doc = (title, words) => JSON.stringify({ title, blocks: [{ id: 'p', type: 'paragraph', content: [{ type: 'text', value: words }] }] });
const SITE = ['docs/a.md', 'docs/b.md', 'mkdocs.yml'];

/** A temp folder with docs a and b under src/, published to `out` with --watch over a fake watcher and clock. */
async function harness(out = 'site', args = []) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-watch-')));
  const at = (rel) => path.join(dir, rel);
  fs.mkdirSync(at('src'));
  fs.writeFileSync(at('src/a.json'), doc('Anchors', 'Drop it at noon.'));
  fs.writeFileSync(at('src/b.json'), doc('Berths', 'Tie up north.'));
  const printed = [];
  const err = [];
  const timers = new Map();
  let next = 1;
  let listener;
  let watching;
  const ready = new Promise((resolve) => (watching = resolve));
  const watched = [];
  const watch = (root, options, fn) => (watched.push([root, options]), (listener = fn), watching(), { close() {}, on() {} });
  const clock = { setTimeout: (fn) => (timers.set(next, fn), next++), clearTimeout: (id) => void timers.delete(id) };
  let stop;
  const stopped = new Promise((resolve) => (stop = resolve));
  const io = { stdout: (t) => void printed.push(t), stderr: (t) => void err.push(t), readStdin: async () => '', stdinIsTTY: false };
  const done = run([at('src'), '--to', 'mkdocs', '-o', at(out), '--watch', ...args], io, { watch, clock, stopped });
  await Promise.race([ready, done]);
  const site = (rel) => at(path.join(out, rel));
  return {
    at,
    site,
    out: printed,
    err,
    watched,
    timers,
    /** Set every site file's mtime far back, so a later write shows. */
    age: () => SITE.forEach((rel) => fs.existsSync(site(rel)) && fs.utimesSync(site(rel), OLD, OLD)),
    touched: () => SITE.filter((rel) => fs.existsSync(site(rel)) && fs.statSync(site(rel)).mtimeMs !== OLD * 1000),
    event: (name, kind = 'change') => listener(kind, name),
    /** Let the 150 ms pass: run each waiting timer and its publish. */
    async tick() {
      const due = [...timers.values()];
      timers.clear();
      await Promise.all(due.map((fn) => fn()));
    },
    async end() {
      stop();
      const code = await done;
      fs.rmSync(dir, { recursive: true });
      return code;
    },
  };
}

test('publish --to mkdocs --watch writes the site, then a save rewrites only its page, a retitle its page and mkdocs.yml, and an unchanged save nothing', async () => {
  const h = await harness();
  assert.deepEqual(h.watched, [[h.at('src'), { recursive: true }]]);
  assert.match(fs.readFileSync(h.site('mkdocs.yml'), 'utf8'), /"Anchors": "a\.md"/);
  h.age();

  fs.writeFileSync(h.at('src/a.json'), doc('Anchors', 'Drop it at dusk.'));
  h.event('a.json');
  h.event('a.json', 'rename'); // an editor that saves by rename: one burst, one publish
  assert.equal(h.timers.size, 1);
  await h.tick();
  assert.deepEqual(h.touched(), ['docs/a.md']);
  assert.match(fs.readFileSync(h.site('docs/a.md'), 'utf8'), /dusk/);
  assert.match(h.out.join(''), /docs[/\\]a\.md: written\n$/);

  h.age();
  fs.writeFileSync(h.at('src/a.json'), doc('Anchorage', 'Drop it at dusk.'));
  h.event('a.json');
  await h.tick();
  assert.deepEqual(h.touched(), ['docs/a.md', 'mkdocs.yml']);
  assert.match(fs.readFileSync(h.site('mkdocs.yml'), 'utf8'), /"Anchorage": "a\.md"/);

  h.age();
  const said = h.out.length;
  h.event('a.json');
  await h.tick();
  assert.deepEqual(h.touched(), [], 'a save that changes nothing writes nothing');
  assert.equal(h.out.length, said, 'and names nothing');

  // A doc saved invalid keeps its last page.
  fs.writeFileSync(h.at('src/a.json'), JSON.stringify({ blocks: [{ id: 'p' }] }));
  h.event('a.json');
  await h.tick();
  assert.deepEqual(h.touched(), []);
  assert.match(h.err.join(''), /a\.json: not published again; its page keeps the last valid save/);
  assert.equal(await h.end(), 0);
});

test('a site folder inside the docs folder is never watched; a deleted doc leaves its page, and --prune removes it', async () => {
  const inside = await harness('src/site');
  for (const name of ['site/docs/a.md', 'site/mkdocs.yml', 'site/x.json', '.#a.json', 'node_modules/x.json']) inside.event(name);
  assert.equal(inside.timers.size, 0, 'publish writing its own site starts nothing');
  fs.rmSync(inside.at('src/a.json'));
  inside.event('a.json', 'rename');
  await inside.tick();
  assert.ok(fs.existsSync(inside.site('docs/a.md')));
  assert.match(inside.out.join(''), /a\.json: deleted; .*a\.md is now orphaned \(--prune removes it\)\n/);
  assert.doesNotMatch(fs.readFileSync(inside.site('mkdocs.yml'), 'utf8'), /a\.md/, 'the nav drops it');
  assert.equal(await inside.end(), 0);

  const pruned = await harness('site', ['--prune']);
  fs.rmSync(pruned.at('src/a.json'));
  pruned.event('a.json', 'rename');
  await pruned.tick();
  assert.ok(!fs.existsSync(pruned.site('docs/a.md')), '--prune removes its page');
  assert.ok(fs.existsSync(pruned.site('docs/b.md')));
  assert.doesNotMatch(fs.readFileSync(pruned.site('.portable-doc-publish'), 'utf8'), /a\.md/, 'and its record');
  // A doc that comes back is published again.
  fs.writeFileSync(pruned.at('src/a.json'), doc('Anchors', 'Back at dawn.'));
  pruned.event('a.json', 'rename');
  await pruned.tick();
  assert.match(fs.readFileSync(pruned.site('docs/a.md'), 'utf8'), /dawn/);
  assert.match(fs.readFileSync(pruned.site('mkdocs.yml'), 'utf8'), /"Anchors": "a\.md"/);

  for (const [args, words] of [
    [['--prune'], /--prune goes with --watch/],
    [['--watch', '--dry-run'], /does not go with --dry-run/],
  ]) {
    let err = '';
    const io = { stdout: () => {}, stderr: (t) => void (err += t), readStdin: async () => '', stdinIsTTY: false };
    assert.equal(await main(['publish', pruned.at('src'), '--to', 'mkdocs', '-o', pruned.at('other'), ...args], io), 2);
    assert.match(err, words);
  }
  assert.equal(await pruned.end(), 0);
});

test('SIGINT stops publish --watch with exit 0', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'publish-watch-'));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src/a.json'), doc('Anchors', 'Drop it at noon.'));
  const child = spawn(process.execPath, [BIN, 'publish', 'src', '--to', 'mkdocs', '-o', 'site', '--watch'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    let stderr = '';
    const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
    await new Promise((resolve, reject) => {
      child.stderr.on('data', (chunk) => {
        stderr += chunk;
        if (stderr.includes('Ctrl-C stops')) resolve();
      });
      child.on('exit', () => reject(new Error(`exited before watching: ${stderr}`)));
    });
    child.kill('SIGINT');
    assert.deepEqual(await exited, { code: 0, signal: null });
    assert.ok(fs.existsSync(path.join(dir, 'site/docs/a.md')));
  } finally {
    child.kill();
    fs.rmSync(dir, { recursive: true });
  }
});
