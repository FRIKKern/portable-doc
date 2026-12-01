import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { csvField as cell } from './csv.js';

async function call(args, input) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const linked = (href, value) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });

const harbour = { blocks: [linked('https://a.example', 'Say "hi", then go'), linked('./b.json', '=SUM(A1)')] };
const tides = { blocks: [{ type: 'paragraph', text: 'Tides.' }, linked('https://a.example', '@tides')] };

function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-csv-'));
  fs.writeFileSync(path.join(dir, 'harbour.json'), JSON.stringify(harbour));
  fs.writeFileSync(path.join(dir, 'tides.json'), JSON.stringify(tides));
  return { dir, h: path.join(dir, 'harbour.json'), t: path.join(dir, 'tides.json') };
}

test('links --csv prints a header and one RFC 4180 row per link, quotes doubled and formulas defused', async () => {
  const { dir, h, t } = folder();
  const r = await call(['links', '--csv', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    ['file,href,text,path', `${h},https://a.example,"Say ""hi"", then go",/blocks/0`, `${h},./b.json,'=SUM(A1),/blocks/1`, `${t},https://a.example,'@tides,/blocks/1`, ''].join('\r\n'),
  );
  fs.rmSync(dir, { recursive: true });
});

test('links --by-address --csv prints href, count, files rows, most used first', async () => {
  const { dir, h, t } = folder();
  const r = await call(['links', '--by-address', '--csv', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, ['href,count,files', `https://a.example,2,"${h}, ${t}"`, `./b.json,1,${h}`, ''].join('\r\n'));
  fs.rmSync(dir, { recursive: true });
});

test('links --csv on a doc from stdin, and with --json or --check a usage error', async () => {
  const one = await call(['links', '--csv'], JSON.stringify({ blocks: [linked('-1', '+x')] }));
  assert.equal(one.status, 0, one.stderr);
  assert.equal(one.stdout, "file,href,text,path\r\n<stdin>,'-1,'+x,/blocks/0\r\n");

  const json = await call(['links', '--csv', '--json'], '{"blocks":[]}');
  assert.equal(json.status, 2);
  assert.match(json.stderr, /--csv and --json cannot be used together/);

  const check = await call(['links', '--csv', '--check'], '{"blocks":[]}');
  assert.equal(check.status, 2);
  assert.match(check.stderr, /--csv and --check cannot be used together/);
});

test('links --csv defuses a cell that starts with a tab or a carriage return', async () => {
  assert.equal(cell('\t=1+1'), "'\t=1+1");
  assert.equal(cell('\r=1+1'), "\"'\r=1+1\"");
  const r = await call(['links', '--csv'], JSON.stringify({ blocks: [linked('\t=1+1', 'tab'), linked('\r=1+1', 'return')] }));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, "file,href,text,path\r\n<stdin>,'\t=1+1,tab,/blocks/0\r\n<stdin>,\"'\r=1+1\",return,/blocks/1\r\n");
});
