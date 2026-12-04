// SPDX-License-Identifier: Apache-2.0
// check --github prints each validate, lint and links problem as a GitHub Actions
// annotation on its file, then a ::notice with the counts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-github-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });

/** A folder under the temp folder holding `docs`, a map from file name to doc. */
function folder(name, docs) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  for (const [file, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, file), JSON.stringify(doc));
  return dir;
}

test('check --github prints validate as ::error, lint and links as ::warning, then a ::notice with the counts', async () => {
  const dir = folder('broken', {
    'a-type.json': { blocks: [{ type: 'nope' }] },
    'b-alt.json': { blocks: [{ type: 'image', src: 'https://example.com/harbour.png' }] },
    'c-link.json': { blocks: [linked('the guide', './missing.json')] },
  });
  const r = await call(['check', '--github', dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, '');
  const lines = r.stdout.trimEnd().split('\n');
  const errors = lines.filter((l) => l.startsWith('::error '));
  // How many errors the unknown type gives is validate's own business; each is on its file.
  assert.ok(errors.length >= 1, r.stdout);
  assert.ok(errors.every((l) => l.startsWith(`::error file=${path.join(dir, 'a-type.json')},title=validate `)), r.stdout);
  assert.ok(errors.some((l) => l.startsWith(`::error file=${path.join(dir, 'a-type.json')},title=validate unknown_block_type::/blocks/0`)), r.stdout);
  assert.deepEqual(
    lines.filter((l) => l.startsWith('::warning ')),
    [
      `::warning file=${path.join(dir, 'b-alt.json')},title=lint image-alt::/blocks/0: the image has no alt text; say what it shows in alt`,
      `::warning file=${path.join(dir, 'c-link.json')},title=links missing::/blocks/0: ./missing.json is not there`,
    ],
  );
  const n = errors.length;
  assert.equal(lines.length, n + 3, r.stdout);
  assert.equal(lines.at(-1), `::notice title=check::validate: ${n} problem${n === 1 ? '' : 's'}; lint: 1 problem; links: 1 problem`);
});

test('check --github escapes a comma in the file and a comma and a newline in the message', async () => {
  const dir = folder('escape', { 'a,b.json': { blocks: [linked('the guide', './one, two\nthree.json')] } });
  const r = await call(['check', '--github', '--skip', 'validate,lint', dir]);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(
    r.stdout,
    `::warning file=${path.join(dir, 'a,b.json').replaceAll(',', '%2C').replaceAll(':', '%3A')},title=links missing::/blocks/0: ./one, two\\u000athree.json is not there\n` +
      '::notice title=check::links: 1 problem\n',
  );
});

test('check --github on a clean folder prints only the notice and exits 0', async () => {
  const dir = folder('clean', { 'a.json': { blocks: [linked('the fuel dock', './b.json')] }, 'b.json': { blocks: [linked('the harbour', './a.json')] } });
  const r = await call(['check', '--github', dir]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout, '::notice title=check::validate: 0 problems; lint: 0 problems; links: 0 problems\n');
});

test('check --github --json is a usage error, exit 2', async () => {
  const r = await call(['check', '--github', '--json', tmp]);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /--github and --json cannot be used together/);
});
