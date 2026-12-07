import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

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
