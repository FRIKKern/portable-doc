import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { csvRow } from './csv.js';
import { main } from './index.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const words = (n) => Array.from({ length: n }, () => 'boat').join(' ');
const doc = (n) => ({ blocks: [{ type: 'heading', level: 2, text: 'Tides' }, { type: 'paragraph', text: words(n) }] });
const HEADER = 'file,words,minutes,blocks,headings,links,images\r\n';

test('stats --csv prints a header, one row per doc in file-name order and a total row', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-csv-'));
  const file = (name) => path.join(dir, name);
  fs.writeFileSync(file('tides.json'), JSON.stringify(doc(299)));
  fs.writeFileSync(file('harbour.json'), JSON.stringify(doc(9)));

  const r = await call(['stats', '--csv', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    HEADER + `${file('harbour.json')},10,1,2,1,0,0\r\n` + `${file('tides.json')},300,2,2,1,0,0\r\n` + 'total,310,2,4,2,0,0\r\n',
  );

  const top = await call(['stats', '--csv', '--top', '1', dir]);
  assert.equal(top.status, 0, top.stderr);
  assert.equal(top.stdout, HEADER + `${file('tides.json')},300,2,2,1,0,0\r\n` + 'total,310,2,4,2,0,0\r\n');

  const one = await call(['stats', '--csv', file('harbour.json')]);
  assert.equal(one.status, 0, one.stderr);
  assert.equal(one.stdout, HEADER + `${file('harbour.json')},10,1,2,1,0,0\r\n`);
});

test('stats --csv quotes a file name holding a comma, and an unreadable doc gets no row', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-csv-quote-'));
  const odd = path.join(dir, 'a,b.json');
  fs.writeFileSync(odd, JSON.stringify(doc(9)));
  fs.writeFileSync(path.join(dir, 'broken.json'), '{ not json');

  const r = await call(['stats', '--csv', dir]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /broken\.json/);
  assert.equal(r.stdout, HEADER + `"${odd}",10,1,2,1,0,0\r\n` + 'total,10,1,2,1,0,0\r\n');
  assert.equal(csvRow(['say "hi"', 'line\nbreak', 3]), '"say ""hi""","line\nbreak",3\r\n');
});

test('stats --csv with --json or --sections is a usage error', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-csv-usage-'));
  const one = path.join(dir, 'harbour.json');
  fs.writeFileSync(one, JSON.stringify(doc(9)));
  for (const other of ['--json', '--sections']) {
    const r = await call(['stats', '--csv', other, one]);
    assert.equal(r.status, 2, other);
    assert.equal(r.stdout, '', other);
  }
});
