// links --check --root <folder> looks up /paths from that folder; without --root they stay skipped.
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

const heading = (value) => ({ type: 'heading', level: 2, content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });

function site() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-root-'));
  fs.mkdirSync(path.join(dir, 'guide'));
  fs.writeFileSync(path.join(dir, 'guide', 'setup.json'), JSON.stringify({ blocks: [heading('Install')] }));
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify({ blocks: [linked('/guide/setup.json#install'), linked('/guide/setp.json'), linked('//cdn.example/x')] }));
  return dir;
}

test('links --check --root looks up /paths from the folder, with did-you-mean; //host links stay skipped', async () => {
  const dir = site();
  const r = await call(['links', '--check', dir, '--root', dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(
    r.stdout,
    `${path.join(dir, 'index.json')}: missing /guide/setp.json at /blocks/1; did you mean /guide/setup.json?\n` +
      '2 relative or #name links checked, 1 missing; 1 other link skipped (URLs, //hosts, mailto:, tel:, data:)\n',
  );
  const json = JSON.parse((await call(['links', '--check', '--json', dir, `--root=${dir}`])).stdout);
  assert.deepEqual(json.missing, [{ file: path.join(dir, 'index.json'), href: '/guide/setp.json', path: '/blocks/1', near: '/guide/setup.json' }]);
  assert.equal(json.checked, 2);
  assert.equal(json.skipped, 1);
  fs.rmSync(dir, { recursive: true });
});

test('links --check without --root skips every /path; --root a file, or without --check, is a usage error', async () => {
  const dir = site();
  const r = await call(['links', '--check', dir]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '0 relative or #name links checked, 0 missing; 3 other links skipped (URLs, /paths, mailto:, tel:, data:)\n');
  const file = await call(['links', '--check', dir, '--root', path.join(dir, 'index.json')]);
  assert.equal(file.status, 2);
  assert.match(file.stderr, /--root .* is not a folder/);
  const alone = await call(['links', dir, '--root', dir]);
  assert.equal(alone.status, 2);
  assert.match(alone.stderr, /--root works only with --check/);
  fs.rmSync(dir, { recursive: true });
});
