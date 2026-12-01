// The playground's Links pane tags a #link no heading anchor or block id in the doc answers to,
// the same dead jumps `portable-doc links --check` names for that doc.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from '../packages/cli/index.js';
import { linksOf } from './playground/links.js';

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const words = (value, id) => ({ type: 'paragraph', ...(id ? { id } : {}), content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });

/** What `links --check` reports missing for `blocks`, read from a file in a temp folder: the addresses. */
async function missing(blocks) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-links-dead-'));
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, JSON.stringify({ blocks }));
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: (t) => void (out += t), readStdin: async () => '', stdinIsTTY: false };
  await main(['links', '--check', file], io);
  fs.rmSync(dir, { recursive: true });
  return out.split('\n').flatMap((l) => (l.startsWith(`${file}: missing `) ? [l.slice(`${file}: missing `.length).split(' at ')[0]] : []));
}

test('only the #name with no heading or block id is dead, as links --check finds it', async () => {
  const blocks = [heading('Setup'), words('Start here.', 'intro'), linked('#setup'), linked('#intro'), linked('#gone'), linked('https://x')];
  const { list } = linksOf({ blocks });
  assert.deepEqual(list.map((l) => [l.href, l.dead]), [['#setup', false], ['#intro', false], ['#gone', true], ['https://x', false]]);
  assert.deepEqual(list.filter((l) => l.dead).map((l) => l.href), await missing(blocks));
  assert.deepEqual(await missing(blocks), ['#gone']);
});

test("a repeated heading's -2 anchor is a target; a third is not", async () => {
  const blocks = [heading('Setup'), heading('Setup'), linked('#setup-2'), linked('#setup-3')];
  const { list } = linksOf(blocks);
  assert.deepEqual(list.map((l) => [l.href, l.dead, l.path]), [['#setup-2', false, '/2'], ['#setup-3', true, '/3']]);
  assert.deepEqual(list.filter((l) => l.dead).map((l) => l.href), await missing(blocks));
});
