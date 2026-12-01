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
    {
      type: 'paragraph',
      content: [
        { type: 'text', value: 'See the ' },
        { type: 'text', value: 'old page', marks: [{ type: 'link', href: './old.json' }] },
        { type: 'text', value: ' and ' },
        { type: 'text', value: 'another', marks: [{ type: 'link', href: './other.json' }] },
      ],
    },
    {
      type: 'card',
      slots: {
        body: [{ type: 'paragraph', content: [{ type: 'text', value: 'Card body.' }] }],
        action: [{ type: 'action', href: './old.json#part', label: 'Open it' }],
      },
    },
  ],
};
const other = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Elsewhere', marks: [{ type: 'link', href: './old.json.bak' }] }] }] };

test('relink lists each place across a folder, exits 1, and --write rewrites them keeping the fragment', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relink-'));
  try {
    const [a, b] = [path.join(dir, 'a.json'), path.join(dir, 'b.json')];
    fs.writeFileSync(a, JSON.stringify(linking));
    fs.writeFileSync(b, JSON.stringify(other));
    const before = fs.readFileSync(b, 'utf8');

    const dry = await call(['relink', './old.json', './new.json', dir]);
    assert.equal(dry.status, 1, dry.stderr);
    assert.equal(dry.stdout, `${a}: /blocks/0: ./old.json -> ./new.json\n${a}: /blocks/1/slots/action/0: ./old.json#part -> ./new.json#part\n`);
    assert.deepEqual(JSON.parse(fs.readFileSync(a, 'utf8')), linking);

    const r = await call(['relink', './old.json', './new.json', dir, '--write']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `${a}: relinked 2\n`);
    const text = fs.readFileSync(a, 'utf8');
    assert.equal(text, `${JSON.stringify(JSON.parse(text), null, 2)}\n`);
    const written = JSON.parse(text);
    assert.equal(written.blocks[0].content[1].marks[0].href, './new.json');
    assert.equal(written.blocks[0].content[3].marks[0].href, './other.json');
    assert.equal(written.blocks[1].slots.action[0].href, './new.json#part');
    assert.equal(fs.readFileSync(b, 'utf8'), before);

    const again = await call(['relink', './old.json', './new.json', dir]);
    assert.equal(again.status, 0);
    assert.equal(again.stdout, 'no address is ./old.json\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('relink needs both addresses, and --write needs files', async () => {
  assert.equal((await call(['relink', './old.json'], '[]')).status, 2);
  assert.equal((await call(['relink', './old.json', './new.json', '--write'], '[]')).status, 2);
});
