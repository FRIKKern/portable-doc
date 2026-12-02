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

// Thirteen words in its plain text: the link's in-doc address is not written after its text, and the
// callout leads with its tone's label before its title (Info — Tides).
const doc = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour notes' },
    { type: 'paragraph', content: [{ type: 'text', value: 'Read the ' }, { type: 'link', href: '#tides', children: [{ type: 'text', value: 'tide table' }] }, { type: 'text', value: ' first.' }] },
    { type: 'callout', title: 'Tides', slots: { body: [{ type: 'paragraph', text: 'Boats leave at noon.' }] } },
  ],
};
const counts = { blocks: 4, types: { callout: 1, heading: 1, paragraph: 2 }, words: 13, headings: 1, links: 1, images: 0, minutes: 1 };

test('stats counts blocks by type, words and links', async () => {
  const text = await call(['stats'], JSON.stringify(doc));
  assert.equal(text.status, 0, text.stderr);
  assert.equal(text.stdout, '<stdin>: 4 blocks (callout 1, heading 1, paragraph 2), 13 words, 1 heading, 1 link, 0 images, 1 min read\n');

  const json = await call(['stats', '--json'], JSON.stringify(doc));
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), { file: '<stdin>', ...counts });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-'));
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(doc));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify([{ type: 'image', src: '/boat.png', alt: 'A boat' }]));
  const folder = await call(['stats', '--json', dir]);
  assert.equal(folder.status, 0, folder.stderr);
  const { docs, total } = JSON.parse(folder.stdout);
  assert.deepEqual(docs.map((d) => d.file), [path.join(dir, 'a.json'), path.join(dir, 'b.json')]);
  assert.deepEqual({ ...total, words: undefined, minutes: undefined }, { docs: 2, blocks: 5, types: { callout: 1, heading: 1, image: 1, paragraph: 2 }, words: undefined, headings: 1, links: 1, images: 1, minutes: undefined });

  const missing = await call(['stats', path.join(dir, 'missing.json')]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /missing\.json: no such file\n$/);
  assert.equal(missing.stdout, '');
  fs.rmSync(dir, { recursive: true });
});
