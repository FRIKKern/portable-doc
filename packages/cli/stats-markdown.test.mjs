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

const words = (n) => Array.from({ length: n }, () => 'boat').join(' ');
const doc = (n) => ({ blocks: [{ type: 'heading', level: 2, text: 'Tides' }, { type: 'paragraph', text: words(n) }] });
const HEAD = '| File | Words | Minutes | Blocks | Headings | Links | Images |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: |\n';
const escaped = (file) => file.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-markdown-'));
  fs.writeFileSync(path.join(dir, 'a|b.json'), JSON.stringify(doc(299)));
  fs.writeFileSync(path.join(dir, 'harbour.json'), JSON.stringify(doc(9)));
  return { dir, ab: escaped(path.join(dir, 'a|b.json')), harbour: escaped(path.join(dir, 'harbour.json')) };
}

test('stats --markdown prints a header, one row per doc with | escaped, then a bold Total row', async () => {
  const { dir, ab, harbour } = folder();
  const r = await call(['stats', '--markdown', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, HEAD + `| ${ab} | 300 | 2 | 2 | 1 | 0 | 0 |\n| ${harbour} | 10 | 1 | 2 | 1 | 0 | 0 |\n| **Total** | 310 | 2 | 4 | 2 | 0 | 0 |\n`);
  fs.rmSync(dir, { recursive: true });
});

test('stats --markdown --top 1 keeps the longest doc, then the total of every doc', async () => {
  const { dir, ab } = folder();
  const r = await call(['stats', '--markdown', '--top', '1', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, HEAD + `| ${ab} | 300 | 2 | 2 | 1 | 0 | 0 |\n| **Total** | 310 | 2 | 4 | 2 | 0 | 0 |\n`);
  fs.rmSync(dir, { recursive: true });
});

test('stats --markdown on one doc has no total; --sections adds indented rows', async () => {
  const one = await call(['stats', '--markdown'], JSON.stringify(doc(9)));
  assert.equal(one.status, 0, one.stderr);
  assert.equal(one.stdout, HEAD + '| <stdin> | 10 | 1 | 2 | 1 | 0 | 0 |\n');

  const sections = await call(['stats', '--markdown', '--sections'], JSON.stringify(doc(9)));
  assert.equal(sections.status, 0, sections.stderr);
  assert.equal(sections.stdout, HEAD + '| <stdin> | 10 | 1 | 2 | 1 | 0 | 0 |\n| &emsp;Tides | 10 | 1 | 2 |  |  |  |\n');
});

test('stats --markdown with --csv or --json is a usage error', async () => {
  const csv = await call(['stats', '--markdown', '--csv'], '{"blocks":[]}');
  assert.equal(csv.status, 2);
  assert.match(csv.stderr, /--markdown cannot be used with --csv/);

  const json = await call(['stats', '--markdown', '--json'], '{"blocks":[]}');
  assert.equal(json.status, 2);
  assert.match(json.stderr, /--markdown cannot be used with --json/);
});
