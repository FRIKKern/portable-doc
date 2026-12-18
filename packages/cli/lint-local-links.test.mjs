// SPDX-License-Identifier: Apache-2.0
// link-local: a link, image or video address that works on the writer's machine and nowhere else (localhost,
// a loopback, private or link-local IP address in any spelling the URL parser reads, a .local or .internal
// name, a file: path) is flagged from its text alone; public hosts are not; lint.allowHosts exempts a team's
// own hosts; it is separate from insecure-link; check and MCP lint agree; no name is looked up, nothing fetched.
import assert from 'node:assert/strict';
import dns from 'node:dns';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { localHost, localProblems } from './lint-local.js';

const text = (value) => ({ type: 'text', value });
const para = (href, words = 'the setup guide') => ({ type: 'paragraph', content: [text('Read '), { type: 'link', href, children: [text(words)] }, text('.')] });

const LOCAL = [
  'http://localhost:3000/setup',
  'http://127.0.0.1/wiki',
  'http://2130706433/',
  'http://0x7f.1/',
  'http://[::1]:8080/',
  'http://10.0.0.5/wiki',
  'http://192.168.1.20/wiki',
  'https://build.internal/',
  'http://printer.local/status',
  'file:///tmp/x',
];
const PUBLIC = ['https://example.com/guide', 'http://8.8.8.8/', './setup.json', '#install', 'mailto:ops@example.com'];
const doc = () => ({
  blocks: [
    ...LOCAL.map((href) => para(href)),
    ...PUBLIC.map((href) => para(href, 'the guide')),
    { type: 'image', src: 'http://172.16.4.2/harbour.png', alt: 'The harbour at dawn' },
    { type: 'video', src: 'https://wiki.lan/intro.mp4' },
  ],
});
const LOCAL_PATHS = [...LOCAL.map((_, i) => `/blocks/${i}`), `/blocks/${LOCAL.length + PUBLIC.length}`, `/blocks/${LOCAL.length + PUBLIC.length + 1}`];

const ours = (problems) => problems.filter((p) => p.rule === 'link-local');

// fetch and every DNS lookup stubbed for every test: link-local reads addresses, never the network.
let reached = 0;
const real = { fetch: globalThis.fetch, lookup: dns.lookup, promises: dns.promises.lookup };
globalThis.fetch = async () => {
  reached++;
  throw new Error('link-local fetched a site');
};
dns.lookup = (...args) => {
  reached++;
  args.at(-1)(new Error('link-local looked a name up'));
};
dns.promises.lookup = async () => {
  reached++;
  throw new Error('link-local looked a name up');
};

const made = [];
after(() => {
  globalThis.fetch = real.fetch;
  dns.lookup = real.lookup;
  dns.promises.lookup = real.promises;
  made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(reached, 0, 'the network was reached');
});

/** The CLI's reply to `args`, run in a temp git root holding doc.json and `config` (null: none) as portable-doc.json. */
async function cli(config, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'link-local-'));
  made.push(dir);
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

test('localhost, loopback in four spellings, private, .internal, .local and file: addresses give link-local; example.com and 8.8.8.8 do not', () => {
  const found = ours(lint(doc().blocks));
  assert.deepEqual(found.map((p) => p.path), LOCAL_PATHS);
  assert.equal(found[0].message, 'the address http://localhost:3000/setup goes to localhost, a name only the local machine or network knows, which works on the writer\'s machine and nowhere else; link to a public address, or add the host to lint.allowHosts');
  assert.match(found[2].message, /^the address http:\/\/2130706433\/ goes to 127\.0\.0\.1, a loopback address,/);
  assert.match(found[3].message, /goes to 127\.0\.0\.1, a loopback address,/);
  assert.match(found[4].message, /goes to \[::1\], a loopback address,/);
  assert.match(found[5].message, /goes to 10\.0\.0\.5, a private address,/);
  assert.equal(found[9].message, 'the address file:///tmp/x is a file on the writer\'s machine, which no reader can open; link to a published copy');
  for (const host of ['[fd12::1]', '[fe80::1]', '[::ffff:7f00:1]', '169.254.169.254', '0.0.0.0', 'docs.home.arpa', 'app.localhost']) assert.ok(localHost(host), host);
  for (const host of ['example.com', '8.8.8.8', '172.32.0.1', '[2001:4860::8888]', 'local.example.com', 'internal.example.org']) assert.equal(localHost(host), null, host);
});

test('link-local and insecure-link each fire alone: https to .internal is link-local only, http to example.com insecure-link only', () => {
  const rules = (href) => lint([para(href)]).map((p) => p.rule);
  assert.deepEqual(rules('https://build.internal/setup'), ['link-local']);
  assert.deepEqual(rules('http://example.com/setup'), ['insecure-link']);
});

test('lint.allowHosts exempts the team\'s own hosts, *. its subdomains, and a bad entry is a usage error', async () => {
  const allowed = ours(lint(doc().blocks, String, { allowHosts: ['build.internal', '*.lan', '127.0.0.1'] })).map((p) => p.path);
  assert.deepEqual(allowed, LOCAL_PATHS.filter((p) => !['/blocks/1', '/blocks/2', '/blocks/3', '/blocks/7', `/blocks/${LOCAL.length + PUBLIC.length + 1}`].includes(p)));
  const r = await cli({ lint: { allowHosts: ['build.internal'] } }, ['lint', 'doc.json', '--json', '--only', 'link-local']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((p) => p.path), LOCAL_PATHS.filter((p) => p !== '/blocks/7'));
  const bad = await cli({ lint: { allowHosts: ['localhost:3000'] } }, ['lint', 'doc.json']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"lint\.allowHosts" must be a list of the team's own hosts/);
});

test('check and MCP lint, with lint.allowHosts in its config, give what lint gives', async () => {
  const policy = { lint: { allowHosts: ['printer.local'] } };
  const lintRows = ours(JSON.parse((await cli(policy, ['lint', 'doc.json', '--json'])).stdout));
  assert.equal(lintRows.length, LOCAL_PATHS.length - 1);
  const checked = ours(JSON.parse((await cli(policy, ['check', 'doc.json', '--json'])).stdout));
  assert.deepEqual(checked.map((p) => [p.path, p.message]), lintRows.map((p) => [p.path, p.message]));
  const { problems } = (await callTool({}, 'lint', { doc: doc(), config: policy, only: ['link-local'] })).structuredContent;
  assert.deepEqual(problems.map((p) => [p.rule, p.path, p.message]), lintRows.map((p) => [p.rule, p.path, p.message]));
});

test('trailing dots leave a host and an allowHosts entry, dots inside stay; brackets, case and *. read as before', () => {
  const hrefs = ['http://printer.local.../a', 'http://a...b.local/', 'http://[::1]:8080/', 'http://build.lan./', 'http://docs.team.home.arpa/', 'http://team.home.arpa/', 'http://xteam.home.arpa/', 'http://__proto__.local/', 'http://constructor.local/'];
  const allow = ['[::1]', 'BUILD.LAN...', '*.Team.Home.Arpa..', 'constructor.local', '*.'];
  const why = (host) => `goes to ${host}, a name only the local machine or network knows, which works on the writer's machine and nowhere else; link to a public address, or add the host to lint.allowHosts`;
  assert.deepEqual(localProblems(hrefs.map((href) => para(href)), allow), [
    { rule: 'link-local', path: '/blocks/0', message: `the address http://printer.local.../a ${why('printer.local')}` },
    { rule: 'link-local', path: '/blocks/1', message: `the address http://a...b.local/ ${why('a...b.local')}` },
    { rule: 'link-local', path: '/blocks/6', message: `the address http://xteam.home.arpa/ ${why('xteam.home.arpa')}` },
    { rule: 'link-local', path: '/blocks/7', message: `the address http://__proto__.local/ ${why('__proto__.local')}` },
  ]);
  assert.deepEqual(localProblems([para('http://a.b.local/')], ['*.B.LOCAL', 'x']), []);
  assert.deepEqual(localProblems([para('http://a.b.local/')], ['*.a.b.local']), [], 'a *. entry allows its own name');
  assert.deepEqual(localProblems([para('http://b.local/'), para('http://ab.local/')], ['*.a.b.local', '*.b.local']).map((p) => p.path), ['/blocks/1'], 'and names under it, not a name it is under or one ending in its letters');
  assert.throws(() => localProblems([para('http://a.local/')], ['a.local', 2]), TypeError, 'an entry that is not text fails as before');
});

test('a host or allowHosts entry holding a long run of dots, and many local links against many allowHosts entries, are read in linear time', () => {
  const host = `a${'.'.repeat(80000)}b.local`;
  const long = underBudget(250, () => localProblems([para(`http://${host}/`)], [], (s) => String(s.length)));
  assert.deepEqual(long, [{ rule: 'link-local', path: '/blocks/0', message: `the address ${host.length + 8} goes to ${host.length}, a name only the local machine or network knows, which works on the writer's machine and nowhere else; link to a public address, or add the host to lint.allowHosts` }]);
  const entry = `a${'.'.repeat(100000)}b`;
  assert.deepEqual(underBudget(250, () => localProblems([para('http://printer.local/')], [entry, 'printer.local'])), []);
  const n = 8000;
  const blocks = Array.from({ length: n }, (_, i) => para(`http://h${i}.local/`));
  const allow = [...Array.from({ length: n }, (_, i) => `*.e${i}.org`), 'h0.local', '*.local.'];
  const many = underBudget(250, () => localProblems(blocks, allow));
  assert.equal(many.length, 0, 'every host is under *.local');
  const some = underBudget(250, () => localProblems(blocks, allow.slice(0, -1)));
  assert.deepEqual(some.map((p) => p.path), blocks.slice(1).map((_, i) => `/blocks/${i + 1}`));
});
