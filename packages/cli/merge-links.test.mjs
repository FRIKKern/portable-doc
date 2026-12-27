// merge points links between its inputs inside the merged doc: b.json#setup becomes #setup,
// and a relative image or file link still names the file it named when the merged doc is in another folder.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from './index.js';

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

async function inTmp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-links-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const heading = (value, id) => ({ type: 'heading', level: 2, ...(id ? { id } : {}), content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const hrefs = (doc) => doc.blocks.filter((b) => b.type === 'paragraph').map((b) => b.content[0].marks[0].href);

test('split into two parts that link each other, merged back elsewhere: links --check finds nothing missing', () =>
  inTmp(async (dir) => {
    const guide = path.join(dir, 'guide.json');
    const parts = path.join(dir, 'parts');
    const out = path.join(dir, 'out', 'guide.json');
    const blocks = [heading('Intro'), linked('./02-setup.json#setup'), linked('./02-setup.json'), heading('Setup', 'setup'), linked('./01-intro.json'), linked('https://example.com/a')];
    fs.writeFileSync(guide, JSON.stringify({ title: 'Guide', blocks }));
    const s = await call(['split', guide, '-o', parts]);
    assert.equal(s.status, 0, s.stderr);
    assert.deepEqual(fs.readdirSync(parts).sort(), ['01-intro.json', '02-setup.json']);
    fs.mkdirSync(path.dirname(out));
    const r = await call(['merge', parts, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    const merged = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.deepEqual(hrefs(merged), ['#setup', '#setup', '#intro', 'https://example.com/a']);
    assert.equal(r.stderr.split('\n').filter((l) => l.includes(': link ')).length, 3, r.stderr);
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
    assert.match(c.stdout, / 0 missing;/);
  }));

test('a link to b.json#intro where merge renamed intro to intro-2 becomes #intro-2, and b\'s own #intro too', () =>
  inTmp(async (dir) => {
    const [fa, fb] = ['a.json', 'b.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify({ blocks: [heading('Start', 'intro'), linked('./b.json#intro'), linked('#intro')] }));
    fs.writeFileSync(fb, JSON.stringify({ blocks: [heading('Use it', 'intro'), linked('#intro')] }));
    const r = await call(['merge', fa, fb]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(hrefs(JSON.parse(r.stdout)), ['#intro-2', '#intro', '#intro-2']);
    assert.equal(r.stderr, `${fb}: /blocks/0: id intro -> intro-2\n${fa}: /blocks/1: link ./b.json#intro -> #intro-2\n${fb}: /blocks/1: link #intro -> #intro-2\n`);
  }));

test('--keep-links leaves b.json#setup as it was, with no link line', () =>
  inTmp(async (dir) => {
    const [fa, fb] = ['a.json', 'b.json'].map((n) => path.join(dir, n));
    fs.writeFileSync(fa, JSON.stringify({ blocks: [linked('./b.json#setup')] }));
    fs.writeFileSync(fb, JSON.stringify({ blocks: [heading('Setup', 'setup')] }));
    const kept = await call(['merge', fa, fb, '--keep-links']);
    assert.equal(kept.status, 0, kept.stderr);
    assert.deepEqual(hrefs(JSON.parse(kept.stdout)), ['./b.json#setup']);
    assert.equal(kept.stderr, '');
    const moved = await call(['merge', fa, fb]);
    assert.deepEqual(hrefs(JSON.parse(moved.stdout)), ['#setup']);
  }));

const image = (src) => ({ type: 'image', src, alt: 'Harbour map' });
const addressesOf = (doc) => doc.blocks.flatMap((b) => (b.type === 'image' ? [b.src] : b.type === 'paragraph' ? [b.content[0].marks[0].href] : []));
// Addresses that name no file beside the doc, so no folder change touches them.
const FIXED = ['https://example.com/a?b=1#c', 'mailto:harbour@example.com', '/srv/map.png', '?page=2', ' https://example.com/spaced'];

/** a/x.json and b/y.json, each with its own img/kart.png: { files, written, before }, written the addresses as they are, before each file's bytes. */
function twoFolders(dir) {
  const docs = {
    a: ['x.json', [image('./img/kart.png'), linked('./extra.json#tides'), ...FIXED.map(linked)]],
    b: ['y.json', [heading('Use it', 'use'), image('./img/kart.png'), linked('img/kart.png?v=2#north'), linked('../a/x.json#nowhere'), linked('#use')]],
  };
  const files = Object.entries(docs).map(([name, [file, blocks]]) => {
    fs.mkdirSync(path.join(dir, name, 'img'), { recursive: true });
    fs.writeFileSync(path.join(dir, name, 'img', 'kart.png'), `the map of ${name}`);
    const full = path.join(dir, name, file);
    fs.writeFileSync(full, JSON.stringify({ title: 'Harbour', blocks }));
    return full;
  });
  fs.writeFileSync(path.join(dir, 'a', 'extra.json'), JSON.stringify({ blocks: [heading('Tides', 'tides')] }));
  const written = Object.values(docs).flatMap(([, blocks]) => addressesOf({ blocks }));
  return { files, written, before: files.map((f) => fs.readFileSync(f, 'utf8')) };
}

test('merge of two docs from two folders into a third: each image of the same name stays its own, and file links keep their files', () =>
  inTmp(async (dir) => {
    const { files, before } = twoFolders(dir);
    const out = path.join(dir, 'out', 'guide.json');
    fs.mkdirSync(path.dirname(out));
    const r = await call(['merge', ...files, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    const merged = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.deepEqual(addressesOf(merged), ['../a/img/kart.png', '../a/extra.json#tides', ...FIXED, '../b/img/kart.png', '../b/img/kart.png?v=2#north', '../a/x.json#nowhere', '#use']);
    const maps = merged.blocks.filter((b) => b.type === 'image').map((b) => fs.readFileSync(path.resolve(path.dirname(out), b.src), 'utf8'));
    assert.deepEqual(maps, ['the map of a', 'the map of b']);
    assert.ok(r.stderr.includes(`${files[1]}: /blocks/1: link ./img/kart.png -> ../b/img/kart.png\n`), r.stderr);
    assert.deepEqual(files.map((f) => fs.readFileSync(f, 'utf8')), before);
  }));

test('merge into another folder, then links --check on it: 0 missing', () =>
  inTmp(async (dir) => {
    for (const name of ['a', 'b']) {
      fs.mkdirSync(path.join(dir, name, 'img'), { recursive: true });
      fs.writeFileSync(path.join(dir, name, 'img', 'kart.png'), name);
      fs.writeFileSync(path.join(dir, name, `${name}.json`), JSON.stringify({ blocks: [heading(name, name), image('./img/kart.png'), linked('img/kart.png')] }));
    }
    const out = path.join(dir, 'guide.json');
    const r = await call(['merge', path.join(dir, 'a', 'a.json'), path.join(dir, 'b', 'b.json'), '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(addressesOf(JSON.parse(fs.readFileSync(out, 'utf8'))), ['./a/img/kart.png', 'a/img/kart.png', './b/img/kart.png', 'b/img/kart.png']);
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
    assert.match(c.stdout, / 0 missing;/);
  }));

test('merge leaves relative addresses as written with --keep-links and on stdout, and those of an input already in the -o folder', () =>
  inTmp(async (dir) => {
    const { files, written } = twoFolders(dir);
    const out = path.join(dir, 'a', 'guide.json');
    const kept = await call(['merge', ...files, '-o', out, '--keep-links']);
    assert.equal(kept.status, 0, kept.stderr);
    assert.deepEqual(addressesOf(JSON.parse(fs.readFileSync(out, 'utf8'))), written);
    for (const args of [[], ['-o', '-']]) {
      const r = await call(['merge', ...files, ...args]);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(addressesOf(JSON.parse(r.stdout)), written);
      assert.equal(r.stderr, '');
    }
    const beside = await call(['merge', ...files, '-o', out]);
    assert.equal(beside.status, 0, beside.stderr);
    assert.deepEqual(addressesOf(JSON.parse(fs.readFileSync(out, 'utf8'))), ['./img/kart.png', './extra.json#tides', ...FIXED, '../b/img/kart.png', '../b/img/kart.png?v=2#north', './x.json#nowhere', '#use']);
  }));

/** chapters/01.json holding `blocks` and chapters/02.json, with one image beside them and one in the folder above: the two files. */
function chapters(dir, blocks) {
  const folder = path.join(dir, 'chapters');
  for (const [at, name] of [[folder, 'near.png'], [dir, 'far.png'], [folder, 'both.png'], [dir, 'both.png']]) {
    fs.mkdirSync(path.join(at, 'img'), { recursive: true });
    fs.writeFileSync(path.join(at, 'img', name), name);
  }
  fs.writeFileSync(path.join(folder, '01.json'), JSON.stringify({ blocks }));
  fs.writeFileSync(path.join(folder, '02.json'), JSON.stringify({ blocks: [heading('Two', 'two')] }));
  return ['01.json', '02.json'].map((name) => path.join(folder, name));
}

test('merge leaves an address holding a {{name}} from vars as written', () =>
  inTmp(async (dir) => {
    const vars = ['{{download}}', '{{site}}/start', './{{folder}}/a.png', 'img/{{name-2}}.png'];
    const files = chapters(dir, [...vars.map(linked), image('./{{folder}}/kart.png'), image('./img/near.png')]);
    const out = path.join(dir, 'guide.json');
    const r = await call(['merge', ...files, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(addressesOf(JSON.parse(fs.readFileSync(out, 'utf8'))), [...vars, './{{folder}}/kart.png', './chapters/img/near.png']);
  }));

test('merge leaves an address written ahead for the -o folder, when no such file is beside the input', () =>
  inTmp(async (dir) => {
    const files = chapters(dir, [image('img/far.png'), image('img/near.png'), image('img/both.png'), image('img/none.png'), linked('./guide.json')]);
    const out = path.join(dir, 'guide.json');
    // Twice: the doc the first run wrote changes nothing for the second.
    for (const run of [1, 2]) {
      const r = await call(['merge', ...files, '-o', out]);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(addressesOf(JSON.parse(fs.readFileSync(out, 'utf8'))), ['img/far.png', 'chapters/img/near.png', 'chapters/img/both.png', 'chapters/img/none.png', './guide.json'], `run ${run}`);
    }
  }));

test('merge into an input\'s own folder by the name of a linked folder leaves its addresses as written', () =>
  inTmp(async (dir) => {
    const files = chapters(dir, [image('./img/near.png'), linked('../img/far.png')]);
    const way = path.join(dir, 'way');
    fs.symlinkSync(path.join(dir, 'chapters'), way, 'junction');
    const r = await call(['merge', ...files, '-o', path.join(way, 'guide.json')]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(addressesOf(JSON.parse(fs.readFileSync(path.join(way, 'guide.json'), 'utf8'))), ['./img/near.png', '../img/far.png']);
  }));

test('merge -o /dev/stdout is the screen, not a folder: addresses stay as written', { skip: process.platform === 'win32' }, () =>
  inTmp(async (dir) => {
    const files = chapters(dir, [image('./img/near.png')]);
    const bin = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
    // stdout is a file here, so the device leads to a plain file and only its name tells it is the screen.
    for (const name of ['/dev/stdout', '/dev/fd/1']) {
      const to = path.join(dir, 'printed.json');
      const fd = fs.openSync(to, 'w');
      const r = spawnSync(process.execPath, [bin, 'merge', ...files, '-o', name], { stdio: ['ignore', fd, 'pipe'], encoding: 'utf8' });
      fs.closeSync(fd);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(addressesOf(JSON.parse(fs.readFileSync(to, 'utf8'))), ['./img/near.png']);
    }
  }));

test('merge of /dev/stdin or /dev/fd/N and a plain file: the stream has no folder, so its addresses stay as written, and the file\'s are rewritten', { skip: process.platform === 'win32' }, () =>
  inTmp(async (dir) => {
    const [first, second] = chapters(dir, [image('./img/near.png'), linked('./about.json'), linked('../far.txt')]);
    fs.writeFileSync(second, JSON.stringify({ blocks: [heading('Two', 'two'), image('./img/near.png')] }));
    const bin = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
    const out = path.join(dir, 'guide.json');
    const written = ['./img/near.png', './about.json', '../far.txt'];
    const names = ['/dev/stdin', '/dev/fd/0', '/dev/fd/3', ...(process.platform === 'linux' ? ['/proc/self/fd/3'] : [])];
    const runs = names.map((name) => [name, () => {
      // A plain file on 0 and 3, so only the name tells it is a stream.
      const fd = fs.openSync(first, 'r');
      const other = fs.openSync(first, 'r');
      try {
        return spawnSync(process.execPath, [bin, 'merge', name, second, '-o', out], { stdio: [fd, 'pipe', 'pipe', other], encoding: 'utf8' });
      } finally {
        for (const f of [fd, other]) fs.closeSync(f);
      }
    }]);
    const shell = (script) => () => spawnSync('bash', ['-c', script, 'bash', process.execPath, bin, first, second, out], { encoding: 'utf8' });
    runs.push(['a pipe on /dev/stdin', shell('cat "$3" | "$1" "$2" merge /dev/stdin "$4" -o "$5"')]);
    runs.push(['<(...)', shell('"$1" "$2" merge <(cat "$3") "$4" -o "$5"')]);
    for (const [name, go] of runs) {
      const r = go();
      assert.equal(r.status, 0, `${name}: ${r.stderr}`);
      assert.deepEqual(addressesOf(JSON.parse(fs.readFileSync(out, 'utf8'))), [...written, './chapters/img/near.png'], name);
      assert.equal(r.stderr, `${second}: /blocks/1: link ./img/near.png -> ./chapters/img/near.png\n`, name);
    }
  }));

test('merge of a named pipe reads its addresses from the folder the pipe is in', { skip: process.platform === 'win32' }, () =>
  inTmp(async (dir) => {
    const [first, second] = chapters(dir, [image('./img/near.png')]);
    const pipe = path.join(path.dirname(first), 'pipe.json');
    assert.equal(spawnSync('mkfifo', [pipe]).status, 0);
    const writer = spawn('sh', ['-c', 'exec cat "$1" > "$2"', 'sh', first, pipe], { stdio: 'ignore' });
    try {
      const out = path.join(dir, 'guide.json');
      const r = await call(['merge', pipe, second, '-o', out]);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(addressesOf(JSON.parse(fs.readFileSync(out, 'utf8'))), ['./chapters/img/near.png']);
    } finally {
      writer.kill();
    }
  }));

test('merge leaves an address with half a character, which no URL can hold, as written', () =>
  inTmp(async (dir) => {
    const files = chapters(dir, [image('./img/\ud83d.png'), image('./img/near.png')]);
    const out = path.join(dir, 'guide.json');
    const r = await call(['merge', ...files, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(addressesOf(JSON.parse(fs.readFileSync(out, 'utf8'))), ['./img/\ud83d.png', './chapters/img/near.png']);
  }));
