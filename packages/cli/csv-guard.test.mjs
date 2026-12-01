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

test('csvRow prefixes a formula-leading text with \', leaves numbers bare and plain text as is', () => {
  assert.equal(csvRow(['=1+1', '-x', '\tcmd', '+y', '@z', 3, -1, 'plain']), "'=1+1,'-x,'\tcmd,'+y,'@z,3,-1,plain\r\n");
  assert.equal(csvRow(['\r=1', '=a,b']), "\"'\r=1\",\"'=a,b\"\r\n");
});

test('stats --csv shows a file name that starts like a formula, not runs it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csv-guard-'));
  fs.writeFileSync(path.join(dir, '=HYPERLINK(1).json'), JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Tides.' }] }));
  // Named from inside its folder, the file name is the cell's whole text.
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    const s = await call(['stats', '--csv', '=HYPERLINK(1).json']);
    assert.equal(s.status, 0, s.stderr);
    assert.equal(s.stdout.split('\r\n')[1].split(',')[0], "'=HYPERLINK(1).json");
  } finally {
    process.chdir(cwd);
  }
});

test('links --csv guards a link whose text starts with a tab', async () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: '\tcmd', marks: [{ type: 'link', href: 'https://a.example' }] }] }] };
  const r = await call(['links', '--csv'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "file,href,text,path\r\n<stdin>,https://a.example,'\tcmd,/blocks/0\r\n");
});
