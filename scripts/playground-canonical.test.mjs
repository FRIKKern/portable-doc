// The playground's Type and id first button: canonicalIn lays the JSON out as `format --canonical` does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from '../packages/cli/index.js';
import { canonicalIn } from './playground/canonical.js';

// Keys written in any order: blocks with text before type and id, a section holding two more.
const doc = {
  blocks: [
    { text: 'Tides.', type: 'paragraph', id: 'p1' },
    {
      blocks: [
        { text: 'Boats.', id: 'p2', type: 'paragraph' },
        { type: 'paragraph', id: 'p3', text: 'Moorings.' },
      ],
      title: 'Harbour',
      type: 'section',
      id: 's1',
    },
  ],
  meta: { lang: 'en' },
  title: 'Guide',
};

async function formatCanonical(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-playground-canonical-'));
  const file = path.join(dir, 'guide.json');
  fs.writeFileSync(file, text);
  const out = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const status = await main(['format', '--write', '--canonical', file], io);
  assert.deepEqual([status, out.stderr], [0, '']);
  const laid = fs.readFileSync(file, 'utf8');
  fs.rmSync(dir, { recursive: true, force: true });
  return laid;
}

test('canonicalIn equals format --canonical and counts the blocks whose keys moved', async () => {
  const text = JSON.stringify(doc);
  const laid = canonicalIn(text);
  assert.equal(laid.text, await formatCanonical(text));
  assert.equal(laid.moved, 3, 'p1, p2 and s1 moved; p3 had type and id first');
  assert.equal(laid.envelope, true);
  assert.deepEqual(JSON.parse(laid.text), doc, 'values never change');
  assert.deepEqual(Object.keys(JSON.parse(laid.text).blocks[1]), ['type', 'id', 'blocks', 'title']);
});

test('canonicalIn on a canonical doc moves nothing', () => {
  const laid = canonicalIn(canonicalIn(JSON.stringify(doc)).text);
  assert.deepEqual([laid.moved, laid.envelope], [0, false]);
  assert.deepEqual(canonicalIn('[{"type":"paragraph","id":"p1","text":"Hi"}]'), { text: `${JSON.stringify([{ type: 'paragraph', id: 'p1', text: 'Hi' }], null, 2)}\n`, moved: 0, envelope: false });
});

test('canonicalIn on broken JSON says where', () => {
  assert.match(canonicalIn('{"blocks": [').error, /^the JSON does not parse \(line 1, column 13: /);
});
