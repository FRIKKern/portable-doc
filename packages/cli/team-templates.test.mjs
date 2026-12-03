import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { main } from './index.js';
import { MAX_TEMPLATES } from './team-templates.js';
import { today } from './template-file.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const text = (value) => [{ type: 'text', value }];
const RUNBOOK = {
  title: '{{title}}',
  meta: { date: '{{date}}' },
  blocks: [
    { type: 'heading', level: 1, content: text('{{title}}') },
    { type: 'paragraph', content: text('Written {{date}}.') },
  ],
};

// A repo (a .git folder stops the config search) with portable-doc.json naming "templates", run from a folder under it.
function inRepo(body, files = { 'runbook.json': RUNBOOK }) {
  return async () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pd-team-templates-')));
    const back = process.cwd();
    try {
      fs.mkdirSync(path.join(dir, '.git'));
      fs.mkdirSync(path.join(dir, 'templates'));
      fs.mkdirSync(path.join(dir, 'docs'));
      fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ templates: 'templates' }));
      for (const [name, doc] of Object.entries(files)) fs.writeFileSync(path.join(dir, 'templates', name), typeof doc === 'string' ? doc : JSON.stringify(doc));
      process.chdir(path.join(dir, 'docs'));
      await body(dir);
    } finally {
      process.chdir(back);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('new --template runbook uses templates/runbook.json from the folder portable-doc.json names, filling the title and date', inRepo(async () => {
  const r = await call(['new', '--template', 'runbook', '--title', 'DB failover']);
  assert.equal(r.status, 0, r.stderr);
  const doc = JSON.parse(r.stdout);
  assert.equal(doc.title, 'DB failover');
  assert.deepEqual(doc.blocks[0].content, text('DB failover'));
  assert.equal(doc.meta.date, today());
  assert.deepEqual(doc.blocks[1].content, text(`Written ${today()}.`));
  assert.deepEqual(validate(doc), { ok: true });
}));

test('new --list lists the team templates with their file and the built-ins as built-in; --template list prints the same', inRepo(async () => {
  const r = await call(['new', '--list']);
  assert.equal(r.status, 0, r.stderr);
  const rows = r.stdout.trimEnd().split('\n').map((line) => line.split(/\s{2,}/));
  assert.deepEqual(rows.map((row) => row.slice(0, 2)), [
    ['postmortem', '../templates/postmortem.json'],
    ['runbook', '../templates/runbook.json'],
    ['guide', 'built-in'],
    ['changelog', 'built-in'],
    ['meeting', 'built-in'],
  ]);
  assert.equal(rows[0][2], 'What broke, why, and what we change', 'meta.description wins');
  assert.equal(rows[1][2], '{{title}}', 'else the first heading');
  assert.equal((await call(['new', '--template', 'list'])).stdout, r.stdout);
}, { 'runbook.json': RUNBOOK, 'postmortem.json': { ...RUNBOOK, meta: { description: 'What broke, why, and what we change' } }, 'notes.txt': 'not a template' }));

test('a team template hides the built-in of its name', inRepo(async () => {
  const r = await call(['new', '--template', 'guide', '--title', 'Ours']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).blocks[1].content, text(`Written ${today()}.`));
  const listed = (await call(['new', '--list'])).stdout.split('\n').filter((line) => line.startsWith('guide '));
  assert.equal(listed.length, 1);
  assert.match(listed[0], /templates\/guide\.json/);
}, { 'guide.json': RUNBOOK }));

test('new --template runbok is a usage error naming runbook', inRepo(async () => {
  const r = await call(['new', '--template', 'runbok']);
  assert.equal(r.status, 2);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /unknown template "?runbok"?\nDid you mean runbook\?/);
}));

test('a team template that does not validate is refused, naming it, and nothing is written', inRepo(async (dir) => {
  const r = await call(['new', 'out.json', '--template', 'broken']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /templates\/broken\.json: .*\n.*templates\/broken\.json: the filled template does not pass validate; nothing written/);
  assert.equal(fs.existsSync(path.join(dir, 'docs', 'out.json')), false);
}, { 'broken.json': { title: '{{title}}', blocks: [{ level: 1 }] } }));

test('a "templates" that is not a folder name, a missing folder and a folder over the limit are usage errors', async () => {
  await inRepo(async (dir) => {
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ templates: 3 }));
    const r = await call(['new', '--list']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /"templates" must be a folder/);
    fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ templates: 'nowhere' }));
    const missing = await call(['new', '--template', 'runbook']);
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /nowhere: cannot read the templates folder/);
  })();
  const many = Object.fromEntries(Array.from({ length: MAX_TEMPLATES + 1 }, (_, i) => [`t${i}.json`, RUNBOOK]));
  await inRepo(async () => {
    const r = await call(['new', '--list']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, new RegExp(`${MAX_TEMPLATES + 1} templates; the templates folder may hold at most ${MAX_TEMPLATES}`));
  }, many)();
});

test('with no portable-doc.json, new --list still lists the built-ins, and --list with --template NAME is a usage error', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-team-templates-none-'));
  const back = process.cwd();
  try {
    fs.mkdirSync(path.join(dir, '.git'));
    process.chdir(dir);
    const r = await call(['new', '--list']);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.stdout.trimEnd().split('\n').map((line) => line.split(/\s+/).slice(0, 2).join(' ')), ['guide built-in', 'changelog built-in', 'meeting built-in']);
    assert.equal((await call(['new', '--list', '--template', 'guide'])).status, 2);
  } finally {
    process.chdir(back);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
