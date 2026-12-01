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

const linking = {
  blocks: [
    { type: 'paragraph', content: [{ type: 'text', value: 'Read part A', marks: [{ type: 'link', href: 'https://old.example/docs/a#x' }] }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'Old notes', marks: [{ type: 'link', href: 'https://old.example/docs-old/c' }] }] },
  ],
};
const picture = { blocks: [{ type: 'image', src: 'https://old.example/docs/img/b.png', alt: 'A boat' }] };

test('relink --prefix moves every address under the old prefix, keeping the rest, and leaves look-alikes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relink-prefix-'));
  try {
    const [a, b] = [path.join(dir, 'a.json'), path.join(dir, 'b.json')];
    fs.writeFileSync(a, JSON.stringify(linking));
    fs.writeFileSync(b, JSON.stringify(picture));

    const dry = await call(['relink', '--prefix', 'https://old.example/docs/', 'https://docs.example/', dir]);
    assert.equal(dry.status, 1, dry.stderr);
    assert.equal(
      dry.stdout,
      `${a}: /blocks/0: https://old.example/docs/a#x -> https://docs.example/a#x\n${b}: /blocks/0: https://old.example/docs/img/b.png -> https://docs.example/img/b.png\n`,
    );
    assert.deepEqual(JSON.parse(fs.readFileSync(a, 'utf8')), linking);

    const r = await call(['relink', '--prefix', 'https://old.example/docs/', 'https://docs.example/', dir, '--write']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `${a}: relinked 1\n${b}: relinked 1\n`);
    const doc = JSON.parse(fs.readFileSync(a, 'utf8'));
    assert.equal(doc.blocks[0].content[0].marks[0].href, 'https://docs.example/a#x');
    assert.equal(doc.blocks[1].content[0].marks[0].href, 'https://old.example/docs-old/c');
    assert.equal(JSON.parse(fs.readFileSync(b, 'utf8')).blocks[0].src, 'https://docs.example/img/b.png');

    const again = await call(['relink', '--prefix', 'https://old.example/docs/', 'https://docs.example/', dir]);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(again.stdout, 'no address starts with https://old.example/docs/\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('relink --prefix takes a whole scheme and host, and refuses a prefix that could match a look-alike', async () => {
  const doc = JSON.stringify({ blocks: [{ type: 'image', src: 'https://old.example/img/b.png?w=2' }, { type: 'image', src: 'https://old.example.org/c.png' }] });
  const site = await call(['relink', '--prefix', 'https://old.example', 'https://docs.example'], doc);
  assert.equal(site.status, 1, site.stderr);
  assert.equal(site.stdout, '<stdin>: /blocks/0: https://old.example/img/b.png?w=2 -> https://docs.example/img/b.png?w=2\n');

  const bare = await call(['relink', '--prefix', '/docs', '/guides/'], doc);
  assert.equal(bare.status, 2);
  assert.match(bare.stderr, /each prefix ends with \/ or is a whole scheme and host/);

  const exact = await call(['relink', 'https://old.example/img/b.png?w=2', 'https://docs.example/b.png'], doc);
  assert.equal(exact.status, 1, exact.stderr);
  assert.equal(exact.stdout, '<stdin>: /blocks/0: https://old.example/img/b.png?w=2 -> https://docs.example/b.png\n');
});
