// The playground's Links pane tags a #link whose name no heading anchor or block id in the doc answers
// ('no target'), as `portable-doc links --check` reports it missing.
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

const blocks = [
  heading('Setup'),
  words('Start here.', 'intro'),
  heading('Setup'),
  linked('#setup'),
  linked('#intro'),
  linked('#gone'),
  linked('https://x'),
  linked('#setup-2'),
];

/** The #names `links --check` reports missing for `doc`, run through the CLI on a file in a temp folder. */
async function missing(doc) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playground-links-dead-'));
  const file = path.join(dir, 'doc.json');
  fs.writeFileSync(file, JSON.stringify(doc));
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: (t) => void (out += t), readStdin: async () => '', stdinIsTTY: false };
  try {
    await main(['links', '--check', file], io);
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
  return [...out.matchAll(/: missing (\S+) at /g)].map((m) => m[1]);
}

test('linksOf marks only #gone dead: a heading anchor, a block id, a repeat heading -2 anchor and a URL are not', () => {
  const { list } = linksOf({ blocks });
  assert.deepEqual(list.map((l) => [l.href, l.dead]), [
    ['#setup', false],
    ['#intro', false],
    ['#gone', true],
    ['https://x', false],
    ['#setup-2', false],
  ]);
  assert.deepEqual(linksOf(blocks).list.map((l) => l.dead), [false, false, true, false, false], 'a bare blocks array too');
});

test('the dead links are the ones links --check reports missing for the same doc', async () => {
  const dead = linksOf({ blocks }).list.filter((l) => l.dead).map((l) => l.href);
  assert.deepEqual(dead, ['#gone']);
  assert.deepEqual(await missing({ blocks }), dead);
});
