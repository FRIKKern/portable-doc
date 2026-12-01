import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { csvRow } from './csv.js';
import { main } from './index.js';

const home = process.cwd();
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'csv-guard-')));
after(() => {
  process.chdir(home);
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function call(args, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

test('csvRow guards a text cell that starts a formula; numbers and plain cells stay as they are', () => {
  assert.equal(csvRow(['=1+1', '-x', '\tcmd', 3, 'plain']), "'=1+1,'-x,'\tcmd,3,plain\r\n");
  assert.equal(csvRow(['\r=1', '@a,b', -2]), "\"'\r=1\",\"'@a,b\",-2\r\n");
});

test('stats --csv guards a file name that starts with =', async () => {
  const dir = path.join(tmp, 'shared');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, '=HYPERLINK(1).json'), JSON.stringify({ blocks: [{ type: 'paragraph', text: 'boat' }] }));
  process.chdir(dir);
  let r;
  try {
    r = await call(['stats', '--csv', '.']);
  } finally {
    process.chdir(home);
  }
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.split('\r\n')[1], "'=HYPERLINK(1).json,1,1,1,0,0,0");
});

test('links --csv guards a link whose text starts with a tab', async () => {
  const doc = { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: '\t=cmd', marks: [{ type: 'link', href: 'https://a.example' }] }] }] };
  const r = await call(['links', '--csv'], JSON.stringify(doc));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "file,href,text,path\r\n<stdin>,https://a.example,'\t=cmd,/blocks/0\r\n");
});
