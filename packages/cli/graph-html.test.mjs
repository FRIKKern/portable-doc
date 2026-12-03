// SPDX-License-Identifier: Apache-2.0
// graph --html writes one offline page drawing the docs as boxes by folder, the links as lines and the orphans marked.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-graph-html-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['graph', ...args], io);
  return r;
}

const link = (href, value) => ({ type: 'paragraph', content: [{ type: 'link', href, children: [{ type: 'text', value }] }] });
const docs = path.join(tmp, 'docs');
const write = (name, doc) => {
  fs.mkdirSync(path.dirname(path.join(docs, name)), { recursive: true });
  fs.writeFileSync(path.join(docs, name), JSON.stringify(doc));
};
// Five docs in two folders. one links four twice (one pair, a thicker line); three is linked by nobody: the orphan.
write('a/one.json', { title: 'Start <script>alert(1)</script>', blocks: [link('./two.json', 'next'), link('../b/four.json', 'four'), link('../b/four.json#x', 'again')] });
write('a/two.json', { title: 'Two', blocks: [link('../b/five.json', 'five')] });
write('a/three.json', { title: 'Three', blocks: [link('./two.json', 'two')] });
write('b/four.json', { title: 'Four', blocks: [link('../a/two.json', 'back')] });
write('b/five.json', { title: 'Five', blocks: [link('../a/one.json', 'home')] });

const page = async (name, ...more) => {
  const file = path.join(tmp, name);
  const r = await call([docs, '--html', file, ...more]);
  return { ...r, html: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '' };
};

test('--html draws five boxes in two columns, a line per linked pair and the orphan marked', async () => {
  const { status, stderr, html } = await page('graph.html');
  assert.equal(status, 0, stderr);
  const boxes = [...html.matchAll(/<g class="doc([^"]*)" data-i="(\d+)"[^>]*><title>[^<]*<\/title><rect x="(\d+)"/g)];
  assert.equal(boxes.length, 5);
  assert.equal(new Set(boxes.map((b) => b[3])).size, 2, 'two folder columns');
  assert.match(html, />a\/<\/text>/);
  assert.match(html, />b\/<\/text>/);
  const orphans = boxes.filter((b) => b[1].includes('orphan'));
  assert.equal(orphans.length, 1);
  assert.match(html, new RegExp(`<g class="doc orphan" data-i="${orphans[0][2]}"[^>]*aria-label="Three"`));
  const lines = [...html.matchAll(/<path class="link" data-from="\d+" data-to="\d+" d="[^"]+" stroke-width="([\d.]+)"/g)];
  assert.equal(lines.length, 6, 'one→two, one→four, two→five, three→two, four→two, five→one');
  assert.deepEqual(lines.map((l) => l[1]).sort(), ['1.5', '1.5', '1.5', '1.5', '1.5', '2.5'], 'two links make one thicker line');
});

test('the same folder writes identical bytes twice; a <script> title is escaped', async () => {
  const first = await page('one.html');
  const second = await page('two.html');
  assert.equal(first.html, second.html);
  assert.ok(!first.html.includes('<script>alert'));
  assert.ok(first.html.includes('Start &#60;script&#62;alert(1)&#60;/script&#62;'));
  assert.equal(first.html.match(/<script>/g).length, 1, 'only the page script');
});

test('the Content-Security-Policy runs the inline script by its hash and loads nothing', async () => {
  const { html } = await page('csp.html');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const hash = crypto.createHash('sha256').update(script).digest('base64');
  const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)[1];
  assert.ok(policy.includes(`script-src 'sha256-${hash}'`), policy);
  assert.ok(policy.startsWith("default-src 'none'"));
});

test('--html with --to opens that doc\'s list and dims the rest; with --orphans exits 1; --html with --dot is a usage error', async () => {
  const to = await page('to.html', '--to', 'two.json');
  assert.equal(to.status, 0, to.stderr);
  assert.match(to.html, /<g class="doc focus" [^>]*aria-label="Two"/);
  assert.match(to.html, /<g class="doc dim" [^>]*aria-label="Five"/);
  assert.match(to.html, /<section class="links" data-i="\d+">\n<h2>Two<\/h2>/);
  assert.match(to.html, /Links in \(3\)/);
  const orphans = await page('orphans.html', '--orphans');
  assert.equal(orphans.status, 1, orphans.stderr);
  assert.match(orphans.html, /<g class="doc dim" [^>]*aria-label="Two"/);
  const rooted = await page('root.html', '--orphans', '--root-doc', 'a/three.json');
  assert.equal(rooted.status, 0, rooted.stderr);
  assert.match(rooted.html, /<g class="doc root dim" [^>]*aria-label="★ Three"/);
  assert.equal((await call([docs, '--html', path.join(tmp, 'x.html'), '--dot'])).status, 2);
  assert.equal((await call([docs, '--html', path.join(docs, 'a', 'one.json')])).status, 2);
});
