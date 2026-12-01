import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from '@portable-doc/cli';
import { commentFor } from '../examples/review-comment/src/comment.mjs';

// The review comment example over two folders, run against the workspace CLI so the example cannot
// rot. Each doc's change list must be the very lines `portable-doc diff --markdown` prints for it.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'review-comment-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const write = (dir, name, blocks) => {
  fs.mkdirSync(path.join(tmp, dir), { recursive: true });
  fs.writeFileSync(path.join(tmp, dir, name), JSON.stringify({ blocks }, null, 2));
};
const p = (id, text) => ({ id, type: 'paragraph', text });

async function diffLines(a, b) {
  let stdout = '';
  const io = { stdout: (t) => void (stdout += t), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  assert.equal(await main(['diff', '--markdown', a, b], io), 1);
  return stdout.trimEnd().split('\n').slice(2);
}

test('a changed doc gets its diff --markdown lines, an added doc is listed, an unchanged one is left out', async () => {
  write('base', 'guide.json', [p('p1', 'Pay the fee now.')]);
  write('head', 'guide.json', [p('p1', 'Pay the fee today.'), p('p2', 'New.')]);
  write('base', 'same.json', [p('s', 'Stays put.')]);
  write('head', 'same.json', [p('s', 'Stays put.')]);
  write('head', 'notes.json', [p('n', 'Fresh.')]);
  const [base, head] = [path.join(tmp, 'base'), path.join(tmp, 'head')];
  const comment = await commentFor(base, head);
  const changes = await diffLines(path.join(base, 'guide.json'), path.join(head, 'guide.json'));
  assert.ok(changes.length >= 2, changes.join('\n'));
  for (const line of changes) assert.ok(comment.includes(`${line}\n`), `missing ${line}\n${comment}`);
  assert.ok(comment.includes('### guide\\.json\n\n1 added, 0 removed, 0 moved, 1 changed\n'), comment);
  assert.ok(comment.includes('### notes\\.json\n\nadded\n'), comment);
  assert.doesNotMatch(comment, /same/);
  assert.doesNotMatch(comment, new RegExp(tmp.replace(/[^\w]/g, '.')));
  assert.ok(comment.endsWith('\n\n2 docs changed\n'), comment);
});

test('a doc only in the base is removed; two equal folders give "No doc changed."', async () => {
  write('old', 'gone.json', [p('g', 'Bye.')]);
  fs.mkdirSync(path.join(tmp, 'empty'));
  assert.equal(await commentFor(path.join(tmp, 'old'), path.join(tmp, 'empty')), '### gone\\.json\n\nremoved\n\n1 doc changed\n');
  write('a', 'x.json', [p('x', 'Same.')]);
  write('b', 'x.json', [p('x', 'Same.')]);
  assert.equal(await commentFor(path.join(tmp, 'a'), path.join(tmp, 'b')), 'No doc changed.\n');
});
