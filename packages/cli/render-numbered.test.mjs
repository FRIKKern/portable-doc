// SPDX-License-Identifier: Apache-2.0
// render --numbered: section numbers before headings in every format, as toc --numbered counts them, anchors unchanged.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';

const text = (value) => [{ type: 'text', value }];
const h = (level, words) => ({ type: 'heading', level, text: words });
const DOC = {
  title: 'Guide',
  blocks: [
    h(1, 'Start'),
    h(2, 'Install'),
    { type: 'paragraph', content: [{ type: 'text', value: 'See install', marks: [{ type: 'link', href: '#install' }] }] },
    h(2, 'Configure'),
    { type: 'callout', tone: 'info', content: text('Note'), slots: { body: [h(3, 'Inside')] } },
    h(1, 'Use'),
    { type: 'heading', level: 2, content: text('Run') },
    h(2, 'Stop'),
  ],
};
const WANT = ['1 Start', '1.1 Install', '1.2 Configure', '2 Use', '2.1 Run', '2.2 Stop'];

async function run(args, doc = DOC) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => JSON.stringify(doc), stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const headings = (md) => md.split('\n').filter((l) => /^#+ /.test(l)).map((l) => l.replace(/^#+ /, ''));

test('markdown and text get 1, 1.1, 1.2, 2, 2.1, 2.2 before the headings, the numbers toc --numbered gives', async () => {
  const md = await run(['render', '-', '--numbered']);
  assert.equal(md.status, 0, md.stderr);
  assert.deepEqual(headings(md.stdout), WANT);
  assert.ok(md.stdout.includes('### Inside'), 'a heading in a callout gets no number');
  const plain = await run(['render', '-', '--format', 'text', '--numbered']);
  assert.equal(plain.status, 0, plain.stderr);
  for (const line of WANT) assert.match(plain.stdout, new RegExp(`^${line.replace(/\./g, '\\.')}$`, 'm'));
  // toc --numbered's own numbers, read off its rendered contents list, are the same.
  const toc = await run(['toc', '-', '--numbered']);
  const listed = await run(['render', '-', '--format', 'text'], JSON.parse(toc.stdout));
  const nums = [...listed.stdout.matchAll(/^\s*- ([0-9.]+)\. /gm)].map((m) => m[1]);
  assert.deepEqual(nums.slice(0, 6), WANT.map((w) => w.split(' ')[0]));
});

test('a toc block in the doc is numbered to match, and the doc given is not changed', async () => {
  const doc = JSON.parse((await run(['toc', '-', '--numbered'])).stdout);
  const before = JSON.stringify(doc);
  const md = await run(['render', '-', '--numbered'], doc);
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /- \[1\.1 Install\]\(#install\)/);
  assert.match(md.stdout, /- \[2\.2 Stop\]\(#stop\)/);
  assert.doesNotMatch(md.stdout, /1\.1\. /, 'the block\'s own numbers are replaced, not doubled');
  assert.equal(JSON.stringify(doc), before);
});

test('html puts each number in a span, and the anchors stay as they were', async () => {
  const plain = await run(['render', '-', '--format', 'html', '--heading-ids']);
  if (/react:build|npm ci/.test(plain.stderr)) return;
  const html = await run(['render', '-', '--format', 'html', '--heading-ids', '--numbered']);
  assert.equal(html.status, 0, html.stderr);
  assert.match(html.stdout, /<h2 id="install"><span class="bp-section-number">1\.1<\/span> Install<\/h2>/);
  assert.match(html.stdout, /<span class="bp-section-number">2\.1<\/span> Run/);
  assert.match(html.stdout, /href="#install"/);
  const ids = (s) => [...s.matchAll(/<h[1-6] id="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(ids(html.stdout), ids(plain.stdout));
  assert.ok(ids(html.stdout).includes('install'));
});

test('latex and typst number with their own counters, not words', async () => {
  const latex = await run(['render', '-', '--format', 'latex', '--numbered']);
  assert.equal(latex.status, 0, latex.stderr);
  assert.match(latex.stdout, /\\section\{Start\}/);
  assert.match(latex.stdout, /\\subsection\{Install\}/);
  assert.doesNotMatch(latex.stdout, /1\.1 Install/);
  const typst = await run(['render', '-', '--format', 'typst', '--numbered']);
  assert.equal(typst.status, 0, typst.stderr);
  assert.match(typst.stdout, /^#set heading\(numbering: "1\.1"\)$/m);
  assert.match(typst.stdout, /^== Install/m);
});

test('--number-from 2 skips the top level and counts on', async () => {
  const md = await run(['render', '-', '--numbered', '--number-from', '2']);
  assert.equal(md.status, 0, md.stderr);
  assert.deepEqual(headings(md.stdout), ['Start', '1 Install', '2 Configure', 'Use', '3 Run', '4 Stop']);
});

test('usage errors: --number-from alone, with latex, and --numbered with --round-trip', async () => {
  for (const args of [['--number-from', '2'], ['--numbered', '--number-from', '2', '--format', 'latex'], ['--numbered', '--round-trip']]) {
    const r = await run(['render', '-', ...args]);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /--number/);
  }
});

test('MCP render numbered gives what render --numbered prints', async () => {
  const md = (await callTool({}, 'render', { doc: DOC, format: 'markdown', numbered: true })).structuredContent.markdown;
  assert.deepEqual(headings(md), headings((await run(['render', '-', '--numbered'])).stdout));
  assert.deepEqual(headings(md), WANT);
  const plain = (await callTool({}, 'render', { doc: DOC, format: 'text', numbered: true })).structuredContent.text;
  for (const line of WANT) assert.match(plain, new RegExp(`^${line.replace(/\./g, '\\.')}$`, 'm'));
  const latex = (await callTool({}, 'render', { doc: DOC, format: 'latex', numbered: true })).structuredContent.latex;
  assert.match(latex, /\\subsection\{Install\}/);
  await assert.rejects(callTool({}, 'render', { doc: DOC, format: 'markdown', mode: 'round-trip', numbered: true }), /numbered applies only to mode readable/);
});
