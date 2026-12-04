// SPDX-License-Identifier: Apache-2.0
// alt-repeated: one alt text on images of different sources (the same image twice is fine);
// link-self: a link to the doc itself, its first heading or the heading of the section it sits in
// (a toc block's links left alone). portable-doc.json severities silence each; MCP lint gives what the CLI gives.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';

const text = (value) => ({ type: 'text', value });
const heading = (level, words, id) => ({ type: 'heading', level, content: [text(words)], id });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const link = (href, words) => ({ type: 'link', href, children: [text(words)] });
const doc = () => ({
  blocks: [
    heading(1, 'Tide guide', 'tide-guide'),
    { type: 'image', src: 'harbour.png', alt: 'Screenshot' },
    { type: 'image', src: 'ferry.png', alt: 'screenshot' },
    { type: 'image', src: 'harbour.png', alt: 'Screenshot' },
    heading(2, 'Setup', 'setup'),
    para('Follow ', link('#setup', 'the setup steps'), '.'),
    para('Share ', link('./this.json', 'the tide guide page'), '.'),
    para('Back to ', link('#tide-guide', 'the guide title'), '.'),
    { type: 'toc', items: [{ text: 'Tide guide', level: 1, anchor: 'tide-guide', href: '#tide-guide' }, { text: 'Setup', level: 2, anchor: 'setup', href: '#setup' }] },
    heading(2, 'Ferries', 'ferries'),
    para('First do ', link('#setup', 'the install part'), '.'),
    para('Read ', link('./other.json#setup', 'the other guide'), ' and ', link('./this.json#ferries', 'this very section'), '.'),
  ],
});
const RULES = ['alt-repeated', 'link-self'];
const ours = (problems) => problems.filter((p) => RULES.includes(p.rule));

/** The CLI's reply to `args`, run in a temp git root holding this.json and `config` (null: none); `stdin` the text piped in. */
async function cli(config, args, stdin = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alt-self-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'this.json'), JSON.stringify(doc()));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => stdin, stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
    fs.rmSync(dir, { recursive: true });
  }
  return r;
}

const EXPECTED = [
  ['alt-repeated', '/blocks/2'],
  ['link-self', '/blocks/5'],
  ['link-self', '/blocks/6'],
  ['link-self', '/blocks/7'],
  ['link-self', '/blocks/11'],
];

test('two images with alt "Screenshot" give alt-repeated naming both; the same image twice does not; links to the section, the doc and its first heading give link-self', async () => {
  const r = await cli(null, ['lint', 'this.json', '--json']);
  assert.equal(r.status, 1, r.stderr);
  const problems = ours(JSON.parse(r.stdout));
  assert.deepEqual(problems.map((p) => [p.rule, p.path]), EXPECTED);
  assert.equal(problems[0].message, 'the image ferry.png has the alt text "Screenshot", as does the image harbour.png at /blocks/1, so a screen reader says the same of different pictures; say what this one shows');
  assert.equal(problems[1].message, 'the link to #setup points at the heading of the section it sits in, at /blocks/4, so it takes the reader nowhere; link where its words promise, or remove the link');
  assert.match(problems[2].message, /^the link to \.\/this\.json points at this doc itself, /);
  assert.match(problems[3].message, /^the link to #tide-guide points at the doc's first heading, /);
  assert.match(problems[4].message, /^the link to \.\/this\.json#ferries points at the heading of the section it sits in, at \/blocks\/9, /);
  // With no file name, ./this.json is another doc's address; the #links still count.
  assert.deepEqual(ours(lint(doc().blocks)).map((p) => p.path), ['/blocks/2', '/blocks/5', '/blocks/7']);
  assert.deepEqual(ours(lint(doc().blocks, String, { fileName: 'guides/this.json' })), problems);
});

test('a doc on stdin names its own file with --stdin-filename', async () => {
  const named = await cli(null, ['lint', '--stdin-filename', 'this.json', '--json'], JSON.stringify(doc()));
  assert.deepEqual(ours(JSON.parse(named.stdout)).map((p) => [p.rule, p.path]), EXPECTED);
  const bare = await cli(null, ['lint', '-', '--json'], JSON.stringify(doc()));
  assert.deepEqual(ours(JSON.parse(bare.stdout)).map((p) => p.path), ['/blocks/2', '/blocks/5', '/blocks/7']);
});

test('severities off in portable-doc.json silence each rule', async () => {
  const alt = JSON.parse((await cli({ lint: { severity: { 'alt-repeated': 'off' } } }, ['lint', 'this.json', '--json'])).stdout);
  assert.deepEqual([...new Set(ours(alt).map((p) => p.rule))], ['link-self']);
  const self = JSON.parse((await cli({ lint: { severity: { 'link-self': 'off' } } }, ['lint', 'this.json', '--json'])).stdout);
  assert.deepEqual(ours(self).map((p) => p.rule), ['alt-repeated']);
});

test('MCP lint reports the same problems: one doc without its name, docs with it', async () => {
  const cliRows = JSON.parse((await cli(null, ['lint', 'this.json', '--json'])).stdout);
  const many = (await callTool({}, 'lint', { docs: [{ name: 'this.json', doc: doc() }] })).structuredContent.docs[0].problems;
  assert.deepEqual(many.map(({ severity, uri, ...p }) => p), cliRows);
  const one = (await callTool({}, 'lint', { doc: doc() })).structuredContent.problems;
  assert.deepEqual(ours(one).map(({ severity, uri, ...p }) => p), ours(lint(doc().blocks)));
  const off = (await callTool({}, 'lint', { doc: doc(), ignore: RULES })).structuredContent.problems;
  assert.deepEqual(ours(off), []);
});
