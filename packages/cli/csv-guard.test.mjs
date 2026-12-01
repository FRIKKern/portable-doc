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

test('csvRow prefixes formula-leading text cells with a quote mark, numbers and plain cells as is', () => {
  assert.equal(csvRow(['=1+1', '-x', '\tcmd', 3, 'plain']), "'=1+1,'-x,'\tcmd,3,plain\r\n");
  assert.equal(csvRow(['+a', '@b', '\rc', -1]), "'+a,'@b,\"'\rc\",-1\r\n");
});

test('stats --csv guards a file name that starts with =', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-guard-'));
  const name = '=HYPERLINK(1).json';
  fs.writeFileSync(path.join(dir, name), JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Tides.' }] }));
  const back = process.cwd();
  process.chdir(dir);
  try {
    const r = await call(['stats', '--csv', name]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.split('\r\n')[1].split(',')[0], `'${name}`);
  } finally {
    process.chdir(back);
    fs.rmSync(dir, { recursive: true });
  }
});

test('links --csv guards a link whose text starts with a tab', async () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: '\tcmd', marks: [{ type: 'link', href: 'https://a.example' }] }] }] };
  const r = await call(['links', '--csv'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "file,href,text,path\r\n<stdin>,https://a.example,'\tcmd,/blocks/0\r\n");
});
