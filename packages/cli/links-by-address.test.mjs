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

const linked = (href, value) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });

const harbour = { blocks: [linked('https://a.example', 'A'), linked('./b.json', 'B'), linked('https://a.example#part', 'A part')] };
const tides = { blocks: [{ type: 'paragraph', text: 'Tides.' }, linked('https://a.example', 'A again')] };

test('links --by-address lists each address once, most used first, with its count and files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-by-address-'));
  fs.writeFileSync(path.join(dir, 'harbour.json'), JSON.stringify(harbour));
  fs.writeFileSync(path.join(dir, 'tides.json'), JSON.stringify(tides));
  const [h, t] = [path.join(dir, 'harbour.json'), path.join(dir, 'tides.json')];

  const text = await call(['links', '--by-address', dir]);
  assert.equal(text.status, 0, text.stderr);
  assert.equal(text.stdout, [`2  https://a.example  ${h}, ${t}\n`, `1  ./b.json  ${h}\n`, `1  https://a.example#part  ${h}\n`].join(''));

  const json = await call(['links', '--by-address', '--json', dir]);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), [
    { href: 'https://a.example', count: 2, places: [{ file: h, path: '/blocks/0' }, { file: t, path: '/blocks/1' }] },
    { href: './b.json', count: 1, places: [{ file: h, path: '/blocks/1' }] },
    { href: 'https://a.example#part', count: 1, places: [{ file: h, path: '/blocks/2' }] },
  ]);

  const checked = await call(['links', '--by-address', '--check', dir]);
  assert.equal(checked.status, 2);
  assert.match(checked.stderr, /--by-address and --check cannot be used together/);
  fs.rmSync(dir, { recursive: true });
});

test('links --by-address on one doc from stdin, and a doc without links', async () => {
  const one = await call(['links', '--by-address'], JSON.stringify(tides));
  assert.equal(one.status, 0, one.stderr);
  assert.equal(one.stdout, '1  https://a.example  <stdin>\n');

  const none = await call(['links', '--by-address'], JSON.stringify({ blocks: [] }));
  assert.equal(none.status, 0, none.stderr);
  assert.equal(none.stdout, 'no links\n');
});
