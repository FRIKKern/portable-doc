import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const site = 'https://a.example';
const doc = {
  blocks: [
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Install' }] },
    { type: 'paragraph', content: [{ type: 'link', href: site, children: [{ type: 'text', value: site }] }] },
    { type: 'heading', level: 2, content: [{ type: 'text', value: 'Install' }] },
    { type: 'paragraph', content: [{ type: 'link', href: site, children: [{ type: 'text', value: 'The harbour site' }] }] },
  ],
};

function file() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-rules-'));
  const at = path.join(dir, 'notes.json');
  fs.writeFileSync(at, JSON.stringify(doc));
  return at;
}

test('lint flags a repeated heading anchor, naming both paths, and a link whose words are its address', async () => {
  const at = file();
  const r = await call(['lint', at]);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.split('\n').filter(Boolean);
  const dup = lines.filter((l) => l.includes(': duplicate-anchor at '));
  assert.equal(dup.length, 1, r.stdout);
  assert.match(dup[0], /duplicate-anchor at \/blocks\/2: .*#install.*\/blocks\/0/);
  assert.deepEqual(
    lines.filter((l) => l.includes(': bare-url at ')),
    [`${at}: bare-url at /blocks/1: the link to ${site} shows the address as its words; give it words that say where it goes`],
  );
  const json = await call(['lint', '--json', at]);
  assert.deepEqual(JSON.parse(json.stdout).map((p) => [p.rule, p.path]), [['duplicate-anchor', '/blocks/2'], ['bare-url', '/blocks/1']]);
});

test('lint --ignore leaves the named rules out; an unknown rule is a usage error listing the rules', async () => {
  const at = file();
  const quiet = await call(['lint', '--ignore', 'bare-url,duplicate-anchor', at]);
  assert.equal(quiet.status, 0, quiet.stderr);
  assert.equal(quiet.stdout, '');

  const one = await call(['lint', '--ignore=bare-url', at]);
  assert.equal(one.status, 1, one.stderr);
  assert.match(one.stdout, /duplicate-anchor/);
  assert.doesNotMatch(one.stdout, /bare-url/);

  const nope = await call(['lint', '--ignore', 'nope', at]);
  assert.equal(nope.status, 2);
  assert.equal(nope.stdout, '');
  assert.match(nope.stderr, /unknown rule nope in --ignore; the rules: heading-jump, image-alt, link-words, empty-paragraph, duplicate-anchor, linked-heading-id, bare-url/);
});

test('headings with different anchors and a link with its own words are not flagged', async () => {
  const r = await call(['lint'], JSON.stringify({ blocks: [doc.blocks[0], { ...doc.blocks[2], content: [{ type: 'text', value: 'Install again' }] }, doc.blocks[3]] }));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
});
