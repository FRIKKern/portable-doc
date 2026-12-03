// SPDX-License-Identifier: Apache-2.0
// graph --html writes one offline page: a box per doc in a column per folder, a line per linking pair,
// the orphan dashed and the root starred, the same bytes every run, titles escaped, the script by hash.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { MAX_DOCS, POLICY, SCRIPT } from './graph-html.js';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-graph-html-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['graph', ...args], io);
  return r;
}

const link = (href, words) => ({ type: 'paragraph', content: [{ type: 'link', href, children: [{ type: 'text', value: words }] }] });
const docs = path.join(tmp, 'docs');
const put = (name, title, blocks) => {
  fs.mkdirSync(path.dirname(path.join(docs, name)), { recursive: true });
  fs.writeFileSync(path.join(docs, name), JSON.stringify({ title, blocks }));
};
// Five docs in two folders: index links to tides twice (one thicker line), lonely is linked by none.
put('a/index.json', 'Home', [link('./guide.json', 'the guide'), link('../b/tides.json', 'tides'), link('../b/tides.json#noon', 'noon')]);
put('a/guide.json', 'Guide', [link('../b/tides.json', 'tide tables')]);
put('a/faq.json', 'FAQ', [{ type: 'paragraph', text: 'Ask.' }]);
put('b/tides.json', 'Tides', [link('../a/faq.json', 'questions')]);
put('b/lonely.json', '<script>alert(1)</script>', [{ type: 'paragraph', text: 'Nobody links here.' }]);

const boxes = (html) => [...html.matchAll(/<g class="doc([^"]*)"[^>]*aria-label="([^"]*)"[^>]*transform="translate\((\d+) (\d+)\)"/g)].map((m) => ({ kind: m[1].trim(), name: m[2], x: +m[3], y: +m[4] }));

test('five docs in two folders: five boxes in two columns, four lines, the orphan dashed, the root starred', async () => {
  const out = path.join(tmp, 'graph.html');
  const r = await call([docs, '--html', out]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  const html = fs.readFileSync(out, 'utf8');
  const all = boxes(html);
  assert.equal(all.length, 5);
  assert.deepEqual([...new Set(all.map((b) => b.x))].length, 2);
  assert.deepEqual(new Set(all.filter((b) => b.x === all[0].x).map((b) => b.name)).size, 3);
  const lines = [...html.matchAll(/<path class="link[^"]*" data-from="(\d+)" data-to="(\d+)" stroke-width="(\d+)"/g)];
  assert.equal(lines.length, 4);
  assert.deepEqual(lines.map((l) => +l[3]).sort(), [1, 1, 1, 2]);
  assert.deepEqual(all.filter((b) => b.kind.includes('orphan')).map((b) => b.name), ['&lt;script&gt;alert(1)&lt;/script&gt; (orphan)']);
  assert.deepEqual(all.filter((b) => b.kind.includes('root')).map((b) => b.name), ['Home (root)']);
  assert.match(html, /<section id="info"/);
});

test('two runs give the same bytes', async () => {
  const [one, two] = [path.join(tmp, 'one.html'), path.join(tmp, 'two.html')];
  assert.equal((await call([docs, '--html', one])).status, 0);
  assert.equal((await call([docs, '--html', two])).status, 0);
  assert.ok(fs.readFileSync(one).equals(fs.readFileSync(two)));
});

test('a title holding <script> is escaped in the boxes and in the page data', async () => {
  const r = await call([docs, '--html', '-']);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /<script>alert/);
  assert.match(r.stdout, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  const data = r.stdout.match(/<script type="application\/json" id="graph-data">(.*?)<\/script>/s)[1];
  assert.match(data, /\\u003cscript\\u003ealert/);
  assert.equal(JSON.parse(data).nodes.find((n) => n.file.endsWith('lonely.json')).label, '<script>alert(1)</script>');
  assert.equal(r.stdout.match(/<script>/g).length, 1);
});

test('the policy runs the one inline script by its hash and loads nothing', async () => {
  const { stdout } = await call([docs, '--html', '-']);
  const policy = stdout.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/)[1];
  assert.equal(policy, POLICY);
  assert.match(policy, /default-src 'none'/);
  const inline = stdout.match(/<script>(.*?)<\/script>/s)[1];
  assert.equal(inline, SCRIPT);
  const hash = crypto.createHash('sha256').update(inline).digest('base64');
  assert.deepEqual(policy.match(/'sha256-([^']+)'/g), [`'sha256-${hash}'`]);
  assert.doesNotMatch(stdout, /\b(src|href)="https?:/);
});

test('--to lights one doc and its backlinks, --orphans dims the linked docs and exits 1', async () => {
  const to = await call([docs, '--html', '-', '--to', 'tides.json']);
  assert.equal(to.status, 0, to.stderr);
  const lit = boxes(to.stdout);
  assert.deepEqual(lit.filter((b) => b.kind.includes('focus')).map((b) => b.name), ['Tides']);
  assert.deepEqual(lit.filter((b) => !b.kind.includes('dim')).map((b) => b.name).sort(), ['Guide', 'Home (root)', 'Tides']);
  assert.equal(to.stdout.match(/<path class="link hot"/g).length, 2);
  const orphans = await call([docs, '--html', '-', '--orphans']);
  assert.equal(orphans.status, 1);
  assert.deepEqual(boxes(orphans.stdout).filter((b) => !b.kind.includes('dim')).length, 1);
  const rooted = await call([docs, '--html', '-', '--root-doc', 'lonely.json']);
  assert.deepEqual(boxes(rooted.stdout).filter((b) => b.kind.includes('orphan')).map((b) => b.name), ['Home (orphan)']);
});

test('--html with another form, or over an input, is a usage error', async () => {
  assert.equal((await call([docs, '--html', '-', '--dot'])).status, 2);
  assert.equal((await call([docs, '--html', '-', '--json'])).status, 2);
  const over = await call([path.join(docs, 'a/faq.json'), path.join(docs, 'a/guide.json'), '--html', path.join(docs, 'a/faq.json')]);
  assert.equal(over.status, 2);
  assert.match(over.stderr, /--html would overwrite an input file/);
});

test(`over ${MAX_DOCS} docs it lists them and says to use --dot`, async () => {
  const many = path.join(tmp, 'many');
  fs.mkdirSync(many);
  for (let i = 0; i <= MAX_DOCS; i++) fs.writeFileSync(path.join(many, `d${i}.json`), '{"blocks":[]}');
  const out = path.join(tmp, 'many.html');
  const r = await call([many, '--html', out]);
  assert.equal(r.status, 2);
  assert.equal(r.stdout.split('\n').filter(Boolean).length, MAX_DOCS + 1);
  assert.match(r.stderr, /at most 2000 docs.*use --dot/);
  assert.equal(fs.existsSync(out), false);
});
