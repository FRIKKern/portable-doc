import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { SETTLE_MS, run } from './commands/watch.js';
import { main } from './index.js';

// The watch, the clock and the stop are fakes: a test saves a file, tells the watch it changed,
// moves the clock on and reads what was printed. No timer runs.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-watch-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const words = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const clean = { blocks: [words('Boats leave at noon.')] };
const noAlt = { blocks: [words('The harbour.'), { type: 'image', src: 'https://example.com/harbour.png' }] };
const altLine = (file) => `${file}: lint image-alt at /blocks/1: the image has no alt text; say what it shows in alt\n`;

let n = 0;
/** Start `watch` on a new folder holding `docs`; resolves once it watches. */
async function start(docs, args = []) {
  const dir = path.join(tmp, `f${++n}`);
  fs.mkdirSync(dir);
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  const w = { dir, out: '', err: '', now: 0, timers: new Set(), file: (name) => path.join(dir, name) };
  const io = { stdout: (t) => void (w.out += t), stderr: (t) => void (w.err += t), readStdin: async () => '', stdinIsTTY: false };
  let watching, stop;
  const watched = new Promise((resolve) => (watching = resolve));
  const stopped = new Promise((resolve) => (stop = resolve));
  const watch = (folder, options, listener) => {
    Object.assign(w, { watchedWith: [folder, options], listener });
    watching();
    return { close: () => void (w.closed = true), on() {} };
  };
  const clock = { after: (ms, fn) => (w.timers.add((fn.at = w.now + ms, fn)), () => w.timers.delete(fn)) };
  const exit = run([dir, '--no-config', ...args], io, { watch, clock, stopped: () => stopped });
  await Promise.race([watched, exit.then((code) => assert.fail(`watch ended before it watched, exit ${code}: ${w.err}`))]);
  return Object.assign(w, {
    /** Everything printed since the last take. */
    take: () => [w.out, (w.out = '')][0],
    /** Write `doc` (or text) to `name` and say it changed, as fs.watch would. */
    save(name, doc) {
      fs.writeFileSync(w.file(name), typeof doc === 'string' ? doc : JSON.stringify(doc));
      w.listener('change', name);
    },
    /** Move the clock on `ms` and wait for each recheck that came due. */
    async tick(ms = SETTLE_MS) {
      w.now += ms;
      for (const fn of [...w.timers].filter((f) => f.at <= w.now)) w.timers.delete(fn) && (await fn());
    },
    async stop() {
      stop();
      const code = await exit;
      assert.ok(w.closed, 'the watcher was not closed');
      return code;
    },
  });
}

test('watch checks the folder once, as check does, prints a total, and Ctrl-C ends it with 0', async () => {
  const w = await start({ 'a.json': clean, 'b.json': noAlt });
  assert.equal(w.take(), `${altLine(w.file('b.json'))}total: 1 problem in 1 of 2 docs\n`);
  assert.deepEqual(w.watchedWith, [w.dir, { recursive: true }]);
  assert.match(w.err, /Ctrl-C stops/);
  assert.equal(await w.stop(), 0);
});

test('saving a broken doc prints its problem, fixing it prints clean now, an unchanged save prints nothing', async () => {
  const w = await start({ 'guide.json': clean, 'other.json': clean });
  assert.equal(w.take(), 'total: no problems in 2 docs\n');
  w.save('guide.json', noAlt);
  await w.tick(SETTLE_MS - 1);
  assert.equal(w.take(), '', 'nothing before 150 ms');
  await w.tick(1);
  assert.equal(w.take(), `${altLine(w.file('guide.json'))}total: 1 problem in 1 of 2 docs\n`);
  w.save('guide.json', { blocks: [...noAlt.blocks, words('More text, same problem.')] });
  await w.tick();
  assert.equal(w.take(), '', 'the same problems again print nothing');
  w.save('guide.json', clean);
  await w.tick();
  assert.equal(w.take(), `${w.file('guide.json')}: clean now\ntotal: no problems in 2 docs\n`);
  w.save('guide.json', clean);
  await w.tick();
  assert.equal(w.take(), '', 'a clean doc saved clean prints nothing');
  assert.equal(await w.stop(), 0);
});

test('a burst of saves is one check, 150 ms after the last', async () => {
  const w = await start({ 'a.json': clean });
  w.take();
  w.save('a.json', '{ "blocks": [');
  await w.tick(100);
  w.save('a.json', noAlt);
  assert.equal(w.timers.size, 1, 'the second save replaced the first');
  await w.tick(100);
  assert.equal(w.take(), '');
  await w.tick(50);
  assert.equal(w.take(), `${altLine(w.file('a.json'))}total: 1 problem in 1 of 1 doc\n`);
  assert.equal(await w.stop(), 0);
});

test('a new doc, bad JSON and a removed doc are each a change; temp files, dot folders and the config are not', async () => {
  const w = await start({ 'a.json': clean });
  w.take();
  w.save('new.json', noAlt);
  await w.tick();
  assert.equal(w.take(), `${altLine(w.file('new.json'))}total: 1 problem in 1 of 2 docs\n`);
  w.save('a.json', '{ "blocks": [');
  await w.tick();
  const [bad, sum] = w.take().split('\n');
  assert.ok(bad.startsWith(`${w.file('a.json')}: `), bad);
  assert.equal(sum, 'total: 2 problems in 2 of 2 docs');
  fs.rmSync(w.file('new.json'));
  w.listener('rename', 'new.json');
  await w.tick();
  assert.equal(w.take(), `${w.file('new.json')}: removed\ntotal: 1 problem in 1 of 1 doc\n`);
  for (const name of ['a.json~', '.a.json.swp', '.#a.json', 'a.json.tmp', path.join('.git', 'x.json'), path.join('node_modules', 'x.json'), 'portable-doc.json', null]) w.listener('change', name);
  assert.equal(w.timers.size, 0, 'none of them is a doc');
  assert.equal(await w.stop(), 0);
});

test('watch exits 2 for stdin, two folders, a file or an unknown check', async () => {
  const file = path.join(tmp, 'one.json');
  fs.writeFileSync(file, JSON.stringify(clean));
  for (const [args, said] of [
    [['-'], 'does not read stdin'],
    [[tmp, tmp], 'give one folder'],
    [[file], 'is not a folder'],
    [[tmp, '--skip', 'nope'], 'unknown check'],
  ]) {
    let err = '';
    const io = { stdout() {}, stderr: (t) => void (err += t), readStdin: async () => '', stdinIsTTY: false };
    assert.equal(await main(['watch', ...args], io), 2, args.join(' '));
    assert.ok(err.includes(said), `${args.join(' ')}: ${err}`);
  }
});
