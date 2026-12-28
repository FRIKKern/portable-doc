// split points a #link at the part that now holds its heading: #configure becomes ./02-configure.json#configure,
// and a relative image or file link still names the file it named before the parts went to another folder.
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'split-links-'));
  try {
    await fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const heading = (value, level = 2) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const hrefs = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).blocks.filter((b) => b.type === 'paragraph').map((b) => b.content[0].marks[0].href);
const guide = { title: 'Guide', blocks: [linked('#configure'), heading('Install'), linked('#install'), linked('#configure'), heading('Configure'), linked('https://example.com/a')] };

test('split points #configure at ./02-configure.json#configure, leaves #install, names two moves, and links --check passes', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    const out = path.join(dir, 'parts');
    fs.writeFileSync(file, JSON.stringify(guide));
    const r = await call(['split', file, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(fs.readdirSync(out).sort(), ['00-intro.json', '01-install.json', '02-configure.json']);
    assert.deepEqual(hrefs(path.join(out, '00-intro.json')), ['./02-configure.json#configure']);
    assert.deepEqual(hrefs(path.join(out, '01-install.json')), ['#install', './02-configure.json#configure']);
    assert.deepEqual(hrefs(path.join(out, '02-configure.json')), ['https://example.com/a']);
    assert.equal(
      r.stderr,
      `${path.join(out, '00-intro.json')}: /blocks/0: link #configure -> ./02-configure.json#configure\n` +
        `${path.join(out, '01-install.json')}: /blocks/2: link #configure -> ./02-configure.json#configure\n`,
    );
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
  }));

test('--keep-links leaves both #configure links as they were, with no link line', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    const out = path.join(dir, 'parts');
    fs.writeFileSync(file, JSON.stringify(guide));
    const r = await call(['split', file, '-o', out, '--keep-links']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '');
    assert.deepEqual(hrefs(path.join(out, '00-intro.json')), ['#configure']);
    assert.deepEqual(hrefs(path.join(out, '01-install.json')), ['#install', '#configure']);
  }));

test('a heading that was #setup-2 in the whole doc is linked by #setup, its anchor in its part', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    const out = path.join(dir, 'parts');
    const blocks = [heading('Install'), heading('Setup', 3), linked('#setup-2'), heading('Configure'), heading('Setup', 3), linked('#setup-2')];
    fs.writeFileSync(file, JSON.stringify({ blocks }));
    const r = await call(['split', file, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(hrefs(path.join(out, '01-install.json')), ['./02-configure.json#setup']);
    assert.deepEqual(hrefs(path.join(out, '02-configure.json')), ['#setup']);
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
  }));

test('split --dry-run counts the links it would move and writes nothing', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    const out = path.join(dir, 'parts');
    fs.writeFileSync(file, JSON.stringify(guide));
    const r = await call(['split', file, '-o', out, '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '2 links would move\n');
    assert.equal(fs.existsSync(out), false);
  }));

const image = (src) => ({ type: 'image', src, alt: 'Harbour map' });
const addressesOf = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).blocks.flatMap((b) => (b.type === 'image' ? [b.src] : b.type === 'paragraph' ? [b.content[0].marks[0].href] : []));
// Addresses that name no file beside the doc, so no folder change touches them.
const FIXED = ['https://example.com/a?b=1#c', 'mailto:harbour@example.com', '/srv/map.png', '#', '?page=2'];

/** docs/guide.json with images and file links beside and above it: { file, before }, before its bytes. */
function harbour(dir) {
  const docs = path.join(dir, 'docs');
  fs.mkdirSync(path.join(docs, 'img'), { recursive: true });
  for (const name of ['kart.png', 'old map.png']) fs.writeFileSync(path.join(docs, 'img', name), name);
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'notes');
  fs.writeFileSync(path.join(docs, 'more.json'), JSON.stringify({ blocks: [heading('Tides')] }));
  const file = path.join(docs, 'guide.json');
  const blocks = [
    image('./img/kart.png'),
    heading('Install'),
    image('img/old%20map.png'),
    linked('./img/kart.png?v=2#north'),
    linked('../notes.txt'),
    linked('#configure'),
    heading('Configure'),
    linked('./more.json#tides'),
    linked('./guide.json#install'),
    linked('..'),
    ...FIXED.map(linked),
  ];
  fs.writeFileSync(file, JSON.stringify({ title: 'Guide', blocks }));
  return { file, before: fs.readFileSync(file, 'utf8') };
}

test('split into another folder keeps each relative image and file link on its file, and links --check finds 0 missing', () =>
  inTmp(async (dir) => {
    const { file, before } = harbour(dir);
    const out = path.join(dir, 'parts');
    const r = await call(['split', file, '-o', out, '--index']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(addressesOf(path.join(out, '00-intro.json')), ['../docs/img/kart.png']);
    assert.deepEqual(addressesOf(path.join(out, '01-install.json')), ['../docs/img/old%20map.png', '../docs/img/kart.png?v=2#north', '../notes.txt', './02-configure.json#configure']);
    assert.deepEqual(addressesOf(path.join(out, '02-configure.json')), ['../docs/more.json#tides', '../docs/guide.json#install', '..', ...FIXED]);
    assert.ok(r.stderr.includes(`${path.join(out, '00-intro.json')}: /blocks/0: link ./img/kart.png -> ../docs/img/kart.png\n`), r.stderr);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
    assert.match(c.stdout, / 0 missing;/);
  }));

test('split into a folder under the doc\'s own: .. and ../ name the folders they named, and a file in the new folder is ./ away', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    const out = path.join(dir, 'parts');
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, 'kart.png'), 'kart');
    fs.writeFileSync(file, JSON.stringify({ blocks: [heading('Install'), image('./parts/kart.png'), linked('.'), linked('parts'), linked('./parts/')] }));
    const r = await call(['split', file, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(addressesOf(path.join(out, '01-install.json')), ['./kart.png', '..', '.', './']);
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
  }));

test('a link that names a part of the split: the file beside the doc wins when there is one, else it stays on the part', () =>
  inTmp(async (dir) => {
    const file = path.join(dir, 'guide.json');
    const out = path.join(dir, 'parts');
    fs.writeFileSync(path.join(dir, '01-install.json'), JSON.stringify({ blocks: [heading('An older page')] }));
    fs.writeFileSync(file, JSON.stringify({ blocks: [heading('Install'), linked('./01-install.json'), linked('./02-configure.json#configure'), heading('Configure')] }));
    const r = await call(['split', file, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(addressesOf(path.join(out, '01-install.json')), ['../01-install.json', './02-configure.json#configure']);
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
  }));

test('split leaves relative addresses as written with --keep-links, into the doc\'s own folder, and from stdin', () =>
  inTmp(async (dir) => {
    const { file, before } = harbour(dir);
    const written = ['img/old%20map.png', './img/kart.png?v=2#north', '../notes.txt'];
    const kept = await call(['split', file, '-o', path.join(dir, 'kept'), '--keep-links']);
    assert.equal(kept.status, 0, kept.stderr);
    assert.equal(kept.stderr, '');
    assert.deepEqual(addressesOf(path.join(dir, 'kept', '01-install.json')), [...written, '#configure']);
    assert.deepEqual(addressesOf(path.join(dir, 'kept', '02-configure.json')), ['./more.json#tides', './guide.json#install', '..', ...FIXED]);
    for (const [args, input, out] of [[[file], '', path.dirname(file)], [[], before, path.join(dir, 'piped')]]) {
      const r = await call(['split', ...args, '-o', out], input);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(addressesOf(path.join(out, '01-install.json')), [...written, './02-configure.json#configure']);
    }
  }));

test('split of /dev/stdin and /dev/fd/N leaves relative addresses as written, as from stdin: a stream has no folder', { skip: process.platform === 'win32' }, () =>
  inTmp(async (dir) => {
    const { file } = harbour(dir);
    const bin = fileURLToPath(new URL('bin/portable-doc.mjs', import.meta.url));
    const out = path.join(dir, 'parts');
    const names = ['/dev/stdin', '/dev/fd/0', '/dev/fd/3', ...(process.platform === 'linux' ? ['/proc/self/fd/3'] : [])];
    const runs = names.map((name) => [name, () => {
      // A plain file on 0 and 3, so only the name tells it is a stream.
      const fd = fs.openSync(file, 'r');
      const other = fs.openSync(file, 'r');
      try {
        return spawnSync(process.execPath, [bin, 'split', name, '-o', out, '--force'], { stdio: [fd, 'pipe', 'pipe', other], encoding: 'utf8' });
      } finally {
        for (const f of [fd, other]) fs.closeSync(f);
      }
    }]);
    const shell = (script) => () => spawnSync('bash', ['-c', script, 'bash', process.execPath, bin, file, out], { encoding: 'utf8' });
    runs.push(['a pipe on /dev/stdin', shell('cat "$3" | "$1" "$2" split /dev/stdin -o "$4" --force')]);
    runs.push(['<(...)', shell('"$1" "$2" split <(cat "$3") -o "$4" --force')]);
    for (const [name, go] of runs) {
      const r = go();
      assert.equal(r.status, 0, `${name}: ${r.stderr}`);
      assert.deepEqual(addressesOf(path.join(out, '00-intro.json')), ['./img/kart.png'], name);
      assert.deepEqual(addressesOf(path.join(out, '01-install.json')), ['img/old%20map.png', './img/kart.png?v=2#north', '../notes.txt', './02-configure.json#configure'], name);
    }
  }));

test('split of a named pipe reads its addresses from the folder the pipe is in', { skip: process.platform === 'win32' }, () =>
  inTmp(async (dir) => {
    const { file } = harbour(dir);
    const pipe = path.join(path.dirname(file), 'pipe.json');
    assert.equal(spawnSync('mkfifo', [pipe]).status, 0);
    const writer = spawn('sh', ['-c', 'exec cat "$1" > "$2"', 'sh', file, pipe], { stdio: 'ignore' });
    try {
      const out = path.join(dir, 'parts');
      const r = await call(['split', pipe, '-o', out]);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(addressesOf(path.join(out, '00-intro.json')), ['../docs/img/kart.png']);
    } finally {
      writer.kill();
    }
  }));

test('split --dry-run counts the relative addresses it would move too', () =>
  inTmp(async (dir) => {
    const { file } = harbour(dir);
    const r = await call(['split', file, '-o', path.join(dir, 'parts'), '--dry-run']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, '6 links would move\n');
  }));

test('split leaves an address holding a {{name}} from vars as written: what it names is known only when it is filled', () =>
  inTmp(async (dir) => {
    const { file } = harbour(dir);
    const vars = ['{{download}}', '{{site}}/start', './{{folder}}/a.png', 'img/{{name-2}}.png', '\\{{site}}/b.png'];
    fs.writeFileSync(file, JSON.stringify({ blocks: [heading('Install'), ...vars.map(linked), image('./{{folder}}/kart.png'), image('./img/kart.png'), linked('./img/{kart}.png')] }));
    const out = path.join(dir, 'parts');
    const r = await call(['split', file, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(addressesOf(path.join(out, '01-install.json')), [...vars, './{{folder}}/kart.png', '../docs/img/kart.png', '../docs/img/%7Bkart%7D.png']);
  }));

test('split --index keeps a link to the ./index.json it writes, and one to an index.json beside the doc follows that file', () =>
  inTmp(async (dir) => {
    const { file } = harbour(dir);
    fs.writeFileSync(file, JSON.stringify({ title: 'Guide', blocks: [heading('Install'), linked('./index.json')] }));
    const out = path.join(path.dirname(file), 'parts');
    const first = await call(['split', file, '-o', out, '--index']);
    assert.equal(first.status, 0, first.stderr);
    assert.deepEqual(addressesOf(path.join(out, '01-install.json')), ['./index.json']);
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
    assert.match(c.stdout, / 0 missing;/);
    const plain = path.join(path.dirname(file), 'plain');
    assert.equal((await call(['split', file, '-o', plain])).status, 0);
    assert.deepEqual(addressesOf(path.join(plain, '01-install.json')), ['../index.json']);
    fs.writeFileSync(path.join(path.dirname(file), 'index.json'), JSON.stringify({ blocks: [heading('Front')] }));
    const beside = await call(['split', file, '-o', out, '--index', '--force']);
    assert.equal(beside.status, 0, beside.stderr);
    assert.deepEqual(addressesOf(path.join(out, '01-install.json')), ['../index.json']);
  }));

test('split through a linked folder: the doc\'s own folder by its other name leaves addresses as written, and a new folder there is reached from the doc', () =>
  inTmp(async (dir) => {
    const real = path.join(dir, 'real');
    const way = path.join(dir, 'way');
    fs.mkdirSync(real);
    fs.symlinkSync(real, way, 'junction');
    const { file } = harbour(real);
    const same = await call(['split', file, '-o', path.join(way, 'docs')]);
    assert.equal(same.status, 0, same.stderr);
    assert.deepEqual(addressesOf(path.join(real, 'docs', '00-intro.json')), ['./img/kart.png']);
    assert.deepEqual(addressesOf(path.join(real, 'docs', '02-configure.json')), ['./more.json#tides', './guide.json#install', '..', ...FIXED]);
    const out = path.join(way, 'new', 'parts');
    const r = await call(['split', file, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(addressesOf(path.join(out, '00-intro.json')), ['../../docs/img/kart.png']);
    assert.deepEqual(addressesOf(path.join(out, '01-install.json')), ['../../docs/img/old%20map.png', '../../docs/img/kart.png?v=2#north', '../../notes.txt', './02-configure.json#configure']);
    const c = await call(['links', '--check', out]);
    assert.equal(c.status, 0, c.stdout + c.stderr);
  }));

test('split where the images are a linked folder: the address keeps the way the doc names them, and one outside the shared folder is still found', () =>
  inTmp(async (dir) => {
    const { file } = harbour(path.join(dir, 'real'));
    const project = path.join(dir, 'project');
    fs.mkdirSync(project);
    fs.symlinkSync(path.dirname(file), path.join(project, 'docs'), 'junction');
    fs.writeFileSync(path.join(project, 'aside.txt'), 'aside');
    fs.writeFileSync(file, JSON.stringify({ blocks: [heading('Install'), image('./img/kart.png'), linked('../aside.txt')] }));
    const given = path.join(project, 'docs', 'guide.json');
    for (const [out, expected] of [
      [path.join(project, 'parts'), ['../docs/img/kart.png', '../aside.txt']],
      [path.join(dir, 'real', 'docs', 'parts'), ['../img/kart.png', '../../../project/aside.txt']],
    ]) {
      const r = await call(['split', given, '-o', out]);
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(addressesOf(path.join(out, '01-install.json')), expected);
      const c = await call(['links', '--check', out]);
      assert.equal(c.status, 0, c.stdout + c.stderr);
    }
  }));

test('split leaves an address with half a character, which no URL can hold, as written', () =>
  inTmp(async (dir) => {
    const { file } = harbour(dir);
    fs.writeFileSync(file, JSON.stringify({ blocks: [heading('Install'), image('./img/\ud83d.png'), image('./img/kart.png')] }));
    const out = path.join(dir, 'parts');
    const r = await call(['split', file, '-o', out]);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(addressesOf(path.join(out, '01-install.json')), ['./img/\ud83d.png', '../docs/img/kart.png']);
  }));
