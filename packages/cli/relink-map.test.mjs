import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href }] }] });
const first = { blocks: [link('./a.json'), link('./c.json')] };
const second = { blocks: [link('./b.json#x'), { type: 'image', src: './a.json', alt: 'A' }] };

test('relink --map moves every pair in one run, names an unused pair, and refuses a line without two words', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relink-map-'));
  try {
    const [one, two, map] = [path.join(dir, 'one.json'), path.join(dir, 'two.json'), path.join(dir, 'moves.txt')];
    fs.writeFileSync(one, JSON.stringify(first));
    fs.writeFileSync(two, JSON.stringify(second));
    // The new addresses are there, b2's #x too, so stderr names only the unused pairs.
    fs.writeFileSync(path.join(dir, 'a2.json'), JSON.stringify({ blocks: [] }));
    fs.writeFileSync(path.join(dir, 'b2.json'), JSON.stringify({ blocks: [{ type: 'paragraph', id: 'x', content: [] }] }));
    // ./a.json -> ./a2.json comes first, so the a2 -> a3 pair after it never moves an address twice.
    fs.writeFileSync(map, '# old new\n./a.json ./a2.json\n\n./b.json\t./b2.json\n./a2.json ./a3.json\n./gone.json ./here.json\n');

    const dry = await call(['relink', '--map', map, one, two]);
    assert.equal(dry.status, 1, dry.stderr);
    assert.equal(
      dry.stdout,
      `${one}: /blocks/0: ./a.json -> ./a2.json\n${two}: /blocks/0: ./b.json#x -> ./b2.json#x\n${two}: /blocks/1: ./a.json -> ./a2.json\n`,
    );
    assert.equal(dry.stderr, `${map}:5: nothing links to ./a2.json\n${map}:6: nothing links to ./gone.json\n`);
    assert.deepEqual(JSON.parse(fs.readFileSync(one, 'utf8')), first);

    const r = await call(['relink', '--map', map, dir, '--write']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `${one}: relinked 1\n${two}: relinked 2\n`);
    assert.deepEqual(JSON.parse(fs.readFileSync(one, 'utf8')), { blocks: [link('./a2.json'), link('./c.json')] });
    assert.deepEqual(JSON.parse(fs.readFileSync(two, 'utf8')), { blocks: [link('./b2.json#x'), { type: 'image', src: './a2.json', alt: 'A' }] });

    fs.writeFileSync(map, './a.json ./a2.json\n./lonely.json\n');
    const bad = await call(['relink', '--map', map, one]);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, new RegExp(`moves\\.txt:2: give an old address and a new one, separated by spaces or a tab, not one word`));

    fs.writeFileSync(map, './a.json ./a2.json ./a3.json\n');
    const three = await call(['relink', '--map', map, one]);
    assert.equal(three.status, 2);
    assert.match(three.stderr, /moves\.txt:1: .*not 3 words/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('relink --map --prefix takes every pair as a prefix pair and refuses a line that is not one', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relink-map-prefix-'));
  try {
    const [doc, map] = [path.join(dir, 'doc.json'), path.join(dir, 'moves.txt')];
    fs.writeFileSync(doc, JSON.stringify({ blocks: [link('https://old.example/docs/a#x'), link('/guides/b')] }));
    fs.writeFileSync(map, 'https://old.example/docs/ https://docs.example/\n/guides/ /help/\n');
    const r = await call(['relink', '--map', map, '--prefix', doc]);
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stdout, `${doc}: /blocks/0: https://old.example/docs/a#x -> https://docs.example/a#x\n${doc}: /blocks/1: /guides/b -> /help/b\n`);
    assert.equal(r.stderr, '');

    fs.writeFileSync(map, '/guides /help/\n');
    const bad = await call(['relink', '--map', map, '--prefix', doc]);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /moves\.txt:1: with --prefix, each prefix ends with \//);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
