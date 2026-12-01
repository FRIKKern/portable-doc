import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const words = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });

test('lint --fix lowers a jumping heading and the one under it, naming both fixes on stderr', async () => {
  const doc = { blocks: [heading(1, 'Harbour'), heading(3, 'Tides'), heading(4, 'Spring tides'), heading(2, 'Weather')] };
  const r = await call(['lint', '--fix'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(
    JSON.parse(r.stdout).blocks.map((b) => b.level),
    [1, 2, 3, 2],
  );
  assert.equal(r.stderr, '<stdin>: fixed heading-jump at /blocks/1: h3 -> h2\n<stdin>: fixed heading-jump at /blocks/2: h4 -> h3\n');
});

test('lint --fix removes an empty paragraph inside a callout body, and leaves what needs words', async () => {
  const doc = {
    blocks: [
      { type: 'callout', title: 'Fuel', slots: { body: [words('The dock opens at six.'), { type: 'paragraph', content: [] }] } },
      { type: 'image', src: '/img/harbour.jpg' },
    ],
  };
  const r = await call(['lint', '--fix'], JSON.stringify(doc));
  assert.equal(r.status, 1);
  assert.deepEqual(JSON.parse(r.stdout).blocks[0].slots.body, [words('The dock opens at six.')]);
  assert.equal(
    r.stderr,
    '<stdin>: fixed empty-paragraph at /blocks/0/slots/body/1: removed\n<stdin>: image-alt at /blocks/1: the image has no alt text; say what it shows in alt\n',
  );

  const ignored = await call(['lint', '--fix', '--ignore', 'empty-paragraph,image-alt'], JSON.stringify(doc));
  assert.equal(ignored.status, 0, ignored.stderr);
  assert.equal(JSON.parse(ignored.stdout).blocks[0].slots.body.length, 2);
});

test('lint --fix --write rewrites the file, and a second lint exits 0', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-fix-'));
  const file = path.join(dir, 'notes.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [heading(2, 'Tides'), heading(4, 'Spring tides'), { type: 'paragraph', content: [] }] }));

  const fixed = await call(['lint', '--fix', '--write', file]);
  assert.equal(fixed.status, 0, fixed.stderr);
  assert.equal(fixed.stdout, '');
  assert.equal(fixed.stderr, `${file}: fixed heading-jump at /blocks/1: h4 -> h3\n${file}: fixed empty-paragraph at /blocks/2: removed\n`);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { blocks: [heading(2, 'Tides'), heading(3, 'Spring tides')] });

  const again = await call(['lint', file]);
  assert.equal(again.status, 0, again.stdout);
  assert.equal(again.stdout, '');

  const out = path.join(dir, 'out.json');
  const written = await call(['lint', '--fix', '-o', out, file]);
  assert.equal(written.status, 0, written.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), JSON.parse(fs.readFileSync(file, 'utf8')));
  fs.rmSync(dir, { recursive: true });
});

test('lint --fix refuses a lossy doc, --write on stdin, and -o or --write without --fix', async () => {
  const lossy = await call(['lint', '--fix'], '{"blocks": [], "blocks": []}');
  assert.equal(lossy.status, 2);
  assert.match(lossy.stderr, /left as it is, as a rewrite would change a value/);
  assert.equal(lossy.stdout, '');

  const stdin = await call(['lint', '--fix', '--write'], '{"blocks": []}');
  assert.equal(stdin.status, 2);
  assert.match(stdin.stderr, /--write rewrites files, so it needs files, not stdin/);

  const bare = await call(['lint', '--write', 'notes.json']);
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /go with --fix/);
});
