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

const harbour = {
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour notes' },
    { type: 'paragraph', text: 'Boats leave at noon.' },
    { type: 'callout', title: 'Fuel', slots: { body: [{ type: 'paragraph', text: 'The FUEL   dock opens at six.' }] } },
  ],
};
const visits = { blocks: [{ type: 'paragraph', text: 'Moorings are free on Sundays.' }] };

test('find lists the innermost block holding the words, once, with file and block path', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'find-'));
  fs.writeFileSync(path.join(dir, 'harbour.json'), JSON.stringify(harbour));
  fs.writeFileSync(path.join(dir, 'visits.json'), JSON.stringify(visits));
  const file = path.join(dir, 'harbour.json');

  const text = await call(['find', 'fuel dock', dir]);
  assert.equal(text.status, 0, text.stderr);
  assert.equal(text.stdout, `${file}  /blocks/2/slots/body/0  paragraph  The FUEL dock opens at six.  (under Harbour notes)\n`);

  const json = await call(['find', '--json', 'Fuel\n dock', dir]);
  assert.equal(json.status, 0, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout), [{ file, path: '/blocks/2/slots/body/0', type: 'paragraph', snippet: 'The FUEL dock opens at six.', under: 'Harbour notes' }]);

  const none = await call(['find', 'ferry', dir]);
  assert.equal(none.status, 1);
  assert.equal(none.stdout, '');
  const noneJson = await call(['find', 'ferry', '--json', dir]);
  assert.equal(noneJson.status, 1);
  assert.deepEqual(JSON.parse(noneJson.stdout), []);

  const missing = await call(['find', 'fuel', path.join(dir, 'missing.json')]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /missing\.json: no such file\n$/);
  fs.rmSync(dir, { recursive: true });
});

test('find cuts a long text around the words and needs words', async () => {
  const long = [{ type: 'paragraph', text: `${'a'.repeat(40)} tide table ${'b'.repeat(40)}` }];
  const r = await call(['find', '--json', 'TIDE table'], JSON.stringify(long));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [{ file: '<stdin>', path: '/blocks/0', type: 'paragraph', snippet: `…${'a'.repeat(29)} tide table ${'b'.repeat(29)}…`, under: null }]);

  const usage = await call(['find', '  '], JSON.stringify(long));
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /give the words to find/);
});
