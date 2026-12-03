import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  r.status = await main(args, io);
  return r;
}

// Nothing is fetched: a stubbed fetch counts each call.
let fetched = 0;
const realFetch = globalThis.fetch;
beforeEach(() => {
  fetched = 0;
  globalThis.fetch = async () => {
    fetched++;
    throw new Error('relink --domain must not fetch');
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
  assert.equal(fetched, 0, 'fetch was called');
});

const site = {
  blocks: [
    { type: 'paragraph', content: [{ type: 'text', value: 'Read part A', marks: [{ type: 'link', href: 'http://Old.COM/a?b=1#c' }] }] },
    { type: 'image', src: 'https://old.com/img/boat.png', alt: 'A boat' },
    { type: 'image', src: 'https://api.old.com/v1/chart.png', alt: 'A chart' },
    { type: 'paragraph', content: [{ type: 'text', value: 'Look-alikes', marks: [{ type: 'link', href: 'https://notold.com/x' }] }] },
    { type: 'image', src: 'https://old.com.evil/y.png', alt: 'Not ours' },
    { type: 'paragraph', content: [{ type: 'text', value: 'Local', marks: [{ type: 'link', href: './old.com/z.json' }] }] },
  ],
};

function folder(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relink-domain-'));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  return dir;
}
const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const hrefs = (doc) => [doc.blocks[0].content[0].marks[0].href, doc.blocks[1].src, doc.blocks[2].src, doc.blocks[3].content[0].marks[0].href, doc.blocks[4].src, doc.blocks[5].content[0].marks[0].href];

test('relink --domain moves each link on the old host, keeping path, query and fragment, and --dry-run writes nothing', async () => {
  const dir = folder({ 'a.json': site });
  const a = path.join(dir, 'a.json');
  try {
    const before = fs.readFileSync(a, 'utf8');
    const dry = await call(['relink', '--domain', 'old.com', 'new.org', dir, '--dry-run']);
    assert.equal(dry.status, 1, dry.stderr);
    assert.equal(
      dry.stdout,
      `${a}: /blocks/0: http://Old.COM/a?b=1#c -> http://new.org/a?b=1#c\n${a}: /blocks/1: https://old.com/img/boat.png -> https://new.org/img/boat.png\n2 links to move in 1 doc\n`,
    );
    assert.equal(fs.readFileSync(a, 'utf8'), before);

    const r = await call(['relink', '--domain', 'old.com', 'new.org', dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /\nmoved 2 links in 1 doc\n$/);
    assert.deepEqual(hrefs(read(dir, 'a.json')), [
      'http://new.org/a?b=1#c',
      'https://new.org/img/boat.png',
      'https://api.old.com/v1/chart.png',
      'https://notold.com/x',
      'https://old.com.evil/y.png',
      './old.com/z.json',
    ]);

    const again = await call(['relink', '--domain', 'old.com', 'new.org', dir]);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(again.stdout, 'no http or https link is on old.com\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('relink --domain --include-subdomains moves hosts under the old one, and --https upgrades the scheme', async () => {
  const dir = folder({ 'a.json': site });
  try {
    const r = await call(['relink', '--domain', 'OLD.com', 'new.org', dir, '--include-subdomains', '--https']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /\nmoved 3 links in 1 doc\n$/);
    assert.deepEqual(hrefs(read(dir, 'a.json')), [
      'https://new.org/a?b=1#c',
      'https://new.org/img/boat.png',
      'https://api.new.org/v1/chart.png',
      'https://notold.com/x',
      'https://old.com.evil/y.png',
      './old.com/z.json',
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('relink --domain keeps user@ and port, and --json lists the changes', async () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Admin', marks: [{ type: 'link', href: 'http://me@old.com:8080/admin' }] }] }] };
  const dir = folder({ 'a.json': doc });
  const a = path.join(dir, 'a.json');
  try {
    const r = await call(['relink', '--domain', 'old.com', 'new.org', dir, '--json', '--dry-run']);
    assert.equal(r.status, 1, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), [{ file: a, path: '/blocks/0', from: 'http://me@old.com:8080/admin', to: 'http://me@new.org:8080/admin' }]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('relink --domain leaves a doc that would not validate as it is', async () => {
  const doc = { blocks: [{ type: 'image', src: 'https://old.com/a.png' }, { text: 'no type' }] };
  const dir = folder({ 'a.json': doc });
  try {
    const before = fs.readFileSync(path.join(dir, 'a.json'), 'utf8');
    const r = await call(['relink', '--domain', 'old.com', 'new.org', dir]);
    assert.equal(r.status, 2, r.stdout);
    assert.match(r.stderr, /left as it is, as after the change it would not validate/);
    assert.equal(fs.readFileSync(path.join(dir, 'a.json'), 'utf8'), before);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('relink --domain refuses hosts that are not bare, and flags that go only with it', async () => {
  for (const [args, words] of [
    [['relink', '--domain', 'https://old.com', 'new.org', 'a.json'], /bare host/],
    [['relink', '--domain', 'old.com', 'new.org/docs', 'a.json'], /bare host/],
    [['relink', '--domain', 'old.com'], /give the old host and the new one/],
    [['relink', '--domain', 'old.com', 'OLD.com', 'a.json'], /are the same/],
    [['relink', '--domain', 'old.com', 'new.org', 'a.json', '--write'], /--domain goes without --write/],
    [['relink', 'a', 'b', 'a.json', '--https'], /--https goes with --domain/],
    [['relink', 'a', 'b', 'a.json', '--include-subdomains'], /--include-subdomains goes with --domain/],
  ]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, words, args.join(' '));
  }
});
