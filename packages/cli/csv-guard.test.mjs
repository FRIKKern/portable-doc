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

test('csvRow guards a text cell with a formula lead, leaves numbers and plain text bare', () => {
  assert.equal(csvRow(['=1+1', '-x', '\tcmd', 3, -1, 'plain']), "'=1+1,'-x,'\tcmd,3,-1,plain\r\n");
  assert.equal(csvRow(['@a', '+b', '\rc']), "'@a,'+b,\"'\rc\"\r\n");
});

test('stats --csv guards a file name that starts with =', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-guard-'));
  const name = '=HYPERLINK(1).json';
  fs.writeFileSync(path.join(dir, name), JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Tides.' }] }));
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    const r = await call(['stats', '--csv', name]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.split('\r\n')[1], `'${name},1,1,1,0,0,0`);
  } finally {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true });
  }
});

// links trims link text, so the tab lead is reached through the href, which it keeps as is.
test('links --csv guards a link whose href starts with a tab', async () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'go', marks: [{ type: 'link', href: '\t=cmd()' }] }] }] };
  const r = await call(['links', '--csv'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "file,href,text,path\r\n<stdin>,'\t=cmd(),go,/blocks/0\r\n");
});
