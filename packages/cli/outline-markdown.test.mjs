import assert from 'node:assert/strict';
import { test } from 'node:test';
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
    { type: 'heading', level: 1, text: 'Guide' },
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'section', blocks: [{ type: 'paragraph', text: 'Before you start.' }, { type: 'h3', text: 'On a Mac' }] },
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'heading', level: 2, id: 'faq', text: 'Questions & answers' },
  ],
};

test('outline --markdown prints a nested list of links: repeats get -2, an own id is kept', async () => {
  const r = await call(['outline', '--markdown'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    ['- [Guide](#guide)', '  - [Setup](#setup)', '    - [On a Mac](#on-a-mac)', '  - [Setup](#setup-2)', '  - [Questions & answers](#faq)', ''].join('\n'),
  );
});

test('outline --markdown indents from the top level present', async () => {
  const r = await call(['outline', '--markdown'], JSON.stringify([{ type: 'h2', text: 'Æble [2]' }, { type: 'h3', text: 'Øl' }]));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '- [Æble \\[2\\]](#æble-2)\n  - [Øl](#øl)\n');
});

test('outline --markdown anchors are the ids render --heading-ids writes', async () => {
  const r = await call(['outline', '--markdown'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  const anchors = [...r.stdout.matchAll(/\]\(#([^)]*)\)$/gm)].map((m) => m[1]);
  const rendered = await renderHtml(doc, { headingIds: true });
  assert.equal(rendered.missing, undefined, rendered.missing);
  const ids = [...rendered.html.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(anchors, ['guide', 'setup', 'on-a-mac', 'setup-2', 'faq']);
  assert.deepEqual(anchors, ids);
});

test('outline --markdown with --json is a usage error; a doc without headings says so', async () => {
  const both = await call(['outline', '--markdown', '--json'], JSON.stringify(doc));
  assert.equal(both.status, 2);
  const none = await call(['outline', '--markdown'], JSON.stringify([{ type: 'paragraph', text: 'Only words.' }]));
  assert.equal(none.status, 0);
  assert.equal(none.stdout, '<stdin>: no headings\n');
});
