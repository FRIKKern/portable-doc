// SPDX-License-Identifier: Apache-2.0
// --stdin-filename: check, lint, validate and format read the doc from stdin, as an editor or a
// pre-commit tool pipes an unsaved buffer, while portable-doc.json, relative links and every printed
// name follow the path given. The file at that path is never read or written.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { main } from './index.js';
import { MAX_DOC_BYTES } from './shared.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-stdin-filename-'));
const home = process.cwd();
// The doc on disk at docs/a.json is not a doc at all: a run that read it would fail.
const ON_DISK = 'not json, and never read\n';
before(() => {
  fs.mkdirSync(path.join(tmp, 'docs'));
  fs.writeFileSync(path.join(tmp, 'docs', 'portable-doc.json'), JSON.stringify({ lint: { ignore: ['image-alt'] } }));
  fs.writeFileSync(path.join(tmp, 'docs', 'other.json'), JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Other.' }] }));
  fs.writeFileSync(path.join(tmp, 'docs', 'a.json'), ON_DISK);
  process.chdir(tmp);
});
after(() => {
  process.chdir(home);
  fs.rmSync(tmp, { recursive: true, force: true });
});

const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });
const image = { type: 'image', src: 'https://example.com/harbour.png' };
const doc = (href) => JSON.stringify({ blocks: [image, linked('the other guide', href)] });

async function call(args, input, tty = false) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: tty, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('lint takes docs/portable-doc.json from --stdin-filename docs/a.json, and names that path', async () => {
  const kept = await call(['lint', '--stdin-filename', 'docs/a.json'], doc('./other.json'));
  assert.equal(kept.status, 0, kept.stderr);
  assert.equal(kept.stdout, '');
  // Without the config, image-alt is back, under the path given.
  const all = await call(['lint', '--stdin-filename', 'docs/a.json', '--no-config'], doc('./other.json'));
  assert.equal(all.status, 1, all.stderr);
  assert.match(all.stdout, /^docs\/a\.json: image-alt at \/blocks\/0: /);
});

test('check resolves ./other.json from docs/ and uses docs/portable-doc.json; a missing link is named under docs/a.json', async () => {
  const ok = await call(['check', '--stdin-filename', 'docs/a.json'], doc('./other.json'));
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.equal(ok.stdout, 'validate: 0 problems\nlint: 0 problems\nlinks: 0 problems\n');
  const gone = await call(['check', '--stdin-filename', 'docs/a.json'], doc('./gone.json'));
  assert.equal(gone.status, 1, gone.stderr);
  assert.match(gone.stdout, /^docs\/a\.json: links missing at \/blocks\/1: \.\/gone\.json is not there$/m);
  // From the working folder ./other.json is not there, so the path given is what links resolve from.
  const here = await call(['check', '--stdin-filename', 'a.json', '--skip', 'lint'], doc('./other.json'));
  assert.equal(here.status, 1, here.stderr);
  assert.match(here.stdout, /^a\.json: links missing at \/blocks\/1: /m);
});

test('validate names the doc on stdin by the path given, and the file on disk is never read', async () => {
  const r = await call(['validate', '--stdin-filename', 'docs/a.json'], doc('./other.json'));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'docs/a.json: ok\n');
  assert.equal(fs.readFileSync(path.join(tmp, 'docs', 'a.json'), 'utf8'), ON_DISK);
});

test('format prints the doc on stdin, --check names the path, and --write with stdin is a usage error', async () => {
  const text = doc('./other.json');
  const printed = await call(['format', '--stdin-filename', 'docs/a.json'], text);
  assert.equal(printed.status, 0, printed.stderr);
  assert.equal(printed.stdout, `${JSON.stringify(JSON.parse(text), null, 2)}\n`);
  const checked = await call(['format', '--check', '--stdin-filename', 'docs/a.json'], text);
  assert.equal(checked.status, 1, checked.stderr);
  assert.match(checked.stdout, /^docs\/a\.json: not formatted\n/);
  const written = await call(['format', '--write', '--stdin-filename', 'docs/a.json'], text);
  assert.equal(written.status, 2);
  assert.match(written.stderr, /--write cannot go with --stdin-filename/);
  assert.equal(fs.readFileSync(path.join(tmp, 'docs', 'a.json'), 'utf8'), ON_DISK);
});

test('a file beside --stdin-filename, check --fix, a terminal on stdin and a folder for the path are usage errors', async () => {
  for (const [args, words] of [
    [['lint', 'docs/other.json', '--stdin-filename', 'docs/a.json'], /give no file with it/],
    [['check', '--fix', '--stdin-filename', 'docs/a.json'], /--fix rewrites files/],
    [['lint', '--fix', '--write', '--stdin-filename', 'docs/a.json'], /--write cannot go with --stdin-filename/],
    [['validate', '--stdin-filename', 'docs'], /is a folder/],
  ]) {
    const r = await call(args, doc('./other.json'));
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, words, args.join(' '));
  }
  const tty = await call(['validate', '--stdin-filename', 'docs/a.json'], '', true);
  assert.equal(tty.status, 2);
  assert.match(tty.stderr, /needs a doc piped to stdin/);
});

test('a doc on stdin past the size limit is refused, naming the path', async () => {
  const r = await call(['validate', '--stdin-filename', 'docs/a.json'], `[${' '.repeat(MAX_DOC_BYTES)}]`);
  assert.equal(r.status, 2);
  assert.equal(r.stderr, 'docs/a.json: is over 32 MiB, the most a doc may be\n');
});
