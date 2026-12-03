import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { MAX_STDIN_BYTES } from './shared.js';

// check, lint, validate and format with --stdin-filename: the doc comes from stdin, while
// portable-doc.json, relative links and the names printed are the path's. The file on disk at
// that path is not a valid doc, so any read of it would show in the output.

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stdin-filename-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.mkdirSync(path.join(dir, '.git')); // the config search stops here
fs.mkdirSync(path.join(dir, 'docs'));
const site = 'https://a.example';
const link = (value, href) => ({ type: 'text', value, marks: [{ type: 'link', href }] });
fs.writeFileSync(path.join(dir, 'docs/portable-doc.json'), JSON.stringify({ lint: { ignore: ['bare-url'] } }));
fs.writeFileSync(path.join(dir, 'docs/other.json'), JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Other' }] }));
const onDisk = JSON.stringify({ blocks: [{ type: 'nope' }] });
fs.writeFileSync(path.join(dir, 'docs/a.json'), onDisk);

// On stdin: a bare URL (lint's bare-url, which docs/portable-doc.json turns off), a link to
// ./other.json (there, from docs/), a link to ./gone.json (missing) and an image with no alt text.
const doc = {
  blocks: [
    { type: 'paragraph', content: [link(site, site)] },
    { type: 'paragraph', content: [link('the other doc', './other.json'), { type: 'text', value: ' and ' }, link('a gone doc', './gone.json')] },
    { type: 'image', src: 'pic.png' },
  ],
};
const text = JSON.stringify(doc);

async function call(args, stdin = text) {
  const r = { stdout: '', stderr: '', max: [] };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async (max) => (r.max.push(max), stdin), stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const diskKept = () => assert.equal(fs.readFileSync(path.join(dir, 'docs/a.json'), 'utf8'), onDisk);

test('lint takes docs/portable-doc.json for a doc on stdin named docs/a.json, and names it so', async () => {
  const r = await call(['lint', '--stdin-filename', 'docs/a.json']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^docs\/a\.json: image-alt at /m);
  assert.doesNotMatch(r.stdout, /bare-url|<stdin>/);
  // Without the flag the config is the working folder's (none), so bare-url is flagged on <stdin>.
  const plain = await call(['lint', '-']);
  assert.match(plain.stdout, /^<stdin>: bare-url at /m);
  diskKept();
});

test('check resolves ./other.json from docs/ and names docs/a.json; the file on disk is not read', async () => {
  const r = await call(['check', '--stdin-filename', 'docs/a.json']);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /^docs\/a\.json: links missing at \/blocks\/1[^\n]*: \.\/gone\.json is not there$/m);
  assert.doesNotMatch(r.stdout, /other\.json is not there/);
  assert.match(r.stdout, /^docs\/a\.json: lint image-alt at /m);
  assert.doesNotMatch(r.stdout, /bare-url|validate unknown_block_type/);
  assert.match(r.stdout, /^validate: 0 problems$/m);
  // A SARIF report places the problem in the text read from stdin, under the path given.
  const sarif = JSON.parse((await call(['check', '--sarif', '--stdin-filename', 'docs/a.json'])).stdout);
  const gone = sarif.runs[0].results.find((x) => x.ruleId === 'links/missing');
  assert.equal(gone.locations[0].physicalLocation.artifactLocation.uri, 'docs/a.json');
  assert.ok(gone.locations[0].physicalLocation.region.startLine >= 1);
  // Without the flag check still refuses stdin.
  assert.equal((await call(['check', '-'])).status, 2);
  diskKept();
});

test('validate names the doc on stdin docs/a.json and reads stdin up to the cap', async () => {
  const r = await call(['validate', '--stdin-filename', 'docs/a.json']);
  assert.deepEqual([r.status, r.stdout], [0, 'docs/a.json: ok\n']);
  assert.deepEqual(r.max, [MAX_STDIN_BYTES]);
  const big = await call(['validate', '--stdin-filename', 'docs/a.json'], ' '.repeat(MAX_STDIN_BYTES + 1));
  assert.equal(big.status, 2);
  assert.match(big.stderr, /^docs\/a\.json: is over 32 MiB on stdin/m);
});

test('format prints the doc from stdin, names docs/a.json under --check, and refuses --write', async () => {
  const r = await call(['format', '--stdin-filename', 'docs/a.json']);
  assert.deepEqual([r.status, r.stdout], [0, `${JSON.stringify(doc, null, 2)}\n`]);
  const checked = await call(['format', '--check', '--stdin-filename', 'docs/a.json']);
  assert.equal(checked.status, 1);
  assert.match(checked.stdout, /^docs\/a\.json: not formatted$/m);
  const write = await call(['format', '--write', '--stdin-filename', 'docs/a.json']);
  assert.equal(write.status, 2);
  assert.match(write.stderr, /--write cannot go with --stdin-filename/);
  diskKept();
});

test('--stdin-filename with a file, or with check --fix, is a usage error', async () => {
  for (const args of [['lint', 'docs/other.json', '--stdin-filename', 'docs/a.json'], ['check', '--fix', '--stdin-filename', 'docs/a.json']]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /stdin-filename/);
  }
  diskKept();
});
