// SPDX-License-Identifier: Apache-2.0
// portable-doc redact: each finding named by kind and path and never shown, -o writes the doc with
// [redacted ...] in place and the private section and links to it gone, --check exits 1, redact.allow
// keeps a string, and a 4 MB run is scanned in linear time. Synthetic docs and keys.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { redactDoc } from './commands/redact.js';
import { main } from './index.js';

const t = (value, marks) => ({ type: 'text', value, ...(marks ? { marks } : {}) });
const EMAIL = 'ana@harbour.example';
const PHONE = '+47 912 34 567';
const KEY = ['AKIA', 'IOSFODNN7', 'EXAMPLE'].join('');
const HEX = '0123456789abcdef'.repeat(2);
const DOC = {
  title: 'Harbour office',
  blocks: [
    { type: 'heading', level: 1, text: 'Harbour office' },
    { type: 'paragraph', content: [t(`Mail ${EMAIL} or call `), t(PHONE, ['bold']), t('. See '), t('the staff notes', [{ type: 'link', href: '#staff' }]), t('.')] },
    { type: 'code', lang: 'sh', code: `export AWS_KEY=${KEY}\ncurl -H "token: ${HEX}" https://example.com/` },
    { type: 'paragraph', content: [t('Build status is on '), { type: 'link', href: 'http://build.internal/status', children: [t('the build board')] }, t('.')] },
    { id: 'staff', type: 'section', role: 'private', blocks: [{ type: 'paragraph', text: 'Staff only: the gate code.' }] },
  ],
};
const SECRETS = [EMAIL, PHONE, KEY, HEX, 'build.internal', 'gate code'];

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-redact-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
fs.mkdirSync(path.join(tmp, '.git'));
const FILE = path.join(tmp, 'office.json');
fs.writeFileSync(FILE, JSON.stringify(DOC));

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (x) => void (r.stdout += x), stderr: (x) => void (r.stderr += x), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(['redact', ...args], io);
  return r;
}

test('redact names each finding by kind and path, never the text found', async () => {
  const r = await call([FILE, '--json']);
  assert.equal(r.status, 0, r.stderr);
  const rows = JSON.parse(r.stdout).map(({ path: at, kind }) => `${at} ${kind}`);
  assert.deepEqual(rows, [
    '/blocks/1/content/0/value email',
    '/blocks/1/content/1/value phone',
    '/blocks/2/code secret',
    '/blocks/2/code secret',
    '/blocks/3/content/1/href host',
    '/blocks/4 private',
  ]);
  const text = await call([FILE]);
  assert.match(text.stdout, /office\.json: \/blocks\/1\/content\/0\/value: email \(19 characters\)/);
  for (const secret of SECRETS) assert.ok(!r.stdout.includes(secret) && !text.stdout.includes(secret), `${secret} is printed`);
});

test('-o writes the doc with [redacted ...] in place, marks kept, the private section and links to it gone', async () => {
  const out = path.join(tmp, 'public', 'office.json');
  assert.equal((await call([FILE, '-o', out])).status, 0);
  const written = fs.readFileSync(out, 'utf8');
  for (const secret of SECRETS) assert.ok(!written.includes(secret), `${secret} is written`);
  const doc = JSON.parse(written);
  assert.deepEqual(doc.blocks[1].content.slice(0, 2), [t('Mail [redacted email] or call '), t('[redacted phone]', ['bold'])]);
  assert.deepEqual(doc.blocks[1].content[3], t('the staff notes', []), 'the link to the private section is plain words');
  assert.equal(doc.blocks[2].code, 'export AWS_KEY=[redacted secret]\ncurl -H "token: [redacted secret]" https://example.com/');
  assert.deepEqual(doc.blocks[3].content, [t('Build status is on '), t('the build board'), t('.')]);
  assert.equal(doc.blocks.length, 4);
  assert.deepEqual(JSON.parse(fs.readFileSync(FILE, 'utf8')), DOC, 'the input is left as it is');
});

test('--check exits 1 when anything would be redacted and writes nothing; --keep skips a kind', async () => {
  assert.equal((await call([FILE, '--check'])).status, 1);
  const clean = path.join(tmp, 'clean.json');
  fs.writeFileSync(clean, JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Tide tables at https://example.com/tides, call the office.' }] }));
  assert.equal((await call([clean, '--check'])).status, 0);
  const kept = JSON.parse((await call([FILE, '--json', '--keep', 'private,secret,host'])).stdout);
  assert.deepEqual(kept.map((f) => f.kind), ['email', 'phone']);
  assert.equal((await call([FILE, '--keep', 'names'])).status, 2);
});

test('portable-doc.json redact.allow keeps an address', async () => {
  const dir = path.join(tmp, 'allowed');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ redact: { allow: [EMAIL] } }));
  fs.writeFileSync(path.join(dir, 'office.json'), JSON.stringify(DOC));
  const rows = JSON.parse((await call([dir, '--json'])).stdout);
  assert.ok(!rows.some((f) => f.kind === 'email'));
  assert.equal(rows.length, 5);
});

test('a doc nested past the depth limit is refused, not passed or written with its deep text kept', async () => {
  let deep = { note: `write to ${EMAIL}` };
  for (let i = 0; i < 1001; i++) deep = { inner: deep };
  const file = path.join(tmp, 'deep.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'paragraph', text: 'Hello.', meta: deep }] }));
  const checked = await call([file, '--check']);
  assert.equal(checked.status, 2);
  assert.match(checked.stderr, /deep\.json: nested deeper than 1000 levels/);
  const out = path.join(tmp, 'deep-out.json');
  assert.equal((await call([file, '-o', out])).status, 2);
  assert.ok(!fs.existsSync(out), 'nothing is written');
});

test('a 4 MB run is scanned in linear time', () => {
  const MB = 1024 * 1024;
  const runs = ['a'.repeat(MB), `${'a.'.repeat(MB / 4)}@${'b-'.repeat(MB / 4)}`, '+1 '.repeat(MB / 3), `eyJ${'a'.repeat(MB)}`, 'http://'.repeat(MB / 7)];
  const text = runs.join(' ');
  assert.ok(text.length >= 4 * MB);
  const doc = { blocks: [{ type: 'paragraph', text }, { type: 'code', code: text }] };
  const { findings } = underBudget(3000, () => redactDoc(doc));
  assert.ok(Array.isArray(findings));
});
