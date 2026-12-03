// links --check --external --fix-redirects rewrites a link behind permanent redirects to the address they end at.
// Every answer comes from a fetch passed in, so the test needs no network; the default public-address
// guard stays on, so a redirect to a loopback address is refused before it is asked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { redirectVerdict } from './links-redirects.js';

// The synthetic web: each address answers a status, and a redirect its location.
const WEB = {
  'https://old.example/guide': [301, 'https://new.example/guide'],
  'https://new.example/guide': [200],
  'https://short.example/a': [302, 'https://new.example/guide'],
  'https://sly.example/a': [301, 'http://127.0.0.1/admin'],
  'https://up.example/a': [200],
};
for (let i = 0; i < 6; i++) WEB[`https://hop.example/${i}`] = [308, `https://hop.example/${i + 1}`];
WEB['https://hop.example/6'] = [200];

function web() {
  const asked = [];
  const fetch = async (url, init) => {
    asked.push(`${init.method} ${url}`);
    const [status, location] = WEB[url] ?? [404];
    return new Response(null, { status, headers: location ? { location } : {} });
  };
  return { fetch, asked };
}

async function call(args, fetch) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, fetch };
  r.status = await main(args, io);
  return r;
}

const linked = (id, href) => ({ type: 'paragraph', id, content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const DOC = {
  title: 'Moves',
  blocks: [
    linked('a', 'https://old.example/guide#setup'),
    linked('b', 'https://short.example/a'),
    linked('c', 'https://sly.example/a'),
    linked('d', 'https://hop.example/0'),
    linked('e', 'https://up.example/a'),
  ],
};

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'external-redirects-'));
  const file = path.join(dir, 'moves.json');
  fs.writeFileSync(file, `${JSON.stringify(DOC, null, 2)}\n`);
  return { dir, file };
}

const hrefs = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).blocks.map((b) => b.content[0].marks[0].href);

test('a 301 then 200 is rewritten, a 302 listed, a loopback redirect refused, a 6-hop chain stopped', async () => {
  const { dir, file } = folder();
  const { fetch, asked } = web();
  const r = await call(['links', '--check', '--external', '--fix-redirects', file], fetch);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    `${file}: temporary https://short.example/a -> https://new.example/guide at /blocks/1 (302), left as it is\n` +
      `${file}: refused https://sly.example/a at /blocks/2: it redirects to http://127.0.0.1/admin, which is not a public address\n` +
      `${file}: stopped https://hop.example/0 at /blocks/3: more than 5 redirects, left as it is\n` +
      `${file}: fixed https://old.example/guide#setup -> https://new.example/guide#setup at /blocks/0\n` +
      '1 fixed, 3 left (5 web addresses asked)\n',
  );
  assert.deepEqual(hrefs(file), ['https://new.example/guide#setup', 'https://short.example/a', 'https://sly.example/a', 'https://hop.example/0', 'https://up.example/a']);
  assert.ok(!asked.some((a) => a.includes('127.0.0.1')), asked.join('\n'));
  assert.ok(!asked.includes('HEAD https://hop.example/6'), 'the chain stops after 5 redirects');
  fs.rmSync(dir, { recursive: true });
});

test('--dry-run lists the fix, writes nothing and exits 1', async () => {
  const { dir, file } = folder();
  const before = fs.readFileSync(file, 'utf8');
  const r = await call(['links', '--check', '--external', '--fix-redirects', '--dry-run', file], web().fetch);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /: would fix https:\/\/old\.example\/guide#setup -> https:\/\/new\.example\/guide#setup at \/blocks\/0\n/);
  assert.match(r.stdout, /1 to fix, no file written, 3 left/);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  fs.rmSync(dir, { recursive: true });
});

test('--fix-redirects needs --check --external and files, and is not for --json', async () => {
  const { dir, file } = folder();
  const { fetch, asked } = web();
  for (const args of [['--check', '--fix-redirects'], ['--external', '--fix-redirects'], ['--check', '--external', '--fix-redirects', '--json'], ['--check', '--external', '--fix-redirects', '--fix']]) {
    assert.equal((await call(['links', ...args, file], fetch)).status, 2, args.join(' '));
  }
  assert.equal((await call(['links', '--check', '--external', '--fix-redirects'], fetch)).status, 2);
  assert.deepEqual(asked, []);
  fs.rmSync(dir, { recursive: true });
});

test('redirectVerdict: only all-permanent redirects ending at a 200 are fixed', () => {
  assert.equal(redirectVerdict({ status: 200, url: 'https://a.example/', chain: [] }), null);
  assert.deepEqual(redirectVerdict({ status: 200, url: 'https://b.example/', chain: [301, 308] }), { kind: 'fix', to: 'https://b.example/', status: 200 });
  assert.deepEqual(redirectVerdict({ status: 200, url: 'https://b.example/', chain: [301, 307] }), { kind: 'temporary', to: 'https://b.example/', status: 307 });
  assert.deepEqual(redirectVerdict({ status: 404, url: 'https://b.example/', chain: [301] }), { kind: 'left', to: 'https://b.example/', status: 404 });
});
