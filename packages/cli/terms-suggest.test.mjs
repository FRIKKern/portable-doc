import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const p = (text) => ({ type: 'paragraph', text });
// email 5 and e-mail 2, GitHub 4 and Github 1. "Email" opens a sentence: email's own casing, not a variant.
// The code block's words are not read.
const a = { blocks: [p('Email is how we talk. Send an email to the team and an email to support.'), p('Ask by email or by e-mail.'), { type: 'code', lang: 'sh', value: 'Github e-mail' }] };
const b = { blocks: [p('Our code lives on GitHub, and GitHub runs the checks.'), p('Write an email, not an e-mail, about GitHub on GitHub.'), p('We moved from Github last year, by email.')] };

test('terms --suggest lists spellings that disagree with counts and first places; --write adds the clear winners and lint flags the rest', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'terms-')));
  fs.mkdirSync(path.join(dir, '.git')); // the config search stops here
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify(a));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(b));
  const was = process.cwd();
  process.chdir(dir);
  try {
    const list = await call(['terms', '--suggest', '.']);
    assert.equal(list.status, 0, list.stderr);
    assert.equal(list.stdout, ['5  email  a.json:/blocks/0', '2  e-mail  a.json:/blocks/1', '', '4  GitHub  b.json:/blocks/0', '1  Github  b.json:/blocks/2', ''].join('\n'));

    const json = await call(['terms', '--suggest', '.', '--json']);
    assert.equal(json.status, 0, json.stderr);
    assert.deepEqual(JSON.parse(json.stdout), {
      groups: [
        { word: 'email', total: 7, spellings: [{ spelling: 'email', count: 5, file: 'a.json', path: '/blocks/0' }, { spelling: 'e-mail', count: 2, file: 'a.json', path: '/blocks/1' }] },
        { word: 'GitHub', total: 5, spellings: [{ spelling: 'GitHub', count: 4, file: 'b.json', path: '/blocks/0' }, { spelling: 'Github', count: 1, file: 'b.json', path: '/blocks/2' }] },
      ],
      more: 0,
      added: [],
    });

    // GitHub has 4 of 5 uses (80%); email 5 of 7 is short of it, so only Github is added.
    const first = await call(['terms', '--suggest', '.', '--write']);
    assert.equal(first.status, 0, first.stderr);
    assert.equal(first.stdout, 'added "Github": "GitHub" to lint.terms in portable-doc.json\n');
    assert.deepEqual(JSON.parse(fs.readFileSync('portable-doc.json', 'utf8')), { lint: { terms: { Github: 'GitHub' } } });

    // Three more uses make email 8 of 10; Github, already listed, is kept as it is.
    fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify({ blocks: [p('Reply by email, email or email.')] }));
    const second = await call(['terms', '--suggest', '.', '--write']);
    assert.equal(second.status, 0, second.stderr);
    assert.equal(second.stdout, 'added "e-mail": "email" to lint.terms in portable-doc.json\n');
    assert.deepEqual(JSON.parse(fs.readFileSync('portable-doc.json', 'utf8')), { lint: { terms: { Github: 'GitHub', 'e-mail': 'email' } } });

    const lint = await call(['lint', '.', '--json']);
    const terms = JSON.parse(lint.stdout).flatMap((d) => (d.problems ?? []).filter((x) => x.rule === 'terms').map((x) => `${d.file}:${x.path}: ${x.message}`));
    assert.deepEqual(terms, [
      'a.json:/blocks/1: "e-mail" is not the word the team uses; write "email"',
      'b.json:/blocks/1: "e-mail" is not the word the team uses; write "email"',
      'b.json:/blocks/2: "Github" is not the word the team uses; write "GitHub"',
    ]);
  } finally {
    process.chdir(was);
    fs.rmSync(dir, { recursive: true });
  }
});

test('a capitalised word at a sentence start is not a variant; mid-sentence it is', async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'terms-')));
  const file = path.join(dir, 'a.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [{ type: 'heading', level: 1, text: 'Email' }, p('Email it. Then email it again! Email works.')] }));
  const start = await call(['terms', '--suggest', file]);
  assert.equal(start.status, 0, start.stderr);
  assert.equal(start.stdout, '');
  fs.writeFileSync(file, JSON.stringify({ blocks: [p('Send the email by Email today.')] }));
  const mid = await call(['terms', '--suggest', file, '--json']);
  assert.deepEqual(JSON.parse(mid.stdout).groups.map((g) => g.spellings.map((s) => `${s.count} ${s.spelling}`)), [['1 email', '1 Email']]);
  fs.rmSync(dir, { recursive: true });
});

test('terms needs --suggest and a folder, and does not read stdin', async () => {
  for (const [args, message] of [[['terms', '.'], /needs --suggest/], [['terms', '--suggest'], /give a folder/], [['terms', '--suggest', '-'], /not stdin/]]) {
    const r = await call(args);
    assert.equal(r.status, 2);
    assert.match(r.stderr, message);
  }
});
