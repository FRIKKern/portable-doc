import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anchors } from './anchors.js';
import { outline } from './commands/outline.js';
import { main } from './index.js';
import { renderHtml } from './shared.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const blocks = [
  { type: 'heading', level: 2, text: 'Setup' },
  { type: 'h3', text: 'On a Mac' },
  { type: 'heading', level: 2, text: 'Setup' },
  { type: 'heading', level: 2, text: 'Straße & Ünï', id: 'own-anchor' },
  { type: 'heading', level: 2, text: 'Notes [draft]' },
];

test('outline --markdown prints a nested list of links to each heading anchor', async () => {
  const r = await call(['outline', '--markdown'], JSON.stringify({ blocks }));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    ['- [Setup](#setup)', '  - [On a Mac](#on-a-mac)', '- [Setup](#setup-2)', '- [Straße & Ünï](#own-anchor)', '- [Notes \\[draft\\]](#notes-draft)', ''].join('\n'),
  );
});

test('outline --markdown anchors are the ids render --heading-ids writes', async () => {
  const r = await renderHtml({ blocks }, { headingIds: true });
  assert.ok(r.html, r.missing);
  const rendered = [...r.html.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(rendered.length, blocks.length);
  assert.deepEqual(anchors(outline(blocks)), rendered);
});

test('outline --markdown of a doc without headings says so; with --json it is a usage error', async () => {
  const none = await call(['outline', '--markdown'], JSON.stringify([{ type: 'paragraph', text: 'Only words.' }]));
  assert.equal(none.status, 0);
  assert.equal(none.stdout, '<stdin>: no headings\n');
  const both = await call(['outline', '--json', '--markdown'], JSON.stringify({ blocks }));
  assert.equal(both.status, 2);
  assert.match(both.stderr, /--json or --markdown/);
});
