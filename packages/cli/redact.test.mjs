// SPDX-License-Identifier: Apache-2.0
// portable-doc redact: finds emails, phone numbers, keys and tokens, internal hosts and private blocks,
// names each by kind and path without printing it, and writes the doc with them taken out.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { main } from './index.js';
import { redact } from './redact-core.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const KEY = 'AKIAIOSFODNN7EXAMPLE';
const HEX = '3f786850e387550fdab836ed7e6dc881de23001b';
const LEAKY = {
  title: 'Crew',
  blocks: [
    { type: 'paragraph', content: [t('Ask skipper@harbour.example or call +47 912 34 567.', ['strong'])] },
    { type: 'code', lang: 'sh', code: `export AWS_KEY=${KEY}\ncurl -H "X-Token: ${HEX}" https://example.com/` },
    { type: 'paragraph', content: [t('Builds run on '), t('the CI', [{ type: 'link', href: 'http://build.internal/jobs' }]), t('; see '), { type: 'link', href: '#gate-codes', children: [t('the gate codes')] }, t('.')] },
    { id: 'staff', type: 'section', role: 'private', blocks: [{ type: 'heading', level: 2, text: 'Gate codes' }, { type: 'paragraph', text: 'The gate code is 4411.' }] },
    { type: 'paragraph', text: 'Moor at the north pier.' },
  ],
};

/** A temp folder holding docs/leaky.json and docs/clean.json, and `config` as portable-doc.json when given. */
function folder(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'redact-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs', 'leaky.json'), JSON.stringify(LEAKY));
  fs.writeFileSync(path.join(dir, 'docs', 'clean.json'), JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Moor at the north pier.' }] }));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  return dir;
}

async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(['redact', ...args], io);
  } finally {
    process.chdir(back);
  }
  return r;
}

test('each finding is named by kind and path, with its length, and never printed', async () => {
  const r = await call(folder(), ['docs/leaky.json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trimEnd().split('\n'), [
    'docs/leaky.json: /blocks/0/content/0/value: email (23 characters)',
    'docs/leaky.json: /blocks/0/content/0/value: phone (14 characters)',
    'docs/leaky.json: /blocks/1/code: secret (20 characters)',
    'docs/leaky.json: /blocks/1/code: secret (40 characters)',
    'docs/leaky.json: /blocks/2/content/1/marks/0: host (26 characters)',
    'docs/leaky.json: /blocks/2/content/3/href: private (11 characters)',
    `docs/leaky.json: /blocks/3: private (${JSON.stringify(LEAKY.blocks[3]).length} characters)`,
  ]);
  for (const secret of ['skipper', '912 34', KEY, HEX, 'build.internal', '4411']) assert.ok(!r.stdout.includes(secret), secret);
  const json = await call(folder(), ['docs/leaky.json', '--json']);
  assert.deepEqual(JSON.parse(json.stdout).map((f) => f.kind), ['email', 'phone', 'secret', 'secret', 'host', 'private', 'private']);
});

test('-o writes the doc with [redacted kind] in place, marks kept, and the private section and links to it gone', async () => {
  const dir = folder();
  const r = await call(dir, ['docs/leaky.json', '-o', 'public/leaky.json']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'public', 'leaky.json'), 'utf8'));
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks[0].content, [t('Ask [redacted email] or call [redacted phone].', ['strong'])]);
  assert.equal(doc.blocks[1].code, 'export AWS_KEY=[redacted secret]\ncurl -H "X-Token: [redacted secret]" https://example.com/');
  assert.deepEqual(doc.blocks[2].content, [t('Builds run on '), t('the CI'), t('; see '), t('the gate codes'), t('.')]);
  assert.deepEqual(doc.blocks.slice(3), [LEAKY.blocks[4]]);
  // The doc read is left as it was.
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'docs', 'leaky.json'), 'utf8')), LEAKY);
});

test('a folder writes a folder; --check writes nothing and exits 1 on a finding, 0 on none', async () => {
  const dir = folder();
  assert.equal((await call(dir, ['docs', '-o', 'out'])).status, 0);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'out')).sort(), ['clean.json', 'leaky.json']);
  const check = await call(dir, ['docs', '--check']);
  assert.equal(check.status, 1);
  assert.match(check.stdout, /docs\/leaky\.json: \/blocks\/3: private/);
  assert.deepEqual([(await call(dir, ['docs/clean.json', '--check'])).status, (await call(dir, ['docs/clean.json'])).stdout], [0, 'nothing to redact\n']);
  assert.equal((await call(dir, ['docs', '--check', '-o', 'out'])).status, 2);
});

test('redact.allow keeps an address and --keep a kind; an unknown kind is a usage error', async () => {
  const allowed = await call(folder({ redact: { allow: ['Skipper@harbour.example', 'build.internal'] } }), ['docs/leaky.json', '--json']);
  assert.deepEqual(JSON.parse(allowed.stdout).map((f) => f.kind), ['phone', 'secret', 'secret', 'private', 'private']);
  const kept = await call(folder(), ['docs/leaky.json', '--keep', 'private,secret', '--json']);
  assert.deepEqual(JSON.parse(kept.stdout).map((f) => f.kind), ['email', 'phone', 'host']);
  const wrong = await call(folder(), ['docs/leaky.json', '--keep', 'names']);
  assert.equal(wrong.status, 2);
  assert.match(wrong.stderr, /--keep takes email, phone, secret, host, private, not names/);
  assert.equal((await call(folder({ redact: { allow: 'x' } }), ['docs/leaky.json'])).status, 2);
});

test('a 4 MB run of text and of code checks in time in step with its length', () => {
  const run = 'a@b.c 1-2-3 x.y.internal AKIA eyJ ab12 +4'.repeat(100_000);
  const doc = { blocks: [{ type: 'paragraph', text: run }, { type: 'code', code: 'a'.repeat(4 * 1024 * 1024) }, { type: 'code', code: `${'a@'.repeat(2 * 1024 * 1024)}` }] };
  const { findings } = underBudget(6000, () => redact(doc));
  assert.ok(findings.length >= 100_000, `${findings.length} findings`);
});
