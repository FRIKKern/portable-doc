// SPDX-License-Identifier: Apache-2.0
// import <folder> -o <folder> --watch: after the first import, each saved note is imported again to its
// doc (a byte-identical one left untouched), a renamed note moves its doc and the links to it, a deleted
// one leaves its doc orphaned or, with --prune, removes it, an added one gets the links already written to
// it; Ctrl-C exits 0.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runFolder } from './commands/import.js';
import { main } from './index.js';
import { lossyAt } from './json.js';
import { addresses } from './link-list.js';

const BIN = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
const OLD = 1_000_000; // seconds: an mtime no write of today's can have

/** A temp notes/ folder holding `files`, imported to docs/ with --watch over a fake watcher and a fake clock. */
async function harness(files, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-watch-'));
  const notes = path.join(dir, 'notes');
  const docs = path.join(dir, 'docs');
  fs.mkdirSync(notes);
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(notes, name)), { recursive: true });
    fs.writeFileSync(path.join(notes, name), text);
  };
  for (const [name, text] of Object.entries(files)) write(name, text);
  const out = [];
  const err = [];
  const timers = new Map();
  let next = 1;
  let listener;
  let watching;
  const ready = new Promise((resolve) => (watching = resolve));
  const watch = (folder, options, fn) => {
    assert.equal(folder, notes);
    assert.deepEqual(options, { recursive: true });
    listener = fn;
    watching();
    return { close() {}, on() {} };
  };
  const clock = { setTimeout: (fn) => (timers.set(next, fn), next++), clearTimeout: (id) => void timers.delete(id) };
  let stop;
  const stopped = new Promise((resolve) => (stop = resolve));
  const io = { stdout: (t) => void out.push(t), stderr: (t) => void err.push(t) };
  const done = runFolder(notes, docs, { watch: true, ...opts }, io, { watch, clock, stopped });
  await ready;
  out.length = 0;
  const doc = (name) => path.join(docs, name);
  return {
    out,
    err,
    note: (name) => path.join(notes, name),
    doc,
    read: (name) => JSON.parse(fs.readFileSync(doc(name), 'utf8')),
    /** Set a doc's mtime far back, so a later write shows. */
    age: (name) => fs.utimesSync(doc(name), OLD, OLD),
    untouched: (name) => fs.statSync(doc(name)).mtimeMs === OLD * 1000,
    event: (name, kind = 'change') => listener(kind, name),
    /** Write each note, its event with it, and let the batch run; what was printed for it. */
    async save(files) {
      out.length = 0;
      for (const [name, text] of Object.entries(files)) write(name, text), listener('rename', name);
      await this.tick();
      return [...out];
    },
    /** Let the 150 ms pass: run each waiting timer and its batch. */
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

const linkTo = (doc) => addresses(doc.blocks).map((a) => a.href).join(' ');

test('an edited note rewrites only its doc; a save with no change writes nothing; a rename moves its doc and the link to it; --prune removes a deleted one', async () => {
  const h = await harness({ 'a.md': '# A\n\nSee [b](./b.md).\n', 'b.md': '# B\n\nFirst.\n' }, { prune: true });
  assert.equal(linkTo(h.read('a.json')), './b.json');
  h.age('a.json');
  h.age('b.json');

  fs.writeFileSync(h.note('b.md'), '# B\n\nSecond.\n');
  h.event('b.md');
  h.event('b.md'); // a burst counts once
  await h.tick();
  assert.deepEqual(h.out, [`${h.note('b.md')} -> ${h.doc('b.json')}: 0 notices, written\n`]);
  assert.match(JSON.stringify(h.read('b.json')), /Second\./);
  assert.ok(h.untouched('a.json'), 'a.json was not written');

  h.out.length = 0;
  h.age('b.json');
  fs.writeFileSync(h.note('b.md'), '# B\n\nSecond.\n');
  h.event('b.md');
  await h.tick();
  assert.deepEqual(h.out, [`${h.note('b.md')} -> ${h.doc('b.json')}: 0 notices, unchanged\n`]);
  assert.ok(h.untouched('b.json'), 'an unchanged doc is not written');

  h.out.length = 0;
  fs.renameSync(h.note('b.md'), h.note('c.md'));
  h.event('b.md', 'rename');
  h.event('c.md', 'rename');
  await h.tick();
  assert.deepEqual(h.out, [`${h.note('b.md')} renamed ${h.note('c.md')}: ${h.doc('b.json')} moved to ${h.doc('c.json')}, 1 link rewritten\n`]);
  assert.equal(fs.existsSync(h.doc('b.json')), false);
  assert.match(JSON.stringify(h.read('c.json')), /Second\./);
  assert.equal(linkTo(h.read('a.json')), './c.json');

  h.out.length = 0;
  fs.rmSync(h.note('c.md'));
  h.event('c.md', 'rename');
  await h.tick();
  assert.deepEqual(h.out, [`${h.note('c.md')}: deleted, ${h.doc('c.json')} removed\n`]);
  assert.equal(fs.existsSync(h.doc('c.json')), false);
  assert.deepEqual(h.err.filter((t) => !t.startsWith('Watching ') && !t.includes('link_to_doc')), []);
  assert.equal(await h.end(), 0);
});

test('without --prune a deleted note leaves its doc, named orphaned; editor temp files and other files are left out', async () => {
  const h = await harness({ 'a.md': '# A\n' });
  fs.writeFileSync(h.note('.#a.md'), 'lock');
  h.event('.#a.md');
  h.event('notes.txt');
  await h.tick();
  assert.deepEqual(h.out, []);
  fs.rmSync(h.note('a.md'));
  h.event('a.md', 'rename');
  await h.tick();
  assert.deepEqual(h.out, [`${h.note('a.md')}: deleted; ${h.doc('a.json')} is now orphaned (--prune removes it)\n`]);
  assert.ok(fs.existsSync(h.doc('a.json')));
  assert.equal(await h.end(), 0);
});

test('a note added while watching is imported to its doc', async () => {
  const h = await harness({ 'a.md': '# A\n' });
  fs.writeFileSync(h.note('new.md'), '# New\n');
  h.event('new.md', 'rename');
  await h.tick();
  assert.deepEqual(h.out, [`${h.note('new.md')} -> ${h.doc('new.json')}: 0 notices, written\n`]);
  assert.equal(h.read('new.json').blocks[0].type, 'heading');
  assert.equal(await h.end(), 0);
});

test('a note added while watching gets the links already written to it, #anchor and ?query kept; only the docs that link to it are written', async () => {
  const h = await harness({
    'a.md': '# A\n\nSee [Plan](./plan.md), [start](./plan.md#start), [old](./plan.md?v=1#start), [other](./other.md) and [site](https://example.com/plan.md).\n',
    'b.md': '# B\n\nSee [other](./other.md).\n',
  });
  assert.equal(linkTo(h.read('a.json')), './plan.md ./plan.md#start ./plan.md?v=1#start ./other.md https://example.com/plan.md');
  h.age('b.json');
  assert.deepEqual(await h.save({ 'plan.md': '# Plan\n\n## Start\n' }), [
    `${h.note('plan.md')} -> ${h.doc('plan.json')}: 0 notices, written\n`,
    `${h.doc('a.json')}: 3 links rewritten\n`,
  ]);
  assert.equal(linkTo(h.read('a.json')), './plan.json ./plan.json#start ./plan.json?v=1#start ./other.md https://example.com/plan.md');
  assert.ok(h.untouched('b.json'), 'a doc with no link to the new note is not written');

  // The doc is now what importing its note again gives, and a later save of the new note writes no other doc.
  h.age('a.json');
  h.event('a.md');
  await h.tick();
  assert.equal(h.out.at(-1), `${h.note('a.md')} -> ${h.doc('a.json')}: 3 notices, unchanged\n`);
  assert.deepEqual(await h.save({ 'plan.md': '# Plan\n\nMore.\n' }), [`${h.note('plan.md')} -> ${h.doc('plan.json')}: 0 notices, written\n`]);
  assert.ok(h.untouched('a.json'));
  assert.equal(await h.end(), 0);
});

test('several notes added at once, in subfolders and with a space in the name, get their links in one write per doc', async () => {
  const h = await harness({ 'a.md': '# A\n\n[X](./sub/x.md) and [Y](./sub/my%20y.md).\n', 'deep/b.md': '# B\n\n[X](../sub/x.md#top).\n' });
  const said = await h.save({ 'sub/x.md': '# X\n\n[Y](./my%20y.md) and [A](../a.md).\n', 'sub/my y.md': '# Y\n\n[X](./x.md).\n' });
  assert.deepEqual(said, [
    `${h.note('sub/my y.md')} -> ${h.doc('sub/my y.json')}: 1 notice, written\n`,
    `${h.note('sub/x.md')} -> ${h.doc('sub/x.json')}: 2 notices, written\n`,
    `${h.doc('a.json')}: 2 links rewritten\n`,
    `${h.doc('deep/b.json')}: 1 link rewritten\n`,
  ]);
  assert.equal(decodeURI(linkTo(h.read('a.json'))), './sub/x.json ./sub/my y.json');
  assert.equal(linkTo(h.read('deep/b.json')), '../sub/x.json#top');
  assert.equal(decodeURI(linkTo(h.read('sub/x.json'))), './my y.json ../a.json');
  assert.equal(linkTo(h.read('sub/my y.json')), './x.json');
  h.event('a.md');
  await h.tick();
  assert.match(h.out.at(-1), /2 notices, unchanged\n$/);
  assert.equal(await h.end(), 0);
});

test('two notes that link to each other, added one after the other, end up linked both ways', async () => {
  const h = await harness({ 'a.md': '# A\n' });
  await h.save({ 'p.md': '# P\n\n[Q](./q.md).\n' });
  assert.equal(linkTo(h.read('p.json')), './q.md');
  await h.save({ 'q.md': '# Q\n\n[P](./p.md).\n' });
  assert.equal(linkTo(h.read('p.json')), './q.json');
  assert.equal(linkTo(h.read('q.json')), './p.json');
  assert.equal(await h.end(), 0);
});

test('a note deleted and put back gets the links written to it while it was gone', async () => {
  const plan = '# Plan\n';
  const h = await harness({ 'a.md': '# A\n\n[Plan](./plan.md).\n', 'plan.md': plan });
  fs.rmSync(h.note('plan.md'));
  h.event('plan.md', 'rename');
  await h.tick();
  await h.save({ 'a.md': '# A\n\nStill [Plan](./plan.md).\n' });
  assert.equal(linkTo(h.read('a.json')), './plan.md');
  // Its orphaned doc is still there, byte for byte: the links count all the same.
  assert.deepEqual(await h.save({ 'plan.md': plan }), [`${h.note('plan.md')} -> ${h.doc('plan.json')}: 0 notices, unchanged\n`, `${h.doc('a.json')}: 1 link rewritten\n`]);
  assert.equal(linkTo(h.read('a.json')), './plan.json');
  assert.equal(await h.end(), 0);
});

test('a doc edited by hand keeps the edit and only its address changes; one that is not JSON just then is left as it is', async () => {
  const h = await harness({ 'a.md': '# A\n\n[Plan](./plan.md).\n', 'b.md': '# B\n\n[Plan](./plan.md).\n' });
  const mine = h.read('a.json');
  mine.title = 'Mine';
  mine.blocks.push({ type: 'paragraph', content: 'By hand.' });
  for (const set of addresses(mine.blocks)[0].sets) set('./plan.md#mine');
  fs.writeFileSync(h.doc('a.json'), JSON.stringify(mine));
  fs.writeFileSync(h.doc('b.json'), '{ "blocks": [');
  const said = await h.save({ 'plan.md': '# Plan\n' });
  assert.equal(said.at(-1), `${h.doc('a.json')}: 1 link rewritten\n`);
  for (const set of addresses(mine.blocks)[0].sets) set('./plan.json#mine');
  assert.deepEqual(h.read('a.json'), mine);
  assert.equal(fs.readFileSync(h.doc('b.json'), 'utf8'), '{ "blocks": [');
  assert.equal(await h.end(), 0);
});

test('with --keep-links a note added while watching changes no other doc', async () => {
  const h = await harness({ 'a.md': '# A\n\n[Plan](./plan.md).\n' }, { keepLinks: true });
  h.age('a.json');
  assert.deepEqual(await h.save({ 'plan.md': '# Plan\n' }), [`${h.note('plan.md')} -> ${h.doc('plan.json')}: 0 notices, written\n`]);
  assert.ok(h.untouched('a.json'));
  assert.equal(linkTo(h.read('a.json')), './plan.md');
  assert.equal(await h.end(), 0);
});

test('the links wait for a new note whose doc cannot be written yet', async () => {
  const h = await harness({ 'a.md': '# A\n\n[Plan](./plan.md).\n' });
  fs.mkdirSync(h.doc('plan.json')); // a folder where the doc goes
  assert.deepEqual(await h.save({ 'plan.md': '# Plan\n' }), []);
  assert.equal(linkTo(h.read('a.json')), './plan.md');
  fs.rmdirSync(h.doc('plan.json'));
  await h.save({ 'plan.md': '# Plan\n' });
  assert.equal(linkTo(h.read('a.json')), './plan.json');
  assert.equal(await h.end(), 0);
});

test('a note renamed to a name other docs already link to gets those links too', async () => {
  const h = await harness({ 'a.md': '# A\n\n[B](./b.md) and [C](./c.md).\n', 'b.md': '# B\n' });
  assert.equal(linkTo(h.read('a.json')), './b.json ./c.md');
  fs.renameSync(h.note('b.md'), h.note('c.md'));
  h.event('b.md', 'rename');
  h.event('c.md', 'rename');
  await h.tick();
  assert.equal(linkTo(h.read('a.json')), './c.json ./c.json');
  assert.equal(await h.end(), 0);
});

test('in a Notion export the link names the doc the note gets there', async () => {
  const id = '0123456789abcdef0123456789abcdef';
  const h = await harness({ [`Guide ${id}/Child ${id}.md`]: '# Child\n\n[Plan](../plan.md#x).\n' }, { notion: true });
  assert.equal(linkTo(h.read('guide/child.json')), '../plan.md#x');
  await h.save({ 'plan.md': '# Plan\n' });
  assert.equal(linkTo(h.read('guide/child.json')), '../plan.json#x');
  assert.equal(await h.end(), 0);
});

/** `text`, a doc as import wrote it, with one more top field, `field` as raw JSON text. */
const withField = (text, field) => text.replace(/^\{/, `{\n  ${field},`);

// A full-width a: another file than a on every disk, though import takes the two names for one (entryWriter).
const TWIN = '\uff41';

/** a.md linking to b.md (there) and plan.md (not there), and what each of the two watch passes that rewrite a.json does. */
const LINKED = { 'a.md': '# A\n\n[B](./b.md) and [Plan](./plan.md).\n', 'b.md': '# B\n' };
const PASSES = {
  'a note added': { step: (h) => h.save({ 'plan.md': '# Plan\n' }), links: './b.json ./plan.json' },
  'a note renamed': {
    async step(h) {
      h.out.length = 0;
      fs.renameSync(h.note('b.md'), h.note('c.md'));
      h.event('b.md', 'rename');
      h.event('c.md', 'rename');
      await h.tick();
      return [...h.out];
    },
    links: './c.json ./plan.md',
  },
};

for (const [pass, { step, links }] of Object.entries(PASSES)) {
  test(`${pass}: a doc holding a value a rewrite would change keeps every byte, and one line says why its link stays`, async () => {
    for (const [field, why] of [
      ['"sak": 1234567890123456789', 'the number 1234567890123456789 cannot be kept exactly; it would become 1234567890123456800'],
      ['"sak": 0.1234567890123456789', 'the number 0.1234567890123456789 cannot be kept exactly'],
      ['"sak": 1e400', 'the number 1e400 cannot be kept exactly; it would become null'],
      ['"sak": 1e-400', 'the number 1e-400 cannot be kept exactly; it would become 0'],
      ['"sak": { "x": 1, "x": 2 }', 'the key "x" appears twice in one object, so only its last value would be kept'],
    ]) {
      const h = await harness(LINKED);
      const mine = withField(fs.readFileSync(h.doc('a.json'), 'utf8'), field);
      fs.writeFileSync(h.doc('a.json'), mine);
      h.err.length = 0;
      const said = await step(h);
      assert.equal(fs.readFileSync(h.doc('a.json'), 'utf8'), mine, field);
      assert.equal(h.err.length, 1, h.err.join(''));
      assert.ok(h.err[0].startsWith(`${h.doc('a.json')}: 1 link not rewritten: left as it is, as a rewrite would change a value at line 2, column `), h.err[0]);
      assert.ok(h.err[0].includes(why), h.err[0]);
      assert.ok(!said.some((line) => line.startsWith(h.doc('a.json'))), said.join(''));
      assert.equal(await h.end(), 0);
    }
  });

  test(`${pass}: a doc that is not UTF-8 or not JSON just then keeps every byte, and one line says so`, async () => {
    for (const [bytes, why] of [
      [(text) => Buffer.from(withField(text, '"sak": "bl\u00e5"'), 'latin1'), 'is not UTF-8 (byte 0xE5 at line 2, column 13); save it as UTF-8'],
      [(text) => Buffer.from(text.trimEnd().slice(0, -1)), 'is not valid JSON'],
    ]) {
      const h = await harness(LINKED);
      const mine = bytes(fs.readFileSync(h.doc('a.json'), 'utf8'));
      fs.writeFileSync(h.doc('a.json'), mine);
      h.err.length = 0;
      await step(h);
      assert.deepEqual(fs.readFileSync(h.doc('a.json')), mine);
      assert.deepEqual(h.err, [`${h.doc('a.json')}: its links are not rewritten: left as it is, as it ${why}\n`]);
      assert.equal(await h.end(), 0);
    }
  });

  test(`${pass}: a doc whose values all survive is rewritten, laid out as import lays it out`, async () => {
    for (const field of ['"sak": 1.0', '"sak": 1e2', '"sak": -0', '"sak": 12']) {
      const h = await harness(LINKED);
      const mine = withField(fs.readFileSync(h.doc('a.json'), 'utf8'), field);
      // A byte order mark, CRLF line ends and tabs, as an editor may leave them.
      fs.writeFileSync(h.doc('a.json'), `\uFEFF${mine.replace(/^ +/gm, '\t').replace(/\n/g, '\r\n')}`);
      h.err.length = 0;
      await step(h);
      const now = fs.readFileSync(h.doc('a.json'), 'utf8');
      assert.equal(now, `${JSON.stringify(JSON.parse(now), null, 2)}\n`);
      assert.ok(JSON.parse(now).sak === JSON.parse(mine).sak, field); // === holds 0 and -0 the same
      assert.equal(linkTo(JSON.parse(now)), links);
      assert.deepEqual(h.err, []);
      assert.equal(await h.end(), 0);
    }
  });

  test(`${pass}: a save of the doc while its links are being rewritten is kept, and gets its links too`, async (t) => {
    // The user's save lands right after the first read of the doc, then after the first two reads that start over, then after every read.
    for (const when of [(n) => n === 1, (n) => n === 1 || n === 3, () => true]) {
      const h = await harness(LINKED);
      const file = h.doc('a.json');
      const doc = h.read('a.json');
      const readFileSync = fs.readFileSync;
      let reads = 0;
      let saved;
      const mock = t.mock.method(fs, 'readFileSync', (...args) => {
        const got = readFileSync(...args);
        if (args[0] === file && when(++reads)) fs.writeFileSync(file, (saved = JSON.stringify({ ...doc, title: `Mine ${reads}` })));
        return got;
      });
      h.err.length = 0;
      await step(h);
      mock.mock.restore();
      assert.ok(saved, 'the user saved while it ran');
      const now = h.read('a.json');
      assert.equal(now.title, JSON.parse(saved).title);
      if (when(99)) {
        assert.equal(fs.readFileSync(file, 'utf8'), saved);
        assert.deepEqual(h.err, [`${file}: 1 link not rewritten: left as it is, as it keeps changing\n`]);
      } else {
        assert.equal(linkTo(now), links);
        assert.deepEqual(h.err, []);
      }
      assert.equal(await h.end(), 0);
    }
  });

  test(`${pass}: a doc removed while its links are being rewritten is not made again`, async (t) => {
    const h = await harness(LINKED);
    const file = h.doc('a.json');
    const readFileSync = fs.readFileSync;
    const mock = t.mock.method(fs, 'readFileSync', (...args) => {
      const got = readFileSync(...args);
      if (args[0] === file) fs.rmSync(file);
      return got;
    });
    await step(h);
    mock.mock.restore();
    assert.equal(fs.existsSync(file), false);
    assert.equal(await h.end(), 0);
  });

  test(`${pass}: a doc whose note has changed its ending gets its links, and no line names two files`, async () => {
    for (const apart of [false, true]) {
      const h = await harness(LINKED);
      h.err.length = 0;
      fs.renameSync(h.note('a.md'), h.note('a.markdown'));
      h.event('a.md', 'rename');
      if (apart) await h.tick(); // the old name gone in one batch, the new one there in the next
      h.event('a.markdown', 'rename');
      await h.tick();
      await step(h);
      assert.equal(linkTo(h.read('a.json')), links);
      assert.deepEqual(h.err, []);
      // Back under its first name, it is still the doc's own note.
      fs.renameSync(h.note('a.markdown'), h.note('a.md'));
      h.event('a.markdown', 'rename');
      h.event('a.md', 'rename');
      await h.tick();
      await h.save({ 'a.md': '# A\n\nBack.\n' });
      assert.match(JSON.stringify(h.read('a.json')), /Back\./);
      assert.deepEqual(h.err, []);
      assert.equal(await h.end(), 0);
    }
  });

  test(`${pass}: one note under two names, as a change of case leaves it on some disks, gets its links with no line of two files`, async () => {
    const h = await harness({ [TWIN + '.md']: LINKED['a.md'], 'b.md': LINKED['b.md'] });
    // Hard links stand in for the two names, so this runs on every disk.
    fs.linkSync(h.note(`${TWIN}.md`), h.note('a.md'));
    h.event('a.md', 'rename');
    await h.tick();
    fs.linkSync(h.doc(`${TWIN}.json`), h.doc('a.json'));
    h.err.length = 0;
    await step(h);
    assert.equal(linkTo(h.read('a.json')), links);
    assert.equal(linkTo(h.read(`${TWIN}.json`)), links);
    assert.deepEqual(h.err, []);
    assert.equal(await h.end(), 0);
  });

  test(`${pass}: two notes whose docs share a name are still kept apart, and neither writes over the other's`, async () => {
    const h = await harness({ ...LINKED, [`${TWIN}.md`]: '# Other\n\n[B](./b.md) and [Plan](./plan.md).\n' });
    assert.ok(h.err.some((line) => line.startsWith(`${h.doc(`${TWIN}.json`)}: `) && line.includes('two files in the archive share this name')), h.err.join(''));
    assert.equal(fs.existsSync(h.doc(`${TWIN}.json`)), false);
    // A doc is there all the same, put there by hand: it is not the refused note's to rewrite.
    const mine = JSON.stringify({ title: 'Mine', ...h.read('a.json') });
    fs.writeFileSync(h.doc(`${TWIN}.json`), mine);
    // A second note for a.json, the first one still there, is left out.
    const before = fs.readFileSync(h.doc('a.json'), 'utf8');
    h.err.length = 0;
    await h.save({ 'a.markdown': '# Another\n' });
    assert.deepEqual(h.err, [`${h.note('a.markdown')} and ${h.note('a.md')} would both write ${h.doc('a.json')}; left out\n`]);
    assert.equal(fs.readFileSync(h.doc('a.json'), 'utf8'), before);
    h.err.length = 0;
    await step(h);
    assert.equal(linkTo(h.read('a.json')), links);
    assert.equal(fs.readFileSync(h.doc(`${TWIN}.json`), 'utf8'), mine);
    assert.equal(h.err.length, 1, h.err.join(''));
    assert.ok(h.err[0].startsWith(`${h.doc(`${TWIN}.json`)}: `) && h.err[0].includes('two files in the archive share this name'), h.err[0]);
    assert.equal(await h.end(), 0);
  });

  test(`${pass}: a doc with a very long text gets its links, and is still left as it is when a rewrite would change a value after it`, async () => {
    // Over 20 MB each, made here: plain characters, as in a pasted image, and escapes all through.
    for (const long of ['x'.repeat(20_000_000), '\\"x'.repeat(7_000_000)]) {
      for (const [after, why] of [
        [''],
        [',\n  "nr": 1234567890123456789', 'line 3, column 9: the number 1234567890123456789 cannot be kept exactly'],
        [',\n  "nr": 1,\n  "nr": 2', 'line 4, column 3: the key "nr" appears twice in one object'],
      ]) {
        const h = await harness(LINKED);
        const file = h.doc('a.json');
        const mine = withField(fs.readFileSync(file, 'utf8'), `"sak": "${long}"${after}`);
        fs.writeFileSync(file, mine);
        h.err.length = 0;
        await step(h);
        const now = fs.readFileSync(file, 'utf8');
        // assert.ok, so a failure does not print the text.
        if (why) {
          assert.ok(now === mine, 'every byte kept');
          assert.equal(h.err.length, 1, h.err.join(''));
          assert.ok(h.err[0].startsWith(`${file}: 1 link not rewritten: left as it is, as a rewrite would change a value at ${why}`), h.err[0]);
        } else {
          assert.equal(linkTo(JSON.parse(now)), links);
          assert.ok(JSON.parse(now).sak === JSON.parse(mine).sak, 'the long text kept');
          assert.deepEqual(h.err, []);
        }
        assert.equal(await h.end(), 0);
      }
    }
  });
}

test('lossyAt reads a string to its own closing quote, whatever it holds', () => {
  for (const text of ['""', '"\\\\"', String.raw`{"a\\":1,"a\"":2}`, String.raw`{"s":"{\"x\":1,\"x\":2,\"n\":1234567890123456789}"}`, String.raw`["\\\"",{"x":1},{"x":2}]`]) assert.equal(lossyAt(text), null, text);
  for (const [text, column, what] of [
    [String.raw`{"\u0061":1,"a":2}`, 13, 'the key "a" appears twice'],
    [String.raw`{"s":"\\","n":1234567890123456789}`, 15, 'the number 1234567890123456789 cannot be kept exactly'],
    [String.raw`{"s":"\"","s":1}`, 11, 'the key "s" appears twice'],
  ]) {
    const lossy = lossyAt(text);
    assert.deepEqual([lossy?.line, lossy?.column], [1, column], text);
    assert.ok(lossy.message.startsWith(what), lossy.message);
  }
});

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('--watch with stdout, a single file, --check or --json, and --prune alone, are usage errors', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-watch-usage-'));
  const note = path.join(dir, 'a.md');
  fs.writeFileSync(note, '# A\n');
  const out = path.join(os.tmpdir(), `import-watch-usage-out-${path.basename(dir)}`);
  for (const args of [[dir, '--watch'], [dir, '-o', '-', '--watch'], [note, '-o', out, '--watch'], [dir, '-o', out, '--watch', '--check'], [dir, '-o', out, '--watch', '--json'], [dir, '-o', out, '--prune']]) {
    const r = await call(['import', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(fs.existsSync(out), false, 'nothing written');
  }
  fs.rmSync(dir, { recursive: true });
});

test('Ctrl-C (SIGINT) stops import --watch with exit 0', { timeout: 30_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-watch-sigint-'));
  fs.mkdirSync(path.join(dir, 'notes'));
  fs.writeFileSync(path.join(dir, 'notes', 'a.md'), '# A\n');
  const child = spawn(process.execPath, [BIN, 'import', 'notes', '-o', 'docs', '--watch'], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
  const exited = new Promise((resolve) => child.on('exit', (code, signal) => resolve({ code, signal })));
  let said = '';
  await new Promise((resolve, reject) => {
    child.stderr.on('data', (d) => {
      said += d;
      if (said.includes('Watching ')) resolve();
    });
    exited.then(() => reject(new Error(`exited before watching: ${said}`)));
  });
  assert.ok(fs.existsSync(path.join(dir, 'docs', 'a.json')));
  child.kill('SIGINT');
  assert.deepEqual(await exited, { code: 0, signal: null });
  fs.rmSync(dir, { recursive: true });
});
