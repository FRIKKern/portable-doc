import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

// post against a fake fetch: no network. The webhook address must never reach stdout or stderr.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-post-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const HOOK = 'https://discord.example/api/webhooks/123/secret-token-xyz';
const words = (w) => `${w} `.repeat(300).trim(); // 1,499 characters: two never share a Discord message
const long = path.join(tmp, 'long.json');
fs.writeFileSync(long, JSON.stringify({ blocks: [{ type: 'paragraph', text: words('one') }, { type: 'paragraph', text: words('two') }, { type: 'paragraph', text: words('three') }] }));
const guide = path.join(tmp, 'guide.json');
fs.writeFileSync(guide, JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Install' }, { type: 'paragraph', text: 'Run it.' }, { type: 'heading', level: 2, text: 'Use' }, { type: 'paragraph', text: 'Open it.' }] }));

const reply = (status, headers = {}) => ({ status, ok: status >= 200 && status < 300, headers: new Headers(headers), text: async () => '' });

async function call(args, { replies = [], env = {} } = {}) {
  const out = { stdout: '', stderr: '', posts: [], waits: [] };
  const io = {
    stdout: (t) => void (out.stdout += t),
    stderr: (t) => void (out.stderr += t),
    readStdin: async () => '',
    stdinIsTTY: true,
    stdoutIsTTY: false,
    env,
    fetch: async (url, init) => (out.posts.push({ url, init }), replies.shift() ?? reply(204)),
    sleep: async (ms) => void out.waits.push(ms),
  };
  out.status = await main(['post', ...args], io);
  assert.ok(!(out.stdout + out.stderr).includes('secret-token'), `the webhook was printed: ${out.stdout}${out.stderr}`);
  return out;
}
const bodies = (r) => r.posts.map((p) => JSON.parse(p.init.body));

test('a dry run prints the messages with a line between, and posts nothing', async () => {
  const r = await call([long, '--to', 'discord']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.posts.length, 0);
  assert.equal(r.stdout, `${words('one')}\n--- 2/3 ---\n${words('two')}\n--- 3/3 ---\n${words('three')}\n`);
});

test('a long doc posts three Discord messages in order, as { content }', async () => {
  const r = await call([long, '--to', 'discord', '--webhook', HOOK]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.posts.map((p) => [p.url, p.init.method, p.init.headers['content-type']]), Array(3).fill([HOOK, 'POST', 'application/json']));
  assert.deepEqual(bodies(r), [{ content: words('one') }, { content: words('two') }, { content: words('three') }]);
  assert.match(r.stderr, /posted 3 messages to discord/);
  assert.equal(r.stdout, '');
});

test('Slack gets { text }, and PORTABLE_DOC_WEBHOOK is used when --webhook is not given', async () => {
  const r = await call([guide, '--to', 'slack'], { env: { PORTABLE_DOC_WEBHOOK: HOOK } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(bodies(r), [{ text: '*Install*\n\nRun it.\n\n*Use*\n\nOpen it.' }]);
});

test('--section posts only that section', async () => {
  const r = await call([guide, '--to', 'slack', '--section', 'use', '--webhook', HOOK]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(bodies(r), [{ text: '*Use*\n\nOpen it.' }]);
});

test('a 429 is waited out for its Retry-After and retried once', async () => {
  const r = await call([long, '--to', 'discord', '--webhook', HOOK], { replies: [reply(204), reply(429, { 'retry-after': '2' }), reply(204)] });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.waits, [2000]);
  assert.deepEqual(bodies(r).map((b) => b.content), [words('one'), words('two'), words('two'), words('three')]);
});

test('a second 429 on the retry stops the run', async () => {
  const r = await call([long, '--to', 'discord', '--webhook', HOOK], { replies: [reply(429, { 'retry-after': '999' }), reply(429)] });
  assert.equal(r.status, 1);
  assert.deepEqual(r.waits, [60000]);
  assert.equal(r.posts.length, 2);
  assert.match(r.stderr, /message 1 of 3 not posted/);
});

test('a 500 stops with exit 1, naming message 2, and sends nothing after it', async () => {
  const r = await call([long, '--to', 'discord', '--webhook', HOOK], { replies: [reply(204), reply(500)] });
  assert.equal(r.status, 1);
  assert.equal(r.posts.length, 2);
  assert.match(r.stderr, /message 2 of 3 not posted: HTTP 500; 1 posted before it/);
});

test('a network error naming the address does not print it', async () => {
  const out = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (out.stdout += t), stderr: (t) => void (out.stderr += t), stdinIsTTY: true, env: {}, fetch: async (url) => { throw new Error(`connect failed to ${url}`); } };
  assert.equal(await main(['post', guide, '--to', 'discord', '--webhook', HOOK], io), 1);
  assert.match(out.stderr, /message 1 of 1 not posted: connect failed to <webhook>/);
  assert.ok(!out.stderr.includes('secret-token'));
});

test('an address that is not https, a missing --to and stdin are usage errors', async () => {
  for (const [args, env, said] of [
    [[guide, '--to', 'discord', '--webhook', 'http://discord.example/secret-token-xyz'], {}, /--webhook must be an https address/],
    [[guide, '--to', 'slack'], { PORTABLE_DOC_WEBHOOK: 'secret-token-xyz' }, /PORTABLE_DOC_WEBHOOK must be an https address/],
    [[guide], {}, /post needs --to slack or --to discord/],
    [[guide, '--to', 'teams'], {}, /--to takes slack or discord, not teams/],
    [['-', '--to', 'slack'], {}, /post takes one doc file/],
  ]) {
    const r = await call(args, { env });
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, said);
    assert.equal(r.posts.length, 0);
  }
});
