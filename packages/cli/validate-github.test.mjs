// SPDX-License-Identifier: Apache-2.0
// validate --github and explain --github print each error as a GitHub Actions
// ::error annotation on its file, escaped as GitHub's workflow commands ask.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { githubError } from './check.js';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-github-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const put = (name, text) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, text);
  return file;
};

const broken = put('broken.json', JSON.stringify({ blocks: [{ type: 'nope' }, { type: 'gone' }] }));
const good = put('good.json', JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Hello.' }] }));

test('validate --github prints one escaped ::error line per error', async () => {
  const r = await call(['validate', '--github', good, broken]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, '');
  assert.equal(
    r.stdout,
    [
      `${good}: ok`,
      `::error file=${broken},title=unknown_block_type::/blocks/0/type: "nope" is not a PortableDoc block type`,
      `::error file=${broken},title=unknown_block_type::/blocks/1/type: "gone" is not a PortableDoc block type`,
      '',
    ].join('\n'),
  );

  // A message holding a comma, a newline and a percent sign; a file and a title holding a comma and a colon.
  assert.equal(githubError({ file: 'x.json', title: 'c' }, 'one, two\r\nthree 100%'), '::error file=x.json,title=c::one, two%0D%0Athree 100%25');
  assert.equal(githubError({ file: 'a,b:c.json', title: 'x,y' }, 'm'), '::error file=a%2Cb%3Ac.json,title=x%2Cy::m');
  const comma = put('a,b.json', JSON.stringify({ blocks: [{ type: 'nope' }] }));
  const c = await call(['validate', '--github', comma]);
  assert.equal(c.status, 1, c.stderr);
  assert.equal(c.stdout, `::error file=${comma.replace(',', '%2C')},title=unknown_block_type::/blocks/0/type: "nope" is not a PortableDoc block type\n`);

  const both = await call(['validate', '--github', '--json', broken]);
  assert.equal(both.status, 2);
  assert.equal(both.stdout, '');
  assert.match(both.stderr, /--github and --json cannot be used together/);
});

test('validate --github gives a file that cannot be loaded one ::error line, and exits 2', async () => {
  const missing = path.join(tmp, 'missing.json');
  const bad = put('bad.json', '{ not json');
  const r = await call(['validate', '--github', missing, bad]);
  assert.equal(r.status, 2);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 2, r.stdout);
  assert.equal(lines[0], `::error file=${missing},title=read::no such file`);
  assert.match(lines[1], new RegExp(`^::error file=${bad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')},title=json(,line=\\d+,col=\\d+)?::.`));
});

test('explain --github puts each explanation in one ::error line, its lines joined by %0A', async () => {
  const r = await call(['explain', '--github', broken]);
  assert.equal(r.status, 1, r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines.length, 2, r.stdout);
  for (const [i, line] of lines.entries()) {
    assert.ok(line.startsWith(`::error file=${broken},title=unknown_block_type::unknown_block_type at /blocks/${i}/type`), line);
    assert.match(line, /%0A/);
  }
  assert.equal((await call(['explain', '--github', '--json', broken])).status, 2);
});
