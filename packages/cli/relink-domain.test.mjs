import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const link = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'See', marks: [{ type: 'link', href }] }] });
const node = (href) => ({ type: 'paragraph', content: [{ type: 'link', href, children: [{ type: 'text', value: 'there' }] }] });
const image = (src) => ({ type: 'image', src, alt: 'Logo' });
const guide = { title: 'Guide', blocks: [link('http://Docs.Old.com/a?b=1#c'), link('https://docs.old.com.evil/x'), link('./notes.json')] };
const notes = { title: 'Notes', blocks: [image('https://docs.old.com/logo.png?v=2'), image('https://api.docs.old.com/x.png'), node('https://xdocs.old.com/')] };

test('relink --domain moves links on a host to a new one, keeping path, query and fragment, and fetches nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relink-domain-'));
  const fetched = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    fetched.push(String(url));
    throw new Error('relink --domain must not fetch');
  };
  try {
    const at = (name) => path.join(dir, name);
    const reset = () => {
      fs.writeFileSync(at('guide.json'), JSON.stringify(guide));
      fs.writeFileSync(at('notes.json'), JSON.stringify(notes));
    };
    const read = (name) => JSON.parse(fs.readFileSync(at(name), 'utf8'));
    reset();
    const before = [fs.readFileSync(at('guide.json'), 'utf8'), fs.readFileSync(at('notes.json'), 'utf8')];
    const lines =
      `${at('guide.json')}: /blocks/0: http://Docs.Old.com/a?b=1#c -> http://docs.new.com/a?b=1#c\n` +
      `${at('notes.json')}: /blocks/0: https://docs.old.com/logo.png?v=2 -> https://docs.new.com/logo.png?v=2\n`;

    const dry = await call(['relink', '--domain', 'docs.old.com', 'docs.new.com', dir, '--dry-run']);
    assert.equal(dry.status, 1, dry.stderr);
    assert.equal(dry.stdout, `${lines}would move 2 links in 2 docs\n`);
    assert.deepEqual([fs.readFileSync(at('guide.json'), 'utf8'), fs.readFileSync(at('notes.json'), 'utf8')], before);

    const json = await call(['relink', '--domain', 'DOCS.OLD.COM', 'docs.new.com', dir, '--dry-run', '--json']);
    assert.equal(json.status, 1, json.stderr);
    assert.deepEqual(JSON.parse(json.stdout), [
      { file: at('guide.json'), path: '/blocks/0', from: 'http://Docs.Old.com/a?b=1#c', to: 'http://docs.new.com/a?b=1#c' },
      { file: at('notes.json'), path: '/blocks/0', from: 'https://docs.old.com/logo.png?v=2', to: 'https://docs.new.com/logo.png?v=2' },
    ]);

    const r = await call(['relink', '--domain', 'docs.old.com', 'docs.new.com', dir]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `${lines}moved 2 links in 2 docs\n`);
    assert.deepEqual(read('guide.json'), { ...guide, blocks: [link('http://docs.new.com/a?b=1#c'), ...guide.blocks.slice(1)] });
    assert.deepEqual(read('notes.json'), { ...notes, blocks: [image('https://docs.new.com/logo.png?v=2'), ...notes.blocks.slice(1)] });

    const again = await call(['relink', '--domain', 'docs.old.com', 'docs.new.com', dir]);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(again.stdout, 'no link on docs.old.com\n');

    reset();
    const sub = await call(['relink', '--domain', 'docs.old.com', 'docs.new.com', dir, '--include-subdomains', '--https']);
    assert.equal(sub.status, 0, sub.stderr);
    assert.match(sub.stdout, /moved 3 links in 2 docs\n$/);
    assert.deepEqual(read('guide.json'), { ...guide, blocks: [link('https://docs.new.com/a?b=1#c'), ...guide.blocks.slice(1)] });
    assert.deepEqual(read('notes.json'), { ...notes, blocks: [image('https://docs.new.com/logo.png?v=2'), image('https://api.docs.new.com/x.png'), notes.blocks[2]] });

    for (const [args, message] of [
      [['--domain', 'docs.old.com', dir], /bare host/],
      [['--domain', 'https://docs.old.com', 'docs.new.com', dir], /bare host/],
      [['--domain', 'docs.old.com', 'Docs.Old.com', dir], /two different hosts/],
      [['--domain', 'docs.old.com', 'docs.new.com'], /give files or folders/],
      [['--domain', 'docs.old.com', 'docs.new.com', dir, '--write'], /--domain goes without --write/],
      [['./a.json', './b.json', dir, '--https'], /--https goes with --domain/],
    ]) {
      const bad = await call(['relink', ...args]);
      assert.equal(bad.status, 2, args.join(' '));
      assert.match(bad.stderr, message);
    }
    assert.deepEqual(fetched, []);
  } finally {
    globalThis.fetch = realFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
