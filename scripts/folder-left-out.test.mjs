// The files of a folder that are never looked at (packages/cli/left-out.js), as their name or ending is none that is read
// there: Open folder in the playground, and import and convert of a folder, say how many there are and name the first three.
// The files that are looked at and refused are refused-files.test.mjs's. Every name and text here is made up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { run as convert } from '../packages/cli/commands/convert.js';
import { run as cli, runFolder } from '../packages/cli/commands/import.js';
import { leftOut, shortName } from '../packages/cli/left-out.js';
import { readFolder, readSaid } from './playground/folder.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-left-out-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const TIDE = '# The tide\n\nIt turns.\n';
const REFUSED = 'server {\n  listen 80;\n}\n';
const texts = (names) => Object.fromEntries(names.map((name) => [name, 'tide']));
function folderOf(files) {
  const dir = path.join(fs.mkdtempSync(path.join(tmp, 'f-')), 'notes');
  for (const [name, text] of Object.entries({ ...files })) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}
const inside = (dir) => (fs.existsSync(dir) ? Object.fromEntries(fs.readdirSync(dir, { recursive: true }).sort().filter((name) => fs.statSync(path.join(dir, name)).isFile()).map((name) => [name, fs.readFileSync(path.join(dir, name), 'utf8')])) : null);
/** One command on the folder `dir` and a new folder: { code, out, err, wrote }, the two folders said as notes and out. */
async function ran(command, dir, args = [], outDir = path.join(path.dirname(dir), 'out')) {
  const said = { out: '', err: '' };
  const plain = (text) => text.replaceAll(dir, 'notes').replaceAll(outDir, 'out');
  const code = await command([dir, ...(command === cli ? ['-o', outDir] : [outDir]), ...args], { stdout: (t) => (said.out += t), stderr: (t) => (said.err += t) }).catch((error) => ((said.err += `${error.message}\n`), 2));
  return { code, out: plain(said.out), err: plain(said.err), wrote: inside(outDir) };
}
const page = (files) => readFolder(Object.entries(files).map(([name, text]) => ({ name: path.basename(name), size: text.length, webkitRelativePath: `notes/${name}`, text: async () => text })));

const SETTINGS = ['Dockerfile', 'compose.yml', 'server.key'];
const PAGE = 'a name or an ending that is not read from a folder';
const IMPORT = 'a name or an ending that import does not read from a folder';
const ALONE = '; import one alone to read it, or to see why it is not read\n';

test('1. files that are read, refused and left out are told apart, each once', async () => {
  const files = { 'a.md': TIDE, 'example.org': REFUSED, ...texts(SETTINGS) };
  const read = await page(files);
  assert.deepEqual(read.docs.map((doc) => doc.path), ['a.md']);
  assert.equal(readSaid(read), `Opened 1 doc from the folder. Left out 1 file that is not read here, such as settings, keys or data (example.org); 3 files with ${PAGE} (Dockerfile, compose.yml, server.key). Open one alone to read it, or to see why it is not read.`);
  const got = await ran(cli, folderOf(files));
  assert.deepEqual([got.code, got.out, Object.keys(got.wrote)], [2, 'notes/a.md -> out/a.json\n', ['a.json']]);
  const [refused, left, end] = got.err.split('\n');
  assert.match(refused, /^notes\/example\.org: not read: it is a settings file/);
  assert.equal(`${left}\n`, `notes: not read: 3 files with ${IMPORT} (Dockerfile, compose.yml, server.key)${ALONE}`);
  assert.equal(end, '');
  for (const name of Object.keys(files)) assert.equal(`${got.out}${got.err}`.split(name).length, 2, name);
});

test('2. when every file is left out, it says that nothing was read, and why', async () => {
  const read = await page(texts(SETTINGS));
  assert.equal(readSaid(read), `No file in the folder was opened. Left out 3 files with ${PAGE} (Dockerfile, compose.yml, server.key). Open one alone to read it, or to see why it is not read.`);
  const got = await ran(cli, folderOf(texts(SETTINGS)));
  assert.deepEqual(got, { code: 2, out: '', err: `notes: not read: 3 files with ${IMPORT} (Dockerfile, compose.yml, server.key)${ALONE}no Markdown (.md or .markdown) file in notes\n`, wrote: null });
  for (const args of [[], ['--dry-run']]) {
    const converted = await ran(convert, folderOf(texts(['compose.yml', 'server.key'])), ['--to', 'html', ...args]);
    assert.deepEqual([converted.code, converted.out, converted.wrote], [2, '', null]);
    assert.match(converted.err, /^notes: not read: 2 files with a name or an ending that convert does not read from a folder \(compose\.yml, server\.key\); convert one alone to read it, or to see why it is not read\nno markdown, .+ file in notes\n$/);
  }
});

test('3. pictures and the like are one number, and what nobody put there to be read is not told', async () => {
  const many = texts(Array.from({ length: 1200 }, (_, i) => `img/${i}.${['png', 'JPG', 'woff2', 'mp4'][i % 4]}`));
  const read = await page({ 'a.md': TIDE, ...many });
  assert.equal(read.message, 'Left out 1200 pictures or other media files.');
  assert.equal((await ran(cli, folderOf({ 'a.md': TIDE, ...many }))).err, 'notes: not read: 1200 pictures or other media files\n');
  // A settings file among them is named all the same.
  assert.equal((await page({ 'a.md': TIDE, 'z.yml': '', ...many })).message, `Left out 1 file with ${PAGE} (z.yml), and 1200 pictures or other media files. Open one alone to read it, or to see why it is not read.`);
  // Nor is a long list of anything else.
  assert.match((await page({ 'a.md': TIDE, ...texts(Array.from({ length: 700 }, (_, i) => `src/${1000 + i}.xyz`)) })).message, /^Left out 700 files with .+ \(src\/1000\.xyz, src\/1001\.xyz, src\/1002\.xyz and 697 more\)\./);
  const noise = texts(['.DS_Store', 'sub/.DS_Store', 'Thumbs.db', 'desktop.ini', '._a.md.x', '.gitignore', '.gitattributes', 'sub/.gitkeep', '.git/HEAD', '.git/objects/ab/cdef', '.cache/tide.bin', 'node_modules/tide/LICENSE', '~$plan.docx', 'a.md~', '.a.md.swp', '#a.md#']);
  assert.deepEqual(leftOut(Object.keys(noise)), { said: '', named: false });
  assert.equal((await ran(cli, folderOf({ 'a.md': TIDE, ...noise }))).err, '');
});

test('4. one, two, three and four files: the words are right in number', async () => {
  const names = ['a.yml', 'b.yml', 'c.yml', 'd.yml'];
  const want = ['1 file with W (a.yml)', '2 files with W (a.yml, b.yml)', '3 files with W (a.yml, b.yml, c.yml)', '4 files with W (a.yml, b.yml, c.yml and 1 more)'];
  for (const [i, said] of want.entries()) {
    const files = { 'x.md': TIDE, ...texts(names.slice(0, i + 1)) };
    assert.equal((await page(files)).message, `Left out ${said.replace('W', PAGE)}. Open one alone to read it, or to see why it is not read.`);
    assert.equal((await ran(cli, folderOf(files))).err, `notes: not read: ${said.replace('W', IMPORT)}${ALONE}`);
  }
  assert.equal(leftOut(['a.png']).said, '1 picture or other media file');
  assert.equal(leftOut(['a.png', 'b.png']).said, '2 pictures or other media files');
});

test('5. a long or an odd name stays short, on one line, and is only text', async () => {
  const long = `${'deep/'.repeat(300)}${'x'.repeat(200)}-tides.yml`;
  assert.match(shortName(long), /^deep\/.+….+-tides\.yml$/);
  for (const name of [long, '👩‍👩‍👧'.repeat(5000), `${'e\u0301'.repeat(300)}.yml`, '\u202e'.repeat(400)]) {
    const short = shortName(name);
    assert.ok(short.length <= 61 && short.isWellFormed(), short);
  }
  assert.equal(shortName('a/plain name.yml'), 'a/plain name.yml');
  const odd = ['<img src=x onerror=alert(1)>.yml', 'a\nb.yml', '\u001b[31mred.yml', 'gpj.\u202eyml'];
  const { said } = leftOut(odd);
  assert.ok(said.includes('<img src=x onerror=alert(1)>.yml, a\\u000ab.yml, \\u001b[31mred.yml and 1 more'), said);
  const got = await ran(cli, folderOf({ 'a.md': TIDE, 'b\nc.yml': '', '\u001b[31mred.yml': '' }));
  assert.equal(got.err.split('\n').length, 2);
  assert.ok(!got.err.includes('\u001b'), got.err);
  // React writes the words as text; only the page's own style can keep a long one inside it.
  const main = fs.readFileSync(new URL('./playground/main.jsx', import.meta.url), 'utf8');
  assert.ok(main.includes('data-state="folder-left-out">{folder.message}</p>'));
  assert.match(fs.readFileSync(new URL('./playground/page.mjs', import.meta.url), 'utf8'), /\.pg-hint\[data-state="folder-left-out"\] \{ overflow-wrap: anywhere; \}/);
});

test('6. when nothing is left out, not a word is said of it', async () => {
  const read = await page({ 'a.md': TIDE, 'b.md': TIDE });
  assert.deepEqual([read.message, readSaid(read)], ['', 'Opened 2 docs from the folder.']);
  assert.equal(readSaid(await page({ '.DS_Store': '' })), 'The folder holds no doc the playground opens.');
  assert.equal((await ran(cli, folderOf({ 'a.md': TIDE }))).err, '');
  assert.equal((await ran(convert, folderOf({ 'a.md': TIDE }), ['--to', 'html'])).err, '');
  assert.equal((await ran(cli, folderOf({ '.DS_Store': '' }))).err, 'no Markdown (.md or .markdown) file in notes\n');
});

test('7. the exit code, stdout and what is written are as without the files; only stderr says more', async () => {
  const others = { ...texts(SETTINGS), 'sub/tide.png': '', 'level.txt': 'The tide.' };
  const LEFT = `notes: not read: 4 files with ${IMPORT} (Dockerfile, compose.yml, level.txt and 1 more), and 1 picture or other media file${ALONE}`;
  const each = [[cli, []], [cli, ['--json']], [cli, ['--dry-run']], [cli, ['--dry-run', '--json']], [cli, ['--check']], [cli, ['--check', '--json']], [cli, ['--report']], [cli, ['--report', '--json']]];
  for (const files of [{ 'a.md': TIDE, 'sub/b.md': '[a](../a.md)\n' }, { 'a.md': TIDE, 'example.org': REFUSED }]) {
    for (const [command, args] of each) {
      const [without, all] = [await ran(command, folderOf(files), args), await ran(command, folderOf({ ...files, ...others }), args)];
      // --dry-run says its refusals with its rows, so after the line; else the line is the last.
      assert.deepEqual(all, { ...without, err: args[0] === '--dry-run' && !args[1] ? LEFT + without.err : without.err + LEFT }, args.join(' '));
    }
  }
  // convert reads .txt too, and --from names the format: then the author has chosen, and is told no other way.
  const files = { 'a.md': TIDE, 'sub/b.md': TIDE };
  for (const [args, said] of [
    [['--to', 'html'], '2 files with a name or an ending that convert does not read from a folder (compose.yml, server.key), and 1 picture or other media file; convert one alone to read it, or to see why it is not read\n'],
    [['--to', 'html', '--report', '--json'], '2 files with a name or an ending that convert does not read from a folder (compose.yml, server.key), and 1 picture or other media file; convert one alone to read it, or to see why it is not read\n'],
    [['--to', 'html', '--dry-run'], '2 files with a name or an ending that convert does not read from a folder (compose.yml, server.key), and 1 picture or other media file; convert one alone to read it, or to see why it is not read\n'],
    [['--to', 'html', '--from', 'markdown'], '2 files with a name or an ending that --from markdown does not read (compose.yml, server.key), and 1 picture or other media file\n'],
  ]) {
    const [without, all] = [await ran(convert, folderOf(files), args), await ran(convert, folderOf({ ...files, ...texts(['compose.yml', 'server.key', 'sub/tide.png']) }), args)];
    assert.deepEqual(all, { ...without, err: `${without.err}notes: not read: ${said}` }, args.join(' '));
  }
});

test('--watch says it once, before it begins to watch', async () => {
  const watch = (_, options, fn) => ({ close() {}, on() {} });
  const dir = folderOf({ 'a.md': TIDE, ...texts(SETTINGS) });
  let err = '';
  const io = { stdout() {}, stderr: (t) => (err += t) };
  assert.equal(await runFolder(dir, path.join(path.dirname(dir), 'out'), { watch: true }, io, { watch, stopped: Promise.resolve() }), 0);
  assert.match(err, /^[^\n]+notes: not read: 3 files with [^\n]+\nWatching [^\n]+\n$/);
  err = '';
  assert.equal(await convert([dir, path.join(path.dirname(dir), 'html'), '--to', 'html', '--watch'], io, { watch, stopped: Promise.resolve() }), 0);
  assert.match(err, /^[^\n]+notes: not read: \d files? with [^\n]+\nWatching [^\n]+\n$/);
});
