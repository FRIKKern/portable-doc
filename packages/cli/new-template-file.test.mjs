import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';
import { today } from './template-file.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (value) => [{ type: 'text', value }];

function inTmp(body) {
  return async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-new-template-file-'));
    try {
      await body(dir);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('new --template FILE fills {{title}} in its heading and {{date}} in meta, and the doc passes validate', inTmp(async (dir) => {
  const template = path.join(dir, 'meeting.json');
  fs.writeFileSync(template, JSON.stringify({
    title: '{{title}}',
    meta: { date: '{{date}}' },
    blocks: [{ type: 'heading', level: 1, content: text('{{title}} ({{date}})') }, { type: 'paragraph', content: text('Agenda') }],
  }));
  const out = path.join(dir, 'notes.json');
  const before = today();
  const r = await call(['new', out, '--template', template, '--title', 'Weekly sync']);
  const after = today();
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
  const doc = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.deepEqual(validate(doc), { ok: true });
  assert.equal(doc.title, 'Weekly sync');
  assert.match(doc.meta.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok([before, after].includes(doc.meta.date), doc.meta.date);
  assert.equal(doc.blocks[0].content[0].value, `Weekly sync (${doc.meta.date})`);
  const valid = await call(['validate', out]);
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
}));

test('new --template FILE that does not validate once filled exits 2 and writes nothing', inTmp(async (dir) => {
  const template = path.join(dir, 'broken.json');
  fs.writeFileSync(template, JSON.stringify({ title: '{{title}}', blocks: [{ type: 'heading', level: 9, content: text('{{title}}') }] }));
  const out = path.join(dir, 'notes.json');
  const r = await call(['new', out, '--template', template]);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /does not pass validate; nothing written/);
  assert.equal(fs.existsSync(out), false);
}));

test('new --template with a missing file exits 2 naming it', inTmp(async (dir) => {
  const template = path.join(dir, 'missing.json');
  const out = path.join(dir, 'notes.json');
  const r = await call(['new', out, '--template', template]);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.ok(r.stderr.includes(template), r.stderr);
  assert.equal(fs.existsSync(out), false);
}));

test('new --template guide still writes the built-in guide', async () => {
  const r = await call(['new', '--template', 'guide', '--title', 'Setup']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.title, 'Setup');
  assert.deepEqual(validate(doc), { ok: true });
});
