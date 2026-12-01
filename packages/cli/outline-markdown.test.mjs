import assert from 'node:assert/strict';
import { test } from 'node:test';
import { markdownOutline } from './commands/outline.js';
import { main } from './index.js';
import { renderHtml } from './shared.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const doc = {
  blocks: [
    { type: 'heading', level: 1, text: 'Guide', id: 'start' },
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'h3', text: 'Über Ålesund, 2 days' },
    { type: 'paragraph', text: 'Pack light.' },
    { type: 'heading', level: 2, text: 'Setup' },
  ],
};

test('outline --markdown prints a nested list of links: own id, slug, -2 for a repeat', async () => {
  const r = await call(['outline', '--markdown'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, ['- [Guide](#start)', '  - [Setup](#setup)', '    - [Über Ålesund, 2 days](#über-ålesund-2-days)', '  - [Setup](#setup-2)', ''].join('\n'));
});

test('outline --markdown links the ids render --heading-ids writes', async () => {
  const r = await renderHtml(doc, { headingIds: true });
  assert.equal(r.missing, undefined, r.missing);
  const rendered = [...r.html.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1]);
  const linked = markdownOutline(doc.blocks).map((l) => /\(#(.*)\)$/.exec(l.trim())[1]);
  assert.deepEqual(linked, rendered);
});

test('outline --markdown indents from the top level present, escapes link text and leaves h4 to h6 unlinked', async () => {
  const blocks = [
    { type: 'heading', level: 2, text: 'Use [brackets] and *stars*' },
    { type: 'h4', text: 'Setup' },
    { type: 'heading', level: 3, text: 'Setup' },
  ];
  const r = await call(['outline', '--markdown'], JSON.stringify(blocks));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, ['- [Use \\[brackets\\] and \\*stars\\*](#use-brackets-and-stars)', '    - Setup', '  - [Setup](#setup)', ''].join('\n'));
});

test('outline --markdown without headings says so; with --json it is a usage error', async () => {
  const none = await call(['outline', '--markdown'], JSON.stringify([{ type: 'paragraph', text: 'Only words.' }]));
  assert.equal(none.status, 0);
  assert.equal(none.stdout, '<stdin>: no headings\n');
  const both = await call(['outline', '--json', '--markdown'], JSON.stringify(doc));
  assert.equal(both.status, 2);
  assert.match(both.stderr, /give --json or --markdown, not both/);
});
