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

const NOT_A_DOC = 'not a doc: a blocks array or { "blocks": [...] }';

test('find, outline, words and relink exit 2 naming a file that is not a doc, and still list the real doc', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'not-a-doc-readers-'));
  const doc = path.join(dir, 'doc.json');
  const pkg = path.join(dir, 'pkg.json');
  const link = { type: 'text', value: 'the tide table', marks: [{ type: 'link', href: './a.json' }] };
  fs.writeFileSync(doc, JSON.stringify({ blocks: [{ type: 'heading', level: 1, text: 'Harbour' }, { type: 'paragraph', content: [{ type: 'text', value: 'See ' }, link] }] }));
  fs.writeFileSync(pkg, JSON.stringify({ name: 'pkg' }));
  const named = `${pkg}: ${NOT_A_DOC}\n`;

  const find = await call(['find', 'tide', dir]);
  assert.equal(find.status, 2);
  assert.equal(find.stderr, named);
  assert.ok(find.stdout.startsWith(`${doc}  /blocks/1  paragraph  `), find.stdout);

  const outlineFile = await call(['outline', pkg]);
  assert.equal(outlineFile.status, 2);
  assert.equal(outlineFile.stdout, '');
  assert.equal(outlineFile.stderr, named);

  const outlineFolder = await call(['outline', dir]);
  assert.equal(outlineFolder.status, 2);
  assert.equal(outlineFolder.stderr, named);
  assert.equal(outlineFolder.stdout, `${doc}:\n  h1 Harbour  /blocks/0\n`);

  const words = await call(['words', dir]);
  assert.equal(words.status, 2);
  assert.equal(words.stderr, named);
  assert.match(words.stdout, /^1 {2}harbour {2}/m);
  assert.ok(!words.stdout.includes('pkg'), words.stdout);

  const relink = await call(['relink', './a.json', './b.json', dir]);
  assert.equal(relink.status, 2);
  assert.ok(relink.stderr.includes(named), relink.stderr);
  assert.equal(relink.stdout, `${doc}: /blocks/1: ./a.json -> ./b.json\n`);

  // The real doc alone exits as before.
  assert.equal((await call(['find', 'tide', doc])).status, 0);
  assert.equal((await call(['outline', doc])).status, 0);
  assert.equal((await call(['words', doc])).status, 0);
  const alone = await call(['relink', './a.json', './b.json', doc]);
  assert.equal(alone.status, 1);
  assert.ok(!alone.stderr.includes('not a doc'), alone.stderr);
  fs.rmSync(dir, { recursive: true });
});
