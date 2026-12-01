import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slug } from './anchors.js';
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
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'paragraph', text: 'Fill the tank before the tide turns.' },
    { type: 'heading', level: 3, text: 'Ropes & Knots' },
    { type: 'heading', level: 2, text: 'Setup' },
    { type: 'heading', level: 2, text: 'Harbour map', id: 'map' },
    { type: 'heading', level: 3, text: 'Ålesund kai 3' },
  ],
};

test('outline --markdown prints a nested link list: slugs, -2 for a repeat, own ids', async () => {
  const r = await call(['outline', '--markdown'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    ['- [Setup](#setup)', '  - [Ropes & Knots](#ropes-knots)', '- [Setup](#setup-2)', '- [Harbour map](#map)', '  - [Ålesund kai 3](#ålesund-kai-3)', ''].join('\n'),
  );
});

test('outline --markdown escapes brackets in link text; --json with --markdown is a usage error', async () => {
  const r = await call(['outline', '--markdown'], JSON.stringify([{ type: 'h1', text: 'Tides [draft]' }]));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '- [Tides \\[draft\\]](#tides-draft)\n');
  assert.equal(slug('  Ropes & Knots!  '), 'ropes-knots');
  const both = await call(['outline', '--json', '--markdown'], JSON.stringify(doc));
  assert.equal(both.status, 2);
});

test('outline --markdown anchors equal the ids render writes with headingIds', async () => {
  const r = await call(['outline', '--markdown'], JSON.stringify(doc));
  const links = [...r.stdout.matchAll(/\]\(#([^)]*)\)/g)].map((m) => m[1]);
  const rendered = await renderHtml(doc, { headingIds: true });
  assert.equal(rendered.missing, undefined, rendered.missing);
  const ids = [...rendered.html.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(links.length, 5);
  assert.deepEqual(links, ids);
});
