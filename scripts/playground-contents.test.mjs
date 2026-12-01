// The playground Outline's Copy contents: contentsOf gives the same Markdown table of contents as
// `portable-doc outline --markdown`, anchors and all.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from '../packages/cli/index.js';
import { contentsOf } from './playground/contents.js';
import { headingsOf } from './playground/outline.js';

const STARTER = fileURLToPath(new URL('./playground/starter.json', import.meta.url));

async function outlineMarkdown(file) {
  const out = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const status = await main(['outline', '--markdown', file], io);
  assert.deepEqual([status, out.stderr], [0, '']);
  return out.stdout;
}

test('contentsOf the starter doc equals outline --markdown', async () => {
  const headings = headingsOf(JSON.parse(fs.readFileSync(STARTER, 'utf8')));
  assert.ok(headings.length > 1, 'the starter doc has headings to list');
  const contents = contentsOf(headings);
  assert.equal(contents, await outlineMarkdown(STARTER));
  assert.match(contents, /^- \[Hello, PortableDoc\]\(#intro\)\n/, "a heading's own id is its anchor");
});

test('contentsOf gives same-text headings -2, nests by level, and gives nothing for no headings', () => {
  const doc = {
    blocks: [
      { type: 'heading', level: 1, text: 'Harbour' },
      { type: 'section', blocks: [{ type: 'h2', text: 'Tides' }, { type: 'h2', id: 'fuel-dock', text: 'Fuel' }] },
      { type: 'h2', text: 'Tides' },
    ],
  };
  assert.equal(contentsOf(headingsOf(doc)), '- [Harbour](#harbour)\n  - [Tides](#tides)\n  - [Fuel](#fuel-dock)\n  - [Tides](#tides-2)\n');
  assert.equal(contentsOf(headingsOf({ blocks: [{ type: 'paragraph', text: 'Only words.' }] })), '');
  assert.equal(contentsOf([]), '');
});
