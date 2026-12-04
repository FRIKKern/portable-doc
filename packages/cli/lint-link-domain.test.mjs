// SPDX-License-Identifier: Apache-2.0
// link-domain: with portable-doc.json's lint.domains, an http or https address in a link, a link mark or an
// image on a host outside the list is named with the closest allowed one (*.example.org takes its
// subdomains); relative, #anchor and mailto links never are; without lint.domains the rule is off; check
// and MCP lint with that config agree; nothing is fetched.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { closestDomain, hostOf, isAllowedHost } from './lint-domains.js';

const text = (value) => ({ type: 'text', value });
const link = (href, words) => ({ type: 'link', href, children: [text(words)] });
const doc = () => ({
  blocks: [
    { type: 'paragraph', content: [text('Read the '), link('https://example.com/guide', 'guide'), text(', the '), link('https://docs.example.org/api', 'API notes'), text(' and the '), link('https://evil.net/offer', 'offer'), text('.')] },
    { type: 'paragraph', content: [text('Mail the '), { type: 'text', value: 'harbour office', marks: [{ type: 'link', href: 'mailto:office@evil.net' }] }, text(', see the '), link('./doc.json', 'local copy'), text(' or the '), link('#top', 'top'), text('.')] },
    { type: 'image', src: 'https://cdn.evil.net/boats.png', alt: 'Boats in the harbour' },
  ],
});
const policy = { lint: { domains: ['example.com', '*.example.org'] } };

const made = [];
after(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

// fetch stubbed for every test: link-domain reads addresses, never the sites.
let fetched = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async () => {
  fetched++;
  throw new Error('link-domain fetched a site');
};
after(() => {
  globalThis.fetch = realFetch;
  assert.equal(fetched, 0, 'fetch was called');
});

/** The CLI's reply to `args`, run in a temp git root holding doc.json and `config` (null: none) as portable-doc.json. */
async function cli(config, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'link-domain-'));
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

const ours = (problems) => problems.filter((p) => p.rule === 'link-domain');

test('with lint.domains, example.com and docs.example.org pass and evil.net and the image on cdn.evil.net are named', async () => {
  const r = await cli(policy, ['lint', 'doc.json', '--json', '--only', 'link-domain']);
  assert.equal(r.status, 1, r.stderr);
  const problems = JSON.parse(r.stdout);
  assert.deepEqual(problems.map((p) => [p.rule, p.path]), [['link-domain', '/blocks/0'], ['link-domain', '/blocks/2']]);
  assert.match(problems[0].message, /^the address https:\/\/evil\.net\/offer goes to evil\.net, not in lint\.domains; the closest allowed is /);
  assert.match(problems[1].message, /^the address https:\/\/cdn\.evil\.net\/boats\.png goes to cdn\.evil\.net,/);
});

test('without lint.domains nothing is reported, and a domain with a path is a usage error', async () => {
  const off = await cli(null, ['lint', 'doc.json', '--json']);
  assert.deepEqual(ours(JSON.parse(off.stdout)), [], off.stderr);
  assert.deepEqual(ours(lint(doc().blocks)), []);
  const bad = await cli({ lint: { domains: ['https://example.com/'] } }, ['lint', 'doc.json']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"lint\.domains" must be a list of the hosts docs may link to/);
});

test('check and MCP lint with lint.domains in its config give what lint gives', async () => {
  const lintRows = ours(JSON.parse((await cli(policy, ['lint', 'doc.json', '--json'])).stdout));
  const checked = JSON.parse((await cli(policy, ['check', 'doc.json', '--json'])).stdout).filter((p) => p.rule === 'link-domain');
  assert.deepEqual(checked.map((p) => [p.path, p.message]), lintRows.map((p) => [p.path, p.message]));
  const { problems } = (await callTool({}, 'lint', { doc: doc(), config: policy, only: ['link-domain'] })).structuredContent;
  assert.deepEqual(problems.map(({ severity, uri, ...p }) => p), lintRows, 'MCP adds each row its severity and its rule\'s uri');
});

test('hosts are read without user, port, case or trailing dot, and *. takes the domain and its subdomains only', () => {
  assert.equal(hostOf('HTTPS://user@Docs.Example.ORG.:8443/a?b#c'), 'docs.example.org');
  for (const href of ['mailto:a@evil.net', './setup.json', '#install', '/guide', 'ftp://evil.net/x', 'data:image/png;base64,AAAA']) assert.equal(hostOf(href), null, href);
  const domains = policy.lint.domains;
  assert.ok(isAllowedHost('example.org', domains));
  assert.ok(isAllowedHost('a.b.example.org', domains));
  assert.ok(!isAllowedHost('docs.example.com', domains), 'example.com takes no subdomains');
  assert.ok(!isAllowedHost('notexample.org', domains));
  assert.equal(closestDomain('exampel.com', domains), 'example.com');
});
