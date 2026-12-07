import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from './index.js';
import { checkFolderPlans } from './commands/render.js';
import { UsageError } from './shared.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-render-folder-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: tmp, encoding: 'utf8' });

const doc = (title, words) => JSON.stringify({ title, blocks: [{ type: 'paragraph', content: [{ type: 'text', value: words }] }] });
const lossyDoc = (title) => JSON.stringify({ title, blocks: [{ type: 'image', src: 'https://example.com/a.png', alt: 'A', id: 'cover' }] });
const invalidDoc = (title) => JSON.stringify({ title, blocks: [{ type: 'nope' }] });

fs.mkdirSync(path.join(tmp, 'content', 'guides', 'setup'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'content', 'intro.json'), doc('Intro', 'Start here.'));
fs.writeFileSync(path.join(tmp, 'content', 'guides', 'setup', 'install.json'), doc('Install', 'Run the installer.'));
fs.writeFileSync(path.join(tmp, 'content', 'guides', 'broken.json'), invalidDoc('Broken'));

test('render of a folder writes one file per doc', () => {
  const r = run(['render', 'content', '-o', 'out', '--format', 'markdown']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(fs.readFileSync(path.join(tmp, 'out', 'intro.md'), 'utf8'), /Start here\./);
  assert.match(fs.readFileSync(path.join(tmp, 'out', 'guides', 'setup', 'install.md'), 'utf8'), /Run the installer\./);
  assert.equal(fs.existsSync(path.join(tmp, 'out', 'guides', 'broken.md')), false);
  assert.match(r.stderr, /broken\.json: not rendered, the doc is invalid/);
  assert.deepEqual(r.stdout.trim().split('\n').sort(), [`wrote ${path.join('out', 'guides', 'setup', 'install.md')}`, `wrote ${path.join('out', 'intro.md')}`]);

  const none = run(['render', 'content']);
  assert.equal(none.status, 2, none.stderr);
  assert.match(none.stderr, /needs -o naming the folder/);
  const inside = run(['render', 'content', '-o', path.join('content', 'site')]);
  assert.equal(inside.status, 2, inside.stderr);
  assert.match(inside.stderr, /outside the folder rendered/);
  assert.equal(fs.existsSync(path.join(tmp, 'content', 'site')), false);
});

test('render of a folder with --force renders an invalid doc too, as text', () => {
  const r = run(['render', 'content', '-o', 'text', '--format', 'text', '--force']);
  assert.equal(r.status, 0, r.stderr);
  for (const file of ['intro.txt', path.join('guides', 'setup', 'install.txt'), path.join('guides', 'broken.txt')]) assert.ok(fs.existsSync(path.join(tmp, 'text', file)), file);
});

test('render of a folder refuses symlink escapes out of -o (subdir and file)', () => {
  const outside = path.join(tmp, 'outside');
  fs.mkdirSync(outside, { recursive: true });
  const victim = path.join(outside, 'victim.txt');
  fs.writeFileSync(victim, 'DO NOT TOUCH\n');

  const outDir = path.join(tmp, 'sym-out');
  fs.mkdirSync(outDir, { recursive: true });
  fs.symlinkSync(outside, path.join(outDir, 'guides'), 'dir');
  fs.symlinkSync(victim, path.join(outDir, 'intro.md'));

  const r = run(['render', 'content', '-o', 'sym-out', '--format', 'markdown', '--force']);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /cannot write:/);
  assert.equal(fs.readFileSync(victim, 'utf8'), 'DO NOT TOUCH\n');
  assert.equal(fs.existsSync(path.join(outside, 'setup')), false);
  assert.equal(fs.existsSync(path.join(outside, 'broken.md')), false);
  assert.equal(r.stdout, '');
});

test('render of a folder validates options before touching -o and defers dir creation until write', () => {
  for (const format of ['nope', 'toString', 'x/../../escaped/leaf']) {
    const outName = `bad-fmt-${format.replace(/[^a-z]/gi, '_')}`;
    const r = run(['render', 'content', '-o', outName, '--format', format]);
    assert.equal(r.status, 2, `${format}: ${r.stderr}`);
    assert.match(r.stderr, /--format must be/);
    assert.equal(fs.existsSync(path.join(tmp, outName)), false, `${format} created -o`);
  }
  assert.equal(fs.existsSync(path.join(tmp, 'escaped')), false, 'path traversal created escaped/');

  // Invalid flag combination also leaves -o untouched.
  const badFlag = run(['render', 'content', '-o', 'bad-flag-out', '--format', 'markdown', '--standalone']);
  assert.equal(badFlag.status, 2, badFlag.stderr);
  assert.equal(fs.existsSync(path.join(tmp, 'bad-flag-out')), false);

  // When every doc fails validation, neither -o nor any subfolder is created.
  const allBad = path.join(tmp, 'all-bad');
  fs.mkdirSync(path.join(allBad, 'nested'), { recursive: true });
  fs.writeFileSync(path.join(allBad, 'nested', 'bad.json'), invalidDoc('Bad'));
  const rBad = run(['render', 'all-bad', '-o', 'never-created', '--format', 'markdown']);
  assert.equal(rBad.status, 1, rBad.stderr);
  assert.equal(fs.existsSync(path.join(tmp, 'never-created')), false);
  assert.equal(rBad.stdout, '');

  // A subfolder whose only doc fails does not get an empty directory under -o.
  const mixed = path.join(tmp, 'mixed-dirs');
  fs.mkdirSync(path.join(mixed, 'ok'), { recursive: true });
  fs.mkdirSync(path.join(mixed, 'only-bad'), { recursive: true });
  fs.writeFileSync(path.join(mixed, 'ok', 'a.json'), doc('A', 'Good.'));
  fs.writeFileSync(path.join(mixed, 'only-bad', 'b.json'), invalidDoc('Bad'));
  const rMixed = run(['render', 'mixed-dirs', '-o', 'mixed-out', '--format', 'markdown']);
  assert.equal(rMixed.status, 1, rMixed.stderr);
  assert.ok(fs.existsSync(path.join(tmp, 'mixed-out', 'ok', 'a.md')));
  assert.equal(fs.existsSync(path.join(tmp, 'mixed-out', 'only-bad')), false);
});

test('render of a folder rejects -o inside input by real path (..site and symlinks)', () => {
  // Sibling-looking name starting with ".." inside content/.
  const dotdot = run(['render', 'content', '-o', path.join('content', '..site')]);
  assert.equal(dotdot.status, 2, dotdot.stderr);
  assert.match(dotdot.stderr, /outside the folder rendered/);
  assert.equal(fs.existsSync(path.join(tmp, 'content', '..site')), false);

  // Same folder as input.
  const self = run(['render', 'content', '-o', 'content']);
  assert.equal(self.status, 2, self.stderr);
  assert.match(self.stderr, /outside the folder rendered/);

  // Symlinked -o pointing inside content/.
  const sub = path.join(tmp, 'content', 'sub');
  fs.mkdirSync(sub, { recursive: true });
  fs.symlinkSync(sub, path.join(tmp, 'out-link'), 'dir');
  const viaOutLink = run(['render', 'content', '-o', 'out-link']);
  assert.equal(viaOutLink.status, 2, viaOutLink.stderr);
  assert.match(viaOutLink.stderr, /outside the folder rendered/);
  assert.deepEqual(fs.readdirSync(sub), []);

  // Symlinked input folder with -o inside its real target.
  const realContent = path.join(tmp, 'real-content');
  fs.mkdirSync(realContent, { recursive: true });
  fs.writeFileSync(path.join(realContent, 'a.json'), doc('A', 'Hello.'));
  fs.symlinkSync(realContent, path.join(tmp, 'content-link'), 'dir');
  const viaInLink = run(['render', 'content-link', '-o', path.join('real-content', 'sneaky-out')]);
  assert.equal(viaInLink.status, 2, viaInLink.stderr);
  assert.match(viaInLink.stderr, /outside the folder rendered/);
  assert.equal(fs.existsSync(path.join(realContent, 'sneaky-out')), false);

  // Control: sibling "..site" outside content/ IS allowed.
  const sibling = run(['render', 'real-content', '-o', '..site']);
  assert.equal(sibling.status, 0, sibling.stderr);
  assert.ok(fs.existsSync(path.join(tmp, '..site', 'a.md')));
});

test('render of a folder uses each @portable-doc/text format ending and --man-section', () => {
  const src = path.join(tmp, 'endings-src');
  fs.mkdirSync(src, { recursive: true });
  fs.writeFileSync(path.join(src, 'page.json'), doc('Page', 'Some words.'));

  const cases = [
    [['--format', 'latex'], 'page.tex'],
    [['--format', 'email'], 'page.html'],
    [['--format', 'confluence'], 'page.xml'],
    [['--format', 'man'], 'page.1'],
    [['--format', 'man', '--man-section', '3p'], 'page.3p'],
    [['--format', 'wikitext'], 'page.wiki'],
    [['--format', 'asciidoc'], 'page.adoc'],
  ];
  for (const [flags, expected] of cases) {
    const outName = `endings-${flags.join('_').replace(/[^a-z0-9_]/gi, '')}`;
    const r = run(['render', 'endings-src', '-o', outName, ...flags]);
    assert.equal(r.status, 0, `${flags.join(' ')}: ${r.stderr}`);
    assert.ok(fs.existsSync(path.join(tmp, outName, expected)), `expected ${expected} in ${outName}, got ${fs.readdirSync(path.join(tmp, outName)).join(', ')}`);
    assert.equal(r.stdout, `wrote ${path.join(outName, expected)}\n`);
  }
});

test('render of a folder keeps exit-code precedence 2 > 1 > 3 > 0 regardless of file order', () => {
  const mk = (name, files) => {
    const dir = path.join(tmp, name);
    fs.mkdirSync(dir, { recursive: true });
    for (const [f, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), body);
    return name;
  };

  // 3 + 0 -> 3
  const d30 = mk('prec-30', { 'a.json': lossyDoc('L'), 'b.json': doc('Ok', 'Clean.') });
  assert.equal(run(['render', d30, '-o', 'out-30', '--round-trip']).status, 3);

  // 3 before 1 -> 1; 1 before 3 -> 1
  const d31 = mk('prec-31', { 'a.json': lossyDoc('L'), 'b.json': invalidDoc('Bad') });
  assert.equal(run(['render', d31, '-o', 'out-31', '--round-trip']).status, 1);
  const d13 = mk('prec-13', { 'a.json': invalidDoc('Bad'), 'b.json': lossyDoc('L') });
  assert.equal(run(['render', d13, '-o', 'out-13', '--round-trip']).status, 1);

  // 3 before 2 -> 2; 2 before 3 -> 2
  const d32 = mk('prec-32', { 'a.json': lossyDoc('L'), 'b.json': '{ bad json' });
  assert.equal(run(['render', d32, '-o', 'out-32', '--round-trip']).status, 2);
  const d23 = mk('prec-23', { 'a.json': '{ bad json', 'b.json': lossyDoc('L') });
  assert.equal(run(['render', d23, '-o', 'out-23', '--round-trip']).status, 2);

  // 1 + 2 -> 2
  const d12 = mk('prec-12', { 'a.json': invalidDoc('Bad'), 'b.json': '{ bad json' });
  assert.equal(run(['render', d12, '-o', 'out-12', '--round-trip']).status, 2);

  // 0 + 3 + 1 + 2 -> 2
  const dAll = mk('prec-all', { 'a.json': doc('Ok', 'Clean.'), 'b.json': lossyDoc('L'), 'c.json': invalidDoc('Bad'), 'd.json': '{ bad json' });
  assert.equal(run(['render', dAll, '-o', 'out-all', '--round-trip']).status, 2);
});

test('render of a folder escapes control characters in wrote lines on stdout', () => {
  const dir = path.join(tmp, 'ansi-src');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'doc\u001b[31mred\u001b[0m.json'), doc('ANSI', 'Hello.'));

  const r = run(['render', 'ansi-src', '-o', 'ansi-out', '--format', 'markdown']);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/);
  assert.equal(r.stdout, `wrote ${path.join('ansi-out', 'doc\\u001b[31mred\\u001b[0m.md')}\n`);
});

test('render of a folder refuses --template colliding with a planned target before any write', () => {
  const src = path.join(tmp, 'tpl-src');
  fs.mkdirSync(src, { recursive: true });
  fs.writeFileSync(path.join(src, 'a.json'), doc('A', 'First.'));
  fs.writeFileSync(path.join(src, 'b.json'), doc('B', 'Second.'));

  const tplOut = path.join(tmp, 'tpl-out');
  fs.mkdirSync(tplOut, { recursive: true });
  const tpl = path.join(tplOut, 'b.html');
  fs.writeFileSync(tpl, '<html><body>{{body}}</body></html>');

  const r = run(['render', 'tpl-src', '-o', 'tpl-out', '--format', 'html', '--template', tpl]);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /-o would overwrite the template/);
  assert.equal(fs.existsSync(path.join(tplOut, 'a.html')), false, 'must not write earlier doc before rejecting colliding template');
  assert.equal(fs.readFileSync(tpl, 'utf8'), '<html><body>{{body}}</body></html>');
});

test('render of a folder refuses any planned target that overwrites any input file before writing', () => {
  const work = path.join(tmp, 'p2-input-overwrite');
  fs.mkdirSync(path.join(work, 'docs', 'docs'), { recursive: true });
  const outer = doc('Outer', 'Outer original content.');
  const inner = doc('Inner', 'Inner content.');
  const earlier = doc('Earlier', 'Earlier doc.');
  fs.writeFileSync(path.join(work, 'docs', 'aaa.json'), earlier);
  fs.writeFileSync(path.join(work, 'docs', 'page.json'), outer);
  fs.writeFileSync(path.join(work, 'docs', 'docs', 'page.json'), inner);

  const r = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', '.', '--format', 'pandoc-json'], { cwd: work, encoding: 'utf8' });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /-o would overwrite an input file/);
  assert.equal(r.stdout, '');
  assert.equal(fs.readFileSync(path.join(work, 'docs', 'page.json'), 'utf8'), outer, 'must not overwrite docs/page.json');
  assert.equal(fs.readFileSync(path.join(work, 'docs', 'docs', 'page.json'), 'utf8'), inner);
  assert.equal(fs.existsSync(path.join(work, 'aaa.json')), false, 'must write zero files before rejecting');
  assert.equal(fs.existsSync(path.join(work, 'page.json')), false, 'must write zero files before rejecting');
});

test('render of a folder refuses directory symlinks inside -o and duplicate canonical outputs before writing', () => {
  const src = path.join(tmp, 'p2-dup-src');
  fs.mkdirSync(path.join(src, 'x'), { recursive: true });
  fs.mkdirSync(path.join(src, 'y'), { recursive: true });
  fs.writeFileSync(path.join(src, 'x', 'page.json'), doc('Doc X', 'Content from X.'));
  fs.writeFileSync(path.join(src, 'y', 'page.json'), doc('Doc Y', 'Content from Y.'));

  // Exact repro: out/x/ exists and out/y is a symlink to x.
  const out = path.join(tmp, 'p2-dup-out');
  fs.mkdirSync(path.join(out, 'x'), { recursive: true });
  fs.symlinkSync('x', path.join(out, 'y'), 'dir');

  const r = run(['render', 'p2-dup-src', '-o', 'p2-dup-out']);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /cannot write:/);
  assert.equal(r.stdout, '');
  assert.equal(fs.existsSync(path.join(out, 'x', 'page.md')), false, 'must write zero files on symlinked dir inside -o');

  // Existing file in out/x/page.md must not be clobbered either.
  fs.writeFileSync(path.join(out, 'x', 'page.md'), 'KEEP EXISTING\n');
  const rExisting = run(['render', 'p2-dup-src', '-o', 'p2-dup-out']);
  assert.equal(rExisting.status, 2, rExisting.stderr);
  assert.equal(rExisting.stdout, '');
  assert.equal(fs.readFileSync(path.join(out, 'x', 'page.md'), 'utf8'), 'KEEP EXISTING\n');

  // Two real subdirs where one target file is a symlink to the other target: duplicate canonical destination.
  const out2 = path.join(tmp, 'p2-dup-file-out');
  fs.mkdirSync(path.join(out2, 'x'), { recursive: true });
  fs.mkdirSync(path.join(out2, 'y'), { recursive: true });
  fs.writeFileSync(path.join(out2, 'x', 'page.md'), 'KEEP FILE\n');
  fs.symlinkSync(path.join('..', 'x', 'page.md'), path.join(out2, 'y', 'page.md'));

  const rDup = run(['render', 'p2-dup-src', '-o', 'p2-dup-file-out']);
  assert.equal(rDup.status, 2, rDup.stderr);
  assert.match(rDup.stderr, /cannot write:/);
  assert.equal(rDup.stdout, '');
  assert.equal(fs.readFileSync(path.join(out2, 'x', 'page.md'), 'utf8'), 'KEEP FILE\n');

  // Even a single doc refuses a symlinked directory component inside -o.
  const singleSrc = path.join(tmp, 'p2-single-src');
  fs.mkdirSync(path.join(singleSrc, 'y'), { recursive: true });
  fs.writeFileSync(path.join(singleSrc, 'y', 'page.json'), doc('Only Y', 'Single doc.'));
  const singleOut = path.join(tmp, 'p2-single-out');
  fs.mkdirSync(path.join(singleOut, 'x'), { recursive: true });
  fs.symlinkSync('x', path.join(singleOut, 'y'), 'dir');

  const rSingle = run(['render', 'p2-single-src', '-o', 'p2-single-out']);
  assert.equal(rSingle.status, 2, rSingle.stderr);
  assert.equal(rSingle.stdout, '');
  assert.equal(fs.existsSync(path.join(singleOut, 'x', 'page.md')), false);
});

test('render of a folder writes valid 245-char ASCII stems without ENAMETOOLONG', () => {
  const src = path.join(tmp, 'p3-long-src');
  fs.mkdirSync(src, { recursive: true });
  const stem = 'a'.repeat(245);
  fs.writeFileSync(path.join(src, `${stem}.json`), doc('Long Name', 'Fits in 255 bytes.'));

  const rMd = run(['render', 'p3-long-src', '-o', 'p3-long-md', '--format', 'markdown']);
  assert.equal(rMd.status, 0, rMd.stderr);
  assert.match(fs.readFileSync(path.join(tmp, 'p3-long-md', `${stem}.md`), 'utf8'), /Fits in 255 bytes\./);
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'p3-long-md')).filter((n) => n.endsWith('.tmp')), []);

  const rHtml = run(['render', 'p3-long-src', '-o', 'p3-long-html', '--format', 'html']);
  assert.equal(rHtml.status, 0, rHtml.stderr);
  assert.match(fs.readFileSync(path.join(tmp, 'p3-long-html', `${stem}.html`), 'utf8'), /Fits in 255 bytes\./);
  assert.deepEqual(fs.readdirSync(path.join(tmp, 'p3-long-html')).filter((n) => n.endsWith('.tmp')), []);
});

test('render of a folder refuses overwriting excluded source files inside the input folder', () => {
  const work = path.join(tmp, 'p2-excluded-overwrite');
  fs.mkdirSync(path.join(work, 'docs', 'docs'), { recursive: true });
  const outer = doc('Outer Excluded', 'Excluded original content.');
  const inner = doc('Inner Included', 'Inner included content.');
  fs.writeFileSync(path.join(work, 'portable-doc.json'), JSON.stringify({ exclude: ['docs/page.json'] }));
  fs.writeFileSync(path.join(work, 'docs', 'page.json'), outer);
  fs.writeFileSync(path.join(work, 'docs', 'docs', 'page.json'), inner);

  const r = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', '.', '--format', 'pandoc-json'], { cwd: work, encoding: 'utf8' });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /-o would overwrite an input file/);
  assert.equal(r.stdout, '');
  assert.equal(fs.readFileSync(path.join(work, 'docs', 'page.json'), 'utf8'), outer, 'must not overwrite excluded docs/page.json');
  assert.equal(fs.readFileSync(path.join(work, 'docs', 'docs', 'page.json'), 'utf8'), inner);
  assert.equal(fs.existsSync(path.join(work, 'page.json')), false, 'must write zero files before rejecting');
});

test('render of a folder rejects -o that aliases the input folder by case or symlink', () => {
  const work = path.join(tmp, 'p2-case-alias');
  fs.mkdirSync(path.join(work, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(work, 'docs', 'page.json'), doc('Page', 'Rendered body.'));
  fs.writeFileSync(path.join(work, 'docs', 'page.md'), 'HANDWRITTEN\n');

  // Symlink alias to the input folder (always active on every platform).
  fs.symlinkSync('docs', path.join(work, 'docs-alias'), 'dir');
  for (const outArg of ['docs-alias', path.join('docs-alias', 'site')]) {
    const r = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', outArg], { cwd: work, encoding: 'utf8' });
    assert.equal(r.status, 2, `${outArg}: ${r.stderr}`);
    assert.match(r.stderr, /outside the folder rendered/);
    assert.equal(r.stdout, '');
    assert.equal(fs.readFileSync(path.join(work, 'docs', 'page.md'), 'utf8'), 'HANDWRITTEN\n');
    assert.equal(fs.existsSync(path.join(work, 'docs', 'site')), false);
  }

  // Case alias on case-insensitive volumes (e.g. macOS APFS / Windows NTFS): `render docs -o DOCS` and `-o DOCS/site`.
  const upperPath = path.join(work, 'DOCS');
  const isCaseAlias = fs.existsSync(upperPath) && fs.statSync(upperPath).ino === fs.statSync(path.join(work, 'docs')).ino;
  if (isCaseAlias) {
    for (const outArg of ['DOCS', path.join('DOCS', 'site')]) {
      const r = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', outArg], { cwd: work, encoding: 'utf8' });
      assert.equal(r.status, 2, `${outArg}: ${r.stderr}`);
      assert.match(r.stderr, /outside the folder rendered/);
      assert.equal(r.stdout, '');
      assert.equal(fs.readFileSync(path.join(work, 'docs', 'page.md'), 'utf8'), 'HANDWRITTEN\n');
      assert.equal(fs.existsSync(path.join(work, 'docs', 'site')), false);
    }
  }
});

test('render of a folder rejects case-colliding new outputs on an empty case-insensitive volume with zero leftovers', async () => {
  const work = path.join(tmp, 'p2-case-dest');
  const src = path.join(work, 'src');
  const emptyOut = path.join(work, 'empty-out');
  const emptyParent = path.join(work, 'empty-parent');
  fs.mkdirSync(src, { recursive: true });
  fs.mkdirSync(emptyOut, { recursive: true });
  fs.mkdirSync(emptyParent, { recursive: true });
  fs.writeFileSync(path.join(src, 'Page.json'), doc('Upper', 'First document.'));
  const diskFoldsCase = fs.existsSync(path.join(src, 'page.json')) && fs.statSync(path.join(src, 'page.json')).ino === fs.statSync(path.join(src, 'Page.json')).ino;
  if (!diskFoldsCase) fs.writeFileSync(path.join(src, 'page.json'), doc('Lower', 'Second document.'));

  const call = async (args) => {
    const out = { stdout: '', stderr: '' };
    out.status = await main(args, { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false });
    return out;
  };

  if (diskFoldsCase) {
    // Simulate a case-sensitive source folder yielding both Page.json and page.json into a real empty APFS/NTFS output folder.
    const realReaddirSync = fs.readdirSync;
    const srcAbs = path.resolve(src);
    const fakeEntry = (name) => ({ name, isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false });
    fs.readdirSync = function patchedReaddirSync(dir, options) {
      if (path.resolve(String(dir)) === srcAbs && options && typeof options === 'object' && options.withFileTypes) {
        return [fakeEntry('Page.json'), fakeEntry('page.json')];
      }
      return realReaddirSync.call(fs, dir, options);
    };
    try {
      const rEmpty = await call(['render', src, '-o', emptyOut]);
      assert.equal(rEmpty.status, 2, rEmpty.stderr);
      assert.match(rEmpty.stderr, /case-insensitive/);
      assert.equal(rEmpty.stdout, '');
      assert.deepEqual(fs.readdirSync(emptyOut), [], 'empty output folder must have zero written files and zero leftover probes');

      const missingOut = path.join(emptyParent, 'new-site');
      const rMissing = await call(['render', src, '-o', missingOut]);
      assert.equal(rMissing.status, 2, rMissing.stderr);
      assert.match(rMissing.stderr, /case-insensitive/);
      assert.equal(rMissing.stdout, '');
      assert.deepEqual(fs.readdirSync(emptyParent), [], 'nearest existing empty ancestor must have zero leftover probes');
    } finally {
      fs.readdirSync = realReaddirSync;
    }
  } else {
    // Case-sensitive volume: distinct case files both render cleanly without false collision.
    const r = await call(['render', src, '-o', emptyOut]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(fs.readFileSync(path.join(emptyOut, 'Page.md'), 'utf8'), /First document\./);
    assert.match(fs.readFileSync(path.join(emptyOut, 'page.md'), 'utf8'), /Second document\./);
  }

  // Always verify both caseInsensitive branches explicitly on every platform.
  const probeOut = path.join(work, 'probe-out');
  fs.mkdirSync(probeOut, { recursive: true });
  const collidingPlans = [
    { file: path.join(src, 'Page.json'), rel: 'Page.md', target: path.join(probeOut, 'Page.md') },
    { file: path.join(src, 'page.json'), rel: 'page.md', target: path.join(probeOut, 'page.md') },
  ];
  assert.throws(() => checkFolderPlans(probeOut, collidingPlans, { caseInsensitive: true }), UsageError);
  assert.equal(checkFolderPlans(probeOut, collidingPlans, { caseInsensitive: false }), null);
  assert.deepEqual(fs.readdirSync(probeOut), []);
});

test('render of a folder rejects Unicode case-folding aliases (ſ/s, ς/σ, µ/μ) on case-insensitive volumes with zero leftovers', () => {
  const work = path.join(tmp, 'p2-unicode-aliases');
  const out = path.join(work, 'out');
  fs.mkdirSync(out, { recursive: true });
  const diskFoldsCase = fs.existsSync(path.join(work, 'OUT')) && fs.statSync(path.join(work, 'OUT')).ino === fs.statSync(out).ino;
  const pairs = [
    ['\u017f.md', 's.md'],
    ['\u03c2.md', '\u03c3.md'],
    ['\u00b5.md', '\u03bc.md'],
  ];
  for (const [a, b] of pairs) {
    const plans = [
      { file: path.join(work, 'src', a.replace(/\.md$/, '.json')), rel: a, target: path.join(out, a) },
      { file: path.join(work, 'src', b.replace(/\.md$/, '.json')), rel: b, target: path.join(out, b) },
    ];
    if (diskFoldsCase) {
      assert.throws(() => checkFolderPlans(out, plans), UsageError, `expected UsageError on APFS/NTFS for ${a} vs ${b}`);
      assert.deepEqual(fs.readdirSync(out), [], `must leave zero probe files for ${a} vs ${b}`);
    }
    assert.throws(() => checkFolderPlans(out, plans, { caseInsensitive: true }), UsageError, `expected UsageError with caseInsensitive=true for ${a} vs ${b}`);
    assert.equal(checkFolderPlans(out, plans, { caseInsensitive: false }), null, `must allow ${a} vs ${b} on case-sensitive disk`);
    assert.deepEqual(fs.readdirSync(out), [], `must leave zero probe files after explicit checks for ${a} vs ${b}`);
  }
});

test('render of a folder rejects file-vs-directory conflicts (planned and existing on disk) before writing any file', () => {
  // (a) Exact repro: docs/0.json, docs/a.json, and docs/a.md/b.json with existing out/0.md.
  const work = path.join(tmp, 'p2-file-blocks-dir');
  fs.mkdirSync(path.join(work, 'docs', 'a.md'), { recursive: true });
  fs.writeFileSync(path.join(work, 'docs', '0.json'), doc('Zero', 'New zero.'));
  fs.writeFileSync(path.join(work, 'docs', 'a.json'), doc('A', 'File A.'));
  fs.writeFileSync(path.join(work, 'docs', 'a.md', 'b.json'), doc('B', 'Nested B.'));
  const out = path.join(work, 'out');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, '0.md'), 'KEEP ZERO\n');

  const r = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: work, encoding: 'utf8' });
  assert.equal(r.status, 2, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(fs.readFileSync(path.join(out, '0.md'), 'utf8'), 'KEEP ZERO\n', 'must not clobber out/0.md before rejecting');
  assert.equal(fs.existsSync(path.join(out, 'a.md')), false, 'must not create out/a.md before rejecting');

  // Case/Unicode-folded planned file vs planned ancestor directory.
  const foldOut = path.join(work, 'fold-out');
  fs.mkdirSync(foldOut, { recursive: true });
  for (const [fileRel, nestedRel] of [
    ['A.md', path.join('a.md', 'b.md')],
    ['\u017f.md', path.join('s.md', 'b.md')],
  ]) {
    const plans = [
      { file: 'x.json', rel: fileRel, target: path.join(foldOut, fileRel) },
      { file: 'y.json', rel: nestedRel, target: path.join(foldOut, nestedRel) },
    ];
    assert.throws(() => checkFolderPlans(foldOut, plans, { caseInsensitive: true }), UsageError, `${fileRel} vs ${nestedRel}`);
    assert.deepEqual(fs.readdirSync(foldOut), []);
  }

  // (b) Existing non-directory file on disk occupies a needed ancestor directory.
  const workFile = path.join(tmp, 'p2-existing-file-dir');
  fs.mkdirSync(path.join(workFile, 'docs', 'sub'), { recursive: true });
  fs.writeFileSync(path.join(workFile, 'docs', '0.json'), doc('Zero', 'Zero.'));
  fs.writeFileSync(path.join(workFile, 'docs', 'sub', 'b.json'), doc('B', 'Nested.'));
  const outFile = path.join(workFile, 'out');
  fs.mkdirSync(outFile, { recursive: true });
  fs.writeFileSync(path.join(outFile, '0.md'), 'KEEP ZERO\n');
  fs.writeFileSync(path.join(outFile, 'sub'), 'EXISTING PLAIN FILE\n');

  const rFile = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: workFile, encoding: 'utf8' });
  assert.equal(rFile.status, 2, rFile.stderr);
  assert.equal(rFile.stdout, '');
  assert.equal(fs.readFileSync(path.join(outFile, '0.md'), 'utf8'), 'KEEP ZERO\n');
  assert.equal(fs.readFileSync(path.join(outFile, 'sub'), 'utf8'), 'EXISTING PLAIN FILE\n');

  // (c) Existing directory on disk occupies a planned output file path.
  const workDir = path.join(tmp, 'p2-existing-dir-file');
  fs.mkdirSync(path.join(workDir, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(workDir, 'docs', '0.json'), doc('Zero', 'Zero.'));
  fs.writeFileSync(path.join(workDir, 'docs', 'page.json'), doc('Page', 'Page.'));
  const outDir = path.join(workDir, 'out');
  fs.mkdirSync(path.join(outDir, 'page.md'), { recursive: true });
  fs.writeFileSync(path.join(outDir, '0.md'), 'KEEP ZERO\n');

  const rDir = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: workDir, encoding: 'utf8' });
  assert.equal(rDir.status, 2, rDir.stderr);
  assert.equal(rDir.stdout, '');
  assert.equal(fs.readFileSync(path.join(outDir, '0.md'), 'utf8'), 'KEEP ZERO\n');
});

test('render of a folder refuses overwriting --css stylesheet or loaded portable-doc.json config before writing', () => {
  // Exact repro: docs/a.json, docs/b.json, and CSS file at out/a.html.
  const work = path.join(tmp, 'p2-css-overwrite');
  fs.mkdirSync(path.join(work, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(work, 'out'), { recursive: true });
  fs.writeFileSync(path.join(work, 'docs', 'a.json'), doc('Doc A', 'First page.'));
  fs.writeFileSync(path.join(work, 'docs', 'b.json'), doc('Doc B', 'Second page.'));
  const cssFile = path.join(work, 'out', 'a.html');
  fs.writeFileSync(cssFile, 'body { color: navy; }\n');

  const r = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out', '--format', 'html', '--standalone', '--css', path.join('out', 'a.html')], { cwd: work, encoding: 'utf8' });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /-o would overwrite an input file/);
  assert.equal(r.stdout, '');
  assert.equal(fs.readFileSync(cssFile, 'utf8'), 'body { color: navy; }\n', 'must not overwrite --css file');
  assert.equal(fs.existsSync(path.join(work, 'out', 'b.html')), false, 'must write zero files before rejecting');

  // Loaded portable-doc.json config in working directory is also protected against overwrite before writing.
  const workCfg = path.join(tmp, 'p2-config-overwrite');
  fs.mkdirSync(path.join(workCfg, '.git'), { recursive: true });
  fs.mkdirSync(path.join(workCfg, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(workCfg, 'out'), { recursive: true });
  const cfgText = JSON.stringify({ exclude: [] });
  fs.writeFileSync(path.join(workCfg, 'portable-doc.json'), cfgText);
  fs.linkSync(path.join(workCfg, 'portable-doc.json'), path.join(workCfg, 'out', 'b.md'));
  fs.writeFileSync(path.join(workCfg, 'docs', 'a.json'), doc('Doc A', 'First.'));
  fs.writeFileSync(path.join(workCfg, 'docs', 'b.json'), doc('Doc B', 'Second.'));
  const rCfg = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: workCfg, encoding: 'utf8' });
  assert.equal(rCfg.status, 2, rCfg.stderr);
  assert.match(rCfg.stderr, /-o would overwrite an input file/);
  assert.equal(rCfg.stdout, '');
  assert.equal(fs.readFileSync(path.join(workCfg, 'portable-doc.json'), 'utf8'), cfgText);
  assert.equal(fs.existsSync(path.join(workCfg, 'out', 'a.md')), false);
});

test('render of a folder refuses overwriting shared config files loaded via extends before writing', () => {
  const work = path.join(tmp, 'p2-extends-overwrite');
  fs.mkdirSync(path.join(work, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(work, 'out'), { recursive: true });
  fs.writeFileSync(path.join(work, 'portable-doc.json'), JSON.stringify({ extends: 'out/z.md' }));
  fs.writeFileSync(path.join(work, 'out', 'z.md'), '{}\n');
  fs.writeFileSync(path.join(work, 'docs', '0.json'), doc('Zero', 'Zero content.'));
  fs.writeFileSync(path.join(work, 'docs', 'z.json'), doc('Zed', 'Zed content.'));

  const r = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: work, encoding: 'utf8' });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /-o would overwrite an input file/);
  assert.equal(r.stdout, '');
  assert.equal(fs.readFileSync(path.join(work, 'out', 'z.md'), 'utf8'), '{}\n', 'must not overwrite extended config file');
  assert.equal(fs.existsSync(path.join(work, 'out', '0.md')), false, 'must write zero files before rejecting');
});

test('render of a folder rejects non-plain-file existing destinations (FIFO) in preflight without clobbering earlier files', () => {
  const work = path.join(tmp, 'p2-fifo-dest');
  fs.mkdirSync(path.join(work, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(work, 'out'), { recursive: true });
  fs.writeFileSync(path.join(work, 'docs', '0.json'), doc('Zero', 'New zero.'));
  fs.writeFileSync(path.join(work, 'docs', 'z.json'), doc('Zed', 'New zed.'));
  fs.writeFileSync(path.join(work, 'out', '0.md'), 'KEEP\n');
  const fifo = path.join(work, 'out', 'z.md');
  const mk = spawnSync('mkfifo', [fifo], { encoding: 'utf8' });
  assert.equal(mk.status, 0, mk.stderr);

  const r = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: work, encoding: 'utf8' });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /cannot write: not a plain file/);
  assert.equal(r.stdout, '');
  assert.equal(fs.readFileSync(path.join(work, 'out', '0.md'), 'utf8'), 'KEEP\n', 'must leave earlier output untouched when a later target is a FIFO');
});

test('render of a folder with --wikilinks . succeeds on repeat HTML renders', () => {
  const work = path.join(tmp, 'p2-wikilinks-repeat');
  fs.mkdirSync(path.join(work, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(work, 'docs', 'a.json'), doc('Alpha', 'See [[Beta]].'));
  fs.writeFileSync(path.join(work, 'docs', 'b.json'), doc('Beta', 'Target page.'));

  const first = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out', '--format', 'html', '--wikilinks', '.'], { cwd: work, encoding: 'utf8' });
  assert.equal(first.status, 0, first.stderr);
  assert.ok(fs.existsSync(path.join(work, 'out', 'a.html')));
  assert.ok(fs.existsSync(path.join(work, 'out', 'b.html')));

  const second = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out', '--format', 'html', '--wikilinks', '.'], { cwd: work, encoding: 'utf8' });
  assert.equal(second.status, 0, second.stderr);
  assert.match(fs.readFileSync(path.join(work, 'out', 'a.html'), 'utf8'), /Target|Beta/);
  assert.match(fs.readFileSync(path.join(work, 'out', 'b.html'), 'utf8'), /Target page\./);
});

test('render of a folder allows distinct non-ASCII names (ı.json and i.json) without false Unicode folding collision', () => {
  const work = path.join(tmp, 'p2-dotless-i');
  fs.mkdirSync(path.join(work, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(work, 'docs', '\u0131.json'), doc('Dotless', 'Dotless content.'));
  fs.writeFileSync(path.join(work, 'docs', 'i.json'), doc('AsciiI', 'ASCII i content.'));

  const r = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: work, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(path.join(work, 'out', '\u0131.md'), 'utf8'), /Dotless content\./);
  assert.match(fs.readFileSync(path.join(work, 'out', 'i.md'), 'utf8'), /ASCII i content\./);
});

test('render of a folder protects lint.terms (local, layered, extended), lint.dictionaries, and extended references', () => {
  // Exact repro: portable-doc.json extends settings/shared.json whose lint.terms points to ../out/z.md.
  const extWork = path.join(tmp, 'p2-terms-extends');
  fs.mkdirSync(path.join(extWork, '.git'), { recursive: true });
  fs.mkdirSync(path.join(extWork, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(extWork, 'settings'), { recursive: true });
  fs.mkdirSync(path.join(extWork, 'out'), { recursive: true });
  fs.writeFileSync(path.join(extWork, 'portable-doc.json'), JSON.stringify({ extends: 'settings/shared.json' }));
  fs.writeFileSync(path.join(extWork, 'settings', 'shared.json'), JSON.stringify({ lint: { terms: '../out/z.md' } }));
  fs.writeFileSync(path.join(extWork, 'out', 'z.md'), '{"e-mail":"email"}\n');
  fs.writeFileSync(path.join(extWork, 'docs', '0.json'), doc('Zero', 'Zero.'));
  fs.writeFileSync(path.join(extWork, 'docs', 'z.json'), doc('Zed', 'Zed.'));

  const rExt = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: extWork, encoding: 'utf8' });
  assert.equal(rExt.status, 2, rExt.stderr);
  assert.match(rExt.stderr, /-o would overwrite an input file/);
  assert.equal(rExt.stdout, '');
  assert.equal(fs.readFileSync(path.join(extWork, 'out', 'z.md'), 'utf8'), '{"e-mail":"email"}\n');
  assert.equal(fs.existsSync(path.join(extWork, 'out', '0.md')), false);

  // Local lint.terms in portable-doc.json.
  const localWork = path.join(tmp, 'p2-terms-local');
  fs.mkdirSync(path.join(localWork, '.git'), { recursive: true });
  fs.mkdirSync(path.join(localWork, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(localWork, 'out'), { recursive: true });
  fs.writeFileSync(path.join(localWork, 'portable-doc.json'), JSON.stringify({ lint: { terms: 'out/z.md' } }));
  fs.writeFileSync(path.join(localWork, 'out', 'z.md'), '{"e-mail":"email"}\n');
  fs.writeFileSync(path.join(localWork, 'docs', '0.json'), doc('Zero', 'Zero.'));
  fs.writeFileSync(path.join(localWork, 'docs', 'z.json'), doc('Zed', 'Zed.'));

  const rLocal = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: localWork, encoding: 'utf8' });
  assert.equal(rLocal.status, 2, rLocal.stderr);
  assert.match(rLocal.stderr, /-o would overwrite an input file/);
  assert.equal(rLocal.stdout, '');
  assert.equal(fs.readFileSync(path.join(localWork, 'out', 'z.md'), 'utf8'), '{"e-mail":"email"}\n');
  assert.equal(fs.existsSync(path.join(localWork, 'out', '0.md')), false);

  // Layered parent config lint.terms with a child portable-doc.json in docs/.
  const layerWork = path.join(tmp, 'p2-terms-layered');
  fs.mkdirSync(path.join(layerWork, '.git'), { recursive: true });
  fs.mkdirSync(path.join(layerWork, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(layerWork, 'out'), { recursive: true });
  fs.writeFileSync(path.join(layerWork, 'portable-doc.json'), JSON.stringify({ lint: { terms: 'out/z.md' } }));
  fs.writeFileSync(path.join(layerWork, 'docs', 'portable-doc.json'), '{}\n');
  fs.writeFileSync(path.join(layerWork, 'out', 'z.md'), '{"e-mail":"email"}\n');
  fs.writeFileSync(path.join(layerWork, 'docs', '0.json'), doc('Zero', 'Zero.'));
  fs.writeFileSync(path.join(layerWork, 'docs', 'z.json'), doc('Zed', 'Zed.'));

  const rLayer = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: layerWork, encoding: 'utf8' });
  assert.equal(rLayer.status, 2, rLayer.stderr);
  assert.match(rLayer.stderr, /-o would overwrite an input file/);
  assert.equal(rLayer.stdout, '');
  assert.equal(fs.readFileSync(path.join(layerWork, 'out', 'z.md'), 'utf8'), '{"e-mail":"email"}\n');
  assert.equal(fs.existsSync(path.join(layerWork, 'out', '0.md')), false);

  // Sibling config sweep: lint.dictionaries file protected before any write.
  const dictWork = path.join(tmp, 'p2-dict-config');
  fs.mkdirSync(path.join(dictWork, '.git'), { recursive: true });
  fs.mkdirSync(path.join(dictWork, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(dictWork, 'out'), { recursive: true });
  fs.writeFileSync(path.join(dictWork, 'portable-doc.json'), JSON.stringify({ lint: { dictionaries: ['out/z.md'] } }));
  fs.writeFileSync(path.join(dictWork, 'out', 'z.md'), 'harbour\ntide\n');
  fs.writeFileSync(path.join(dictWork, 'docs', '0.json'), doc('Zero', 'Zero.'));
  fs.writeFileSync(path.join(dictWork, 'docs', 'z.json'), doc('Zed', 'Zed.'));

  const rDict = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: dictWork, encoding: 'utf8' });
  assert.equal(rDict.status, 2, rDict.stderr);
  assert.match(rDict.stderr, /-o would overwrite an input file/);
  assert.equal(rDict.stdout, '');
  assert.equal(fs.readFileSync(path.join(dictWork, 'out', 'z.md'), 'utf8'), 'harbour\ntide\n');
  assert.equal(fs.existsSync(path.join(dictWork, 'out', '0.md')), false);

  // Sibling config sweep: references file declared in extended config protected before any write.
  const refWork = path.join(tmp, 'p2-refs-extends');
  fs.mkdirSync(path.join(refWork, '.git'), { recursive: true });
  fs.mkdirSync(path.join(refWork, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(refWork, 'settings'), { recursive: true });
  fs.mkdirSync(path.join(refWork, 'out'), { recursive: true });
  fs.writeFileSync(path.join(refWork, 'portable-doc.json'), JSON.stringify({ extends: 'settings/shared.json' }));
  fs.writeFileSync(path.join(refWork, 'settings', 'shared.json'), JSON.stringify({ references: '../out/z.md' }));
  fs.writeFileSync(path.join(refWork, 'out', 'z.md'), '[]\n');
  fs.writeFileSync(path.join(refWork, 'docs', '0.json'), doc('Zero', 'Zero.'));
  fs.writeFileSync(path.join(refWork, 'docs', 'z.json'), doc('Zed', 'Zed.'));

  const rRef = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: refWork, encoding: 'utf8' });
  assert.equal(rRef.status, 2, rRef.stderr);
  assert.match(rRef.stderr, /-o would overwrite an input file/);
  assert.equal(rRef.stdout, '');
  assert.equal(fs.readFileSync(path.join(refWork, 'out', 'z.md'), 'utf8'), '[]\n');
  assert.equal(fs.existsSync(path.join(refWork, 'out', '0.md')), false);
});

test('render of a folder fails in preflight with zero writes on broken nested configs (extends, JSON, cycles, lint.terms)', () => {
  // Exact repro: docs/zz-topic/portable-doc.json extends ../../out/z.md which extends missing.json.
  const work = path.join(tmp, 'p2-broken-nested-extends');
  fs.mkdirSync(path.join(work, '.git'), { recursive: true });
  fs.mkdirSync(path.join(work, 'docs', 'zz-topic'), { recursive: true });
  fs.mkdirSync(path.join(work, 'out'), { recursive: true });
  fs.writeFileSync(path.join(work, 'docs', 'z.json'), doc('Zed', 'Zed.'));
  fs.writeFileSync(path.join(work, 'docs', 'zz-topic', 'late.json'), doc('Late', 'Late.'));
  fs.writeFileSync(path.join(work, 'docs', 'zz-topic', 'portable-doc.json'), JSON.stringify({ extends: '../../out/z.md' }));
  fs.writeFileSync(path.join(work, 'out', 'z.md'), '{"extends":"missing.json"}\n');

  const r = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: work, encoding: 'utf8' });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /missing\.json/);
  assert.equal(r.stdout, '');
  assert.equal(fs.readFileSync(path.join(work, 'out', 'z.md'), 'utf8'), '{"extends":"missing.json"}\n', 'must not overwrite out/z.md before failing');
  assert.equal(fs.existsSync(path.join(work, 'out', 'zz-topic')), false);

  // Invalid JSON, cyclic extends, and missing lint.terms in nested portable-doc.json all fail before writing 0.md.
  const brokenCases = [
    ['invalid-json', (dir) => fs.writeFileSync(path.join(dir, 'docs', 'zz-topic', 'portable-doc.json'), '{ broken')],
    ['cyclic-extends', (dir) => {
      fs.writeFileSync(path.join(dir, 'docs', 'zz-topic', 'portable-doc.json'), JSON.stringify({ extends: 'loop.json' }));
      fs.writeFileSync(path.join(dir, 'docs', 'zz-topic', 'loop.json'), JSON.stringify({ extends: 'portable-doc.json' }));
    }],
    ['missing-terms', (dir) => fs.writeFileSync(path.join(dir, 'docs', 'zz-topic', 'portable-doc.json'), JSON.stringify({ lint: { terms: 'missing-terms.json' } }))],
  ];
  for (const [label, setup] of brokenCases) {
    const dir = path.join(tmp, `p2-broken-${label}`);
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'docs', 'zz-topic'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'docs', '0.json'), doc('Zero', 'Zero.'));
    fs.writeFileSync(path.join(dir, 'docs', 'zz-topic', 'late.json'), doc('Late', 'Late.'));
    setup(dir);

    const res = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: dir, encoding: 'utf8' });
    assert.equal(res.status, 2, `${label}: ${res.stderr}`);
    assert.equal(res.stdout, '', `${label}: must write nothing`);
    assert.equal(fs.existsSync(path.join(dir, 'out')), false, `${label}: must not create out/ before rejecting`);
  }
});

test('render of a folder protects baseline and index files across local, extended, and layered configs', () => {
  for (const key of ['baseline', 'index']) {
    const sentinel = `{"keep":"${key}"}\n`;

    // Local config.
    const localWork = path.join(tmp, `p2-${key}-local`);
    fs.mkdirSync(path.join(localWork, '.git'), { recursive: true });
    fs.mkdirSync(path.join(localWork, 'docs'), { recursive: true });
    fs.mkdirSync(path.join(localWork, 'out'), { recursive: true });
    fs.writeFileSync(path.join(localWork, 'portable-doc.json'), JSON.stringify({ [key]: 'out/z.md' }));
    fs.writeFileSync(path.join(localWork, 'out', 'z.md'), sentinel);
    fs.writeFileSync(path.join(localWork, 'docs', '0.json'), doc('Zero', 'Zero.'));
    fs.writeFileSync(path.join(localWork, 'docs', 'z.json'), doc('Zed', 'Zed.'));

    const rLocal = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: localWork, encoding: 'utf8' });
    assert.equal(rLocal.status, 2, `${key} local: ${rLocal.stderr}`);
    assert.match(rLocal.stderr, /-o would overwrite an input file/);
    assert.equal(rLocal.stdout, '');
    assert.equal(fs.readFileSync(path.join(localWork, 'out', 'z.md'), 'utf8'), sentinel);
    assert.equal(fs.existsSync(path.join(localWork, 'out', '0.md')), false);

    // Extended config.
    const extWork = path.join(tmp, `p2-${key}-extends`);
    fs.mkdirSync(path.join(extWork, '.git'), { recursive: true });
    fs.mkdirSync(path.join(extWork, 'docs'), { recursive: true });
    fs.mkdirSync(path.join(extWork, 'settings'), { recursive: true });
    fs.mkdirSync(path.join(extWork, 'out'), { recursive: true });
    fs.writeFileSync(path.join(extWork, 'portable-doc.json'), JSON.stringify({ extends: 'settings/shared.json' }));
    fs.writeFileSync(path.join(extWork, 'settings', 'shared.json'), JSON.stringify({ [key]: '../out/z.md' }));
    fs.writeFileSync(path.join(extWork, 'out', 'z.md'), sentinel);
    fs.writeFileSync(path.join(extWork, 'docs', '0.json'), doc('Zero', 'Zero.'));
    fs.writeFileSync(path.join(extWork, 'docs', 'z.json'), doc('Zed', 'Zed.'));

    const rExt = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: extWork, encoding: 'utf8' });
    assert.equal(rExt.status, 2, `${key} extends: ${rExt.stderr}`);
    assert.match(rExt.stderr, /-o would overwrite an input file/);
    assert.equal(rExt.stdout, '');
    assert.equal(fs.readFileSync(path.join(extWork, 'out', 'z.md'), 'utf8'), sentinel);
    assert.equal(fs.existsSync(path.join(extWork, 'out', '0.md')), false);

    // Layered parent config with child portable-doc.json in docs/.
    const layerWork = path.join(tmp, `p2-${key}-layered`);
    fs.mkdirSync(path.join(layerWork, '.git'), { recursive: true });
    fs.mkdirSync(path.join(layerWork, 'docs'), { recursive: true });
    fs.mkdirSync(path.join(layerWork, 'out'), { recursive: true });
    fs.writeFileSync(path.join(layerWork, 'portable-doc.json'), JSON.stringify({ [key]: 'out/z.md' }));
    fs.writeFileSync(path.join(layerWork, 'docs', 'portable-doc.json'), '{}\n');
    fs.writeFileSync(path.join(layerWork, 'out', 'z.md'), sentinel);
    fs.writeFileSync(path.join(layerWork, 'docs', '0.json'), doc('Zero', 'Zero.'));
    fs.writeFileSync(path.join(layerWork, 'docs', 'z.json'), doc('Zed', 'Zed.'));

    const rLayer = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out'], { cwd: layerWork, encoding: 'utf8' });
    assert.equal(rLayer.status, 2, `${key} layered: ${rLayer.stderr}`);
    assert.match(rLayer.stderr, /-o would overwrite an input file/);
    assert.equal(rLayer.stdout, '');
    assert.equal(fs.readFileSync(path.join(layerWork, 'out', 'z.md'), 'utf8'), sentinel);
    assert.equal(fs.existsSync(path.join(layerWork, 'out', '0.md')), false);
  }
});

test('render of a folder fails in preflight with zero writes on malformed --wikilinks corpus', () => {
  const work = path.join(tmp, 'p2-wikilinks-broken');
  fs.mkdirSync(path.join(work, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(work, 'wiki'), { recursive: true });
  fs.writeFileSync(path.join(work, 'docs', '0.json'), doc('Alpha', 'See [[Beta]].'));
  fs.writeFileSync(path.join(work, 'docs', '1.json'), doc('Beta', 'Target page.'));
  fs.writeFileSync(path.join(work, 'wiki', 'broken.json'), '{ broken');

  const r = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out', '--wikilinks', 'wiki'], { cwd: work, encoding: 'utf8' });
  assert.equal(r.status, 2, r.stderr);
  assert.equal(r.stdout, '');
  assert.equal(fs.existsSync(path.join(work, 'out')), false, 'must write nothing when --wikilinks corpus is malformed');
  assert.match(r.stderr, /broken\.json: not read for --wikilinks:/);
  assert.equal((r.stderr.match(/not read for --wikilinks/g) ?? []).length, 1, 'must report corpus error once in preflight, not once per rendered doc');

  // Valid --wikilinks corpus preloads once and resolves wikilinks across rendered docs.
  const okWork = path.join(tmp, 'p2-wikilinks-valid');
  fs.mkdirSync(path.join(okWork, 'docs'), { recursive: true });
  fs.mkdirSync(path.join(okWork, 'wiki'), { recursive: true });
  const wikiDoc = (title, target) => JSON.stringify({
    title,
    blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'wikilink', target, children: [] }, { type: 'text', value: '.' }] }],
  });
  fs.writeFileSync(path.join(okWork, 'docs', '0.json'), wikiDoc('Alpha', 'Beta'));
  fs.writeFileSync(path.join(okWork, 'docs', '1.json'), wikiDoc('Gamma', 'Beta'));
  fs.writeFileSync(path.join(okWork, 'wiki', 'beta.json'), doc('Beta', 'Target page.'));

  const ok = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out', '--wikilinks', 'wiki'], { cwd: okWork, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(fs.readFileSync(path.join(okWork, 'out', '0.md'), 'utf8'), /\[Beta\]\(beta\.md\)/);
  assert.match(fs.readFileSync(path.join(okWork, 'out', '1.md'), 'utf8'), /\[Beta\]\(beta\.md\)/);
});

test('render of a folder fails in preflight with zero writes on malformed or missing nested references with --cite', () => {
  const citeDocJson = (title, key) => JSON.stringify({
    title,
    blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'code', value: `[@${key}]` }, { type: 'text', value: '.' }] }],
  });
  const refsJson = (id, label) => JSON.stringify({
    title: 'References',
    blocks: [{ id, type: 'paragraph', content: [{ type: 'text', value: label }] }],
  });

  // Malformed nested references file.
  const badWork = path.join(tmp, 'p2-cite-nested-malformed');
  fs.mkdirSync(path.join(badWork, '.git'), { recursive: true });
  fs.mkdirSync(path.join(badWork, 'docs', 'zz-topic'), { recursive: true });
  fs.writeFileSync(path.join(badWork, 'portable-doc.json'), JSON.stringify({ references: 'refs.json' }));
  fs.writeFileSync(path.join(badWork, 'refs.json'), refsJson('knuth1984', 'Knuth 1984.'));
  fs.writeFileSync(path.join(badWork, 'docs', '0.json'), citeDocJson('Zero', 'knuth1984'));
  fs.writeFileSync(path.join(badWork, 'docs', 'zz-topic', 'late.json'), citeDocJson('Late', 'knuth1984'));
  fs.writeFileSync(path.join(badWork, 'docs', 'zz-topic', 'portable-doc.json'), JSON.stringify({ references: 'bad-refs.json' }));
  fs.writeFileSync(path.join(badWork, 'docs', 'zz-topic', 'bad-refs.json'), '{ broken');

  const rBad = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out', '--cite', 'numeric'], { cwd: badWork, encoding: 'utf8' });
  assert.equal(rBad.status, 2, rBad.stderr);
  assert.equal(rBad.stdout, '');
  assert.match(rBad.stderr, /bad-refs\.json: not read as the references doc:/);
  assert.equal(fs.existsSync(path.join(badWork, 'out')), false, 'must not write out/0.md before failing on malformed nested references');

  // Missing nested references file.
  const missWork = path.join(tmp, 'p2-cite-nested-missing');
  fs.mkdirSync(path.join(missWork, '.git'), { recursive: true });
  fs.mkdirSync(path.join(missWork, 'docs', 'zz-topic'), { recursive: true });
  fs.writeFileSync(path.join(missWork, 'portable-doc.json'), JSON.stringify({ references: 'refs.json' }));
  fs.writeFileSync(path.join(missWork, 'refs.json'), refsJson('knuth1984', 'Knuth 1984.'));
  fs.writeFileSync(path.join(missWork, 'docs', '0.json'), citeDocJson('Zero', 'knuth1984'));
  fs.writeFileSync(path.join(missWork, 'docs', 'zz-topic', 'late.json'), citeDocJson('Late', 'knuth1984'));
  fs.writeFileSync(path.join(missWork, 'docs', 'zz-topic', 'portable-doc.json'), JSON.stringify({ references: 'missing-refs.json' }));

  const rMiss = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out', '--cite', 'numeric'], { cwd: missWork, encoding: 'utf8' });
  assert.equal(rMiss.status, 2, rMiss.stderr);
  assert.equal(rMiss.stdout, '');
  assert.match(rMiss.stderr, /missing-refs\.json: not read as the references doc:/);
  assert.equal(fs.existsSync(path.join(missWork, 'out')), false, 'must not write out/0.md before failing on missing nested references');

  // Valid distinct references across root and nested configs succeed using preloaded cache.
  const okWork = path.join(tmp, 'p2-cite-nested-valid');
  fs.mkdirSync(path.join(okWork, '.git'), { recursive: true });
  fs.mkdirSync(path.join(okWork, 'docs', 'zz-topic'), { recursive: true });
  fs.writeFileSync(path.join(okWork, 'portable-doc.json'), JSON.stringify({ references: 'refs.json' }));
  fs.writeFileSync(path.join(okWork, 'refs.json'), refsJson('knuth1984', 'Knuth 1984.'));
  fs.writeFileSync(path.join(okWork, 'docs', '0.json'), citeDocJson('Zero', 'knuth1984'));
  fs.writeFileSync(path.join(okWork, 'docs', 'zz-topic', 'late.json'), citeDocJson('Late', 'lamport1994'));
  fs.writeFileSync(path.join(okWork, 'docs', 'zz-topic', 'portable-doc.json'), JSON.stringify({ references: '../../local-refs.json' }));
  fs.writeFileSync(path.join(okWork, 'local-refs.json'), refsJson('lamport1994', 'Lamport 1994.'));

  const rOk = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out', '--cite', 'numeric'], { cwd: okWork, encoding: 'utf8' });
  assert.equal(rOk.status, 0, rOk.stderr);
  assert.match(fs.readFileSync(path.join(okWork, 'out', '0.md'), 'utf8'), /Knuth 1984\./);
  assert.match(fs.readFileSync(path.join(okWork, 'out', 'zz-topic', 'late.md'), 'utf8'), /Lamport 1994\./);
});

test('render of a folder rejects non-doc references JSON in preflight with zero writes', () => {
  const citeDocJson = (title, key) => JSON.stringify({
    title,
    blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'code', value: `[@${key}]` }, { type: 'text', value: '.' }] }],
  });

  // CLI --references pointing to valid JSON lacking document structure.
  const cliWork = path.join(tmp, 'p2-cite-nondoc-cli');
  fs.mkdirSync(path.join(cliWork, '.git'), { recursive: true });
  fs.mkdirSync(path.join(cliWork, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(cliWork, 'docs', '0.json'), citeDocJson('Zero', 'knuth1984'));
  fs.writeFileSync(path.join(cliWork, 'docs', 'bad-refs.pd'), '{"unexpected":"field"}\n');

  const rCli = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out', '--cite', 'numeric', '--references', 'docs/bad-refs.pd'], { cwd: cliWork, encoding: 'utf8' });
  assert.equal(rCli.status, 2, rCli.stderr);
  assert.equal(rCli.stdout, '');
  assert.match(rCli.stderr, /bad-refs\.pd: not read as the references doc: not a doc/);
  assert.equal(fs.existsSync(path.join(cliWork, 'out')), false, 'must write nothing when --references is not a doc');

  // Nested portable-doc.json pointing to valid JSON lacking document structure.
  const nestedWork = path.join(tmp, 'p2-cite-nondoc-nested');
  fs.mkdirSync(path.join(nestedWork, '.git'), { recursive: true });
  fs.mkdirSync(path.join(nestedWork, 'docs', 'zz-topic'), { recursive: true });
  fs.writeFileSync(path.join(nestedWork, 'portable-doc.json'), JSON.stringify({ references: 'refs.json' }));
  fs.writeFileSync(path.join(nestedWork, 'refs.json'), JSON.stringify([{ id: 'knuth1984', type: 'paragraph', text: 'Knuth 1984.' }]));
  fs.writeFileSync(path.join(nestedWork, 'docs', '0.json'), citeDocJson('Zero', 'knuth1984'));
  fs.writeFileSync(path.join(nestedWork, 'docs', 'zz-topic', 'late.json'), citeDocJson('Late', 'knuth1984'));
  fs.writeFileSync(path.join(nestedWork, 'docs', 'zz-topic', 'portable-doc.json'), JSON.stringify({ references: 'bad-refs.pd' }));
  fs.writeFileSync(path.join(nestedWork, 'docs', 'zz-topic', 'bad-refs.pd'), '{"unexpected":"field"}\n');

  const rNested = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out', '--cite', 'numeric'], { cwd: nestedWork, encoding: 'utf8' });
  assert.equal(rNested.status, 2, rNested.stderr);
  assert.equal(rNested.stdout, '');
  assert.match(rNested.stderr, /bad-refs\.pd: not read as the references doc: not a doc/);
  assert.equal(fs.existsSync(path.join(nestedWork, 'out')), false, 'must not write out/0.md when nested references is not a doc');
});

test('render of a folder resolves nested --wikilinks targets relative to each output page directory', () => {
  const work = path.join(tmp, 'p2-wikilinks-nested-rel');
  fs.mkdirSync(path.join(work, 'docs', 'guide'), { recursive: true });
  fs.mkdirSync(path.join(work, 'extra'), { recursive: true });
  const pageWith = (title, targets) => JSON.stringify({
    title,
    blocks: [{
      type: 'paragraph',
      content: targets.flatMap((t, i) => [
        ...(i > 0 ? [{ type: 'text', value: ' and ' }] : [{ type: 'text', value: 'See ' }]),
        { type: 'wikilink', target: t, children: [] },
      ]),
    }],
  });
  fs.writeFileSync(path.join(work, 'docs', 'index.json'), pageWith('Index', ['Setup', 'Glossary']));
  fs.writeFileSync(path.join(work, 'docs', 'guide', 'setup.json'), pageWith('Setup', ['Index']));
  fs.writeFileSync(path.join(work, 'extra', 'glossary.json'), doc('Glossary', 'Terms.'));

  // Run HTML twice with --wikilinks . to verify nested relative paths and repeat-run stability.
  for (const pass of ['first', 'second']) {
    const r = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out', '--format', 'html', '--wikilinks', '.'], { cwd: work, encoding: 'utf8' });
    assert.equal(r.status, 0, `${pass}: ${r.stderr}`);
    const indexHtml = fs.readFileSync(path.join(work, 'out', 'index.html'), 'utf8');
    const setupHtml = fs.readFileSync(path.join(work, 'out', 'guide', 'setup.html'), 'utf8');
    assert.match(indexHtml, /href="guide\/setup\.html"/, `${pass}: index must link to guide/setup.html`);
    assert.doesNotMatch(indexHtml, /href="docs\/guide\/setup\.html"/, `${pass}: index must not include docs/ prefix`);
    assert.match(indexHtml, /href="extra\/glossary\.html"/, `${pass}: corpus doc outside folder keeps relative path`);
    assert.match(setupHtml, /href="\.\.\/index\.html"/, `${pass}: nested guide/setup must link to ../index.html`);
    assert.doesNotMatch(setupHtml, /href="docs\/index\.html"/, `${pass}: nested guide/setup must not include docs/ prefix`);
  }

  // Markdown format resolves relative to each output page directory too.
  const md = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out-md', '--wikilinks', '.'], { cwd: work, encoding: 'utf8' });
  assert.equal(md.status, 0, md.stderr);
  const indexMd = fs.readFileSync(path.join(work, 'out-md', 'index.md'), 'utf8');
  const setupMd = fs.readFileSync(path.join(work, 'out-md', 'guide', 'setup.md'), 'utf8');
  assert.match(indexMd, /\[Setup\]\(guide\/setup\.md\)/);
  assert.doesNotMatch(indexMd, /docs\/guide\/setup\.md/);
  assert.match(setupMd, /\[Index\]\(\.\.\/index\.md\)/);
  assert.doesNotMatch(setupMd, /docs\/index\.md/);
});

test('render of a folder rebases nested --wikilinks to targets rendered separately (Markdown and HTML)', () => {
  const work = path.join(tmp, 'p2-wikilinks-separate-render');
  fs.mkdirSync(path.join(work, 'docs', 'guide'), { recursive: true });
  fs.mkdirSync(path.join(work, 'extra'), { recursive: true });
  const linkDoc = (title, target) => JSON.stringify({
    title,
    blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'See ' }, { type: 'wikilink', target, children: [] }, { type: 'text', value: '.' }] }],
  });
  fs.writeFileSync(path.join(work, 'docs', 'index.json'), linkDoc('Index', 'Glossary'));
  fs.writeFileSync(path.join(work, 'docs', 'guide', 'setup.json'), linkDoc('Setup', 'Glossary'));
  fs.writeFileSync(path.join(work, 'extra', 'glossary.json'), doc('Glossary', 'Terms.'));

  // Markdown: render extra -> out/extra, then docs -> out with --wikilinks .
  const extraMd = spawnSync(process.execPath, [bin, 'render', 'extra', '-o', 'out/extra'], { cwd: work, encoding: 'utf8' });
  assert.equal(extraMd.status, 0, extraMd.stderr);
  const docsMd = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out', '--wikilinks', '.'], { cwd: work, encoding: 'utf8' });
  assert.equal(docsMd.status, 0, docsMd.stderr);
  assert.match(fs.readFileSync(path.join(work, 'out', 'index.md'), 'utf8'), /\[Glossary\]\(extra\/glossary\.md\)/);
  assert.match(fs.readFileSync(path.join(work, 'out', 'guide', 'setup.md'), 'utf8'), /\[Glossary\]\(\.\.\/extra\/glossary\.md\)/);

  // HTML: render extra -> out-html/extra, then docs -> out-html with --wikilinks .
  const extraHtml = spawnSync(process.execPath, [bin, 'render', 'extra', '-o', 'out-html/extra', '--format', 'html'], { cwd: work, encoding: 'utf8' });
  assert.equal(extraHtml.status, 0, extraHtml.stderr);
  const docsHtml = spawnSync(process.execPath, [bin, 'render', 'docs', '-o', 'out-html', '--format', 'html', '--wikilinks', '.'], { cwd: work, encoding: 'utf8' });
  assert.equal(docsHtml.status, 0, docsHtml.stderr);
  assert.match(fs.readFileSync(path.join(work, 'out-html', 'index.html'), 'utf8'), /href="extra\/glossary\.html"/);
  assert.match(fs.readFileSync(path.join(work, 'out-html', 'guide', 'setup.html'), 'utf8'), /href="\.\.\/extra\/glossary\.html"/);
});
