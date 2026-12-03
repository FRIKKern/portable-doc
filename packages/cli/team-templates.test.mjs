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
  meta: { description: 'what to do when a service is down', updated: '{{date}}' },
  blocks: [
    { type: 'heading', level: 1, content: text('{{title}}') },
    { type: 'paragraph', content: text('Written {{date}}.') },
    { type: 'heading', level: 2, content: text('Steps') },
  ],
};

/** A folder with portable-doc.json { templates: "templates" } and `files` under templates/, as the working folder. */
function team(files, body) {
  return async () => {
    const home = process.cwd();
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pd-team-templates-')));
    try {
      fs.mkdirSync(path.join(dir, '.git'));
      fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ templates: 'templates' }));
      fs.mkdirSync(path.join(dir, 'templates'));
      for (const [name, doc] of Object.entries(files)) fs.writeFileSync(path.join(dir, 'templates', name), typeof doc === 'string' ? doc : JSON.stringify(doc));
      process.chdir(dir);
      await body(dir);
    } finally {
      process.chdir(home);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
}

test('new --template runbook uses templates/runbook.json from the folder portable-doc.json names, title and date filled', team({ 'runbook.json': RUNBOOK }, async (dir) => {
  const r = await call(['new', 'failover.json', '--template', 'runbook', '--title', 'DB failover']);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', '']);
  const doc = JSON.parse(fs.readFileSync(path.join(dir, 'failover.json'), 'utf8'));
  assert.equal(doc.title, 'DB failover');
  assert.deepEqual(doc.blocks[0].content, text('DB failover'));
  assert.deepEqual(doc.blocks[1].content, text(`Written ${today()}.`));
  assert.equal(doc.meta.updated, today());
  assert.deepEqual(validate(doc), { ok: true });
}));

test('a built-in name still works beside a team folder, and a team name wins over a built-in one', team({ 'runbook.json': RUNBOOK, 'guide.json': RUNBOOK }, async () => {
  const meeting = await call(['new', '--template', 'meeting', '--title', 'Weekly']);
  assert.equal(meeting.status, 0, meeting.stderr);
  assert.ok(JSON.parse(meeting.stdout).blocks.some((b) => b.type === 'list' && b.task === true), 'the built-in meeting starter');
  const guide = await call(['new', '--template', 'guide', '--title', 'Ours']);
  assert.equal(guide.status, 0, guide.stderr);
  assert.equal(JSON.parse(guide.stdout).meta.description, 'what to do when a service is down');
}));

test('new --list lists the team templates with their file and description, then the built-ins', team({ 'runbook.json': RUNBOOK, 'rfc.json': { title: 'x', blocks: [{ type: 'heading', level: 1, content: text('A proposal') }] } }, async () => {
  for (const args of [['new', '--list'], ['new', '--template', 'list']]) {
    const r = await call(args);
    assert.equal(r.status, 0, r.stderr);
    const rows = r.stdout.trimEnd().split('\n').map((line) => line.split(/\s{2,}/));
    assert.deepEqual(rows.map((row) => row[0]), ['rfc', 'runbook', 'guide', 'changelog', 'meeting'], args.join(' '));
    assert.deepEqual(rows[0], ['rfc', path.join('templates', 'rfc.json'), 'A proposal']);
    assert.deepEqual(rows[1], ['runbook', path.join('templates', 'runbook.json'), 'what to do when a service is down']);
    for (const row of rows.slice(2)) assert.equal(row[1], 'built-in', row[0]);
  }
  const extra = await call(['new', '--list', 'x.json']);
  assert.equal(extra.status, 2);
}));

test('new --template runbok is a usage error naming runbook', team({ 'runbook.json': RUNBOOK }, async () => {
  const r = await call(['new', '--template', 'runbok']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown template runbok/);
  assert.match(r.stderr, /Did you mean runbook\?/);
}));

test('a team template that does not validate once filled is refused, naming it, and nothing is written', team({ 'broken.json': { title: '{{title}}', blocks: [{ type: 'heading', level: 9, content: text('x') }] } }, async (dir) => {
  const r = await call(['new', 'out.json', '--template', 'broken']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /templates[/\\]broken\.json/);
  assert.match(r.stderr, /does not pass validate; nothing written/);
  assert.equal(fs.existsSync(path.join(dir, 'out.json')), false);
}));

test(`a templates folder over ${MAX_TEMPLATES} files, or one that is not there, exits 2 naming the folder`, team({}, async (dir) => {
  fs.rmSync(path.join(dir, 'templates'), { recursive: true });
  const missing = await call(['new', '--template', 'runbook']);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /^templates: cannot read the templates folder/);
  fs.mkdirSync(path.join(dir, 'templates'));
  for (let i = 0; i <= MAX_TEMPLATES; i++) fs.writeFileSync(path.join(dir, 'templates', `t${i}.json`), '{}');
  const many = await call(['new', '--list']);
  assert.equal(many.status, 2);
  assert.match(many.stderr, new RegExp(`^templates: ${MAX_TEMPLATES + 1} templates; a templates folder holds at most ${MAX_TEMPLATES}`));
}));

test('portable-doc.json refuses a templates value that is not a folder name', team({}, async (dir) => {
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ templates: 3 }));
  const r = await call(['new', '--list']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /"templates" must be a folder/);
}));
