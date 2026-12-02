import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

// Each test runs the CLI from a temp folder with a .git in it, so the config search stops there.
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const p = (text) => ({ type: 'paragraph', text });
/** A temp git root holding docs/ with `docs` ({ name: blocks }). */
function folder(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terms-suggest-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'docs'));
  for (const [name, blocks] of Object.entries(docs)) fs.writeFileSync(path.join(dir, 'docs', name), JSON.stringify({ blocks }));
  return dir;
}

// email 5 times and e-mail twice, GitHub 4 times and Github once; code is not read.
const harbour = () =>
  folder({
    'a.json': [p('Send an email to the harbour, then email the crew.'), p('Our code lives on GitHub and GitHub runs the checks.'), p('Read the e-mail first.'), { type: 'code', lang: 'sh', value: 'e-mail Github e-mail' }],
    'b.json': [p('One email, two email lists and a third email.'), p('Mirror it to GitHub, not Github, and GitHub again.'), p('The e-mail came late.')],
  });

test('terms --suggest lists each group of spellings with counts and first places, most used first', async () => {
  const dir = harbour();
  const r = await call(dir, ['terms', '--suggest', 'docs']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    r.stdout,
    'email (7 uses)\n  5  email  docs/a.json:/blocks/0\n  2  e-mail  docs/a.json:/blocks/2\n' + 'GitHub (5 uses)\n  4  GitHub  docs/a.json:/blocks/1\n  1  Github  docs/b.json:/blocks/1\n',
  );
  const json = JSON.parse((await call(dir, ['terms', '--suggest', 'docs', '--json'])).stdout);
  assert.deepEqual(json[1], {
    uses: 5,
    spellings: [
      { word: 'GitHub', count: 4, file: 'docs/a.json', path: '/blocks/1' },
      { word: 'Github', count: 1, file: 'docs/b.json', path: '/blocks/1' },
    ],
    added: [],
  });
  assert.equal(fs.existsSync(path.join(dir, 'portable-doc.json')), false, 'nothing is written without --write');
});

test('terms --suggest --write adds the clear winners to lint.terms, keeping the other keys, and lint then flags the variants', async () => {
  const dir = harbour();
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ exclude: ['drafts/**'], lint: { maxWords: 200 } }));
  const r = await call(dir, ['terms', '--suggest', 'docs', '--write']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^added "e-mail": "email" to lint\.terms in portable-doc\.json\nadded "Github": "GitHub" to lint\.terms in portable-doc\.json\n$/m);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'portable-doc.json'), 'utf8')), { exclude: ['drafts/**'], lint: { maxWords: 200, terms: { 'e-mail': 'email', Github: 'GitHub' } } });
  const lint = await call(dir, ['lint', 'docs', '--only', 'terms']);
  assert.equal(lint.status, 1, lint.stderr);
  assert.deepEqual(lint.stdout.trim().split('\n').sort(), [
    'docs/a.json: terms at /blocks/2: "e-mail" is not the word the team uses; write "email"',
    'docs/b.json: terms at /blocks/1: "Github" is not the word the team uses; write "GitHub"',
    'docs/b.json: terms at /blocks/2: "e-mail" is not the word the team uses; write "email"',
  ]);
  // A second run adds nothing: each word is in lint.terms already.
  const again = await call(dir, ['terms', '--suggest', 'docs', '--write']);
  assert.match(again.stdout, /^nothing added to portable-doc\.json/m);
});

test('a capitalised word at a sentence start is not a variant; a capital mid-sentence is', async () => {
  const dir = folder({ 'a.json': [p('Email the crew. Then email the harbour.'), { type: 'heading', level: 2, text: 'Email rules' }, p('Read it: Email is slow.')] });
  const quiet = await call(dir, ['terms', '--suggest', 'docs']);
  assert.deepEqual([quiet.status, quiet.stdout], [0, '']);
  const mid = folder({ 'a.json': [p('Send an email and an Email to the harbour.')] });
  assert.equal((await call(mid, ['terms', '--suggest', 'docs'])).stdout, 'email (2 uses)\n  1  email  docs/a.json:/blocks/0\n  1  Email  docs/a.json:/blocks/0\n');
});

test('a group without a clear winner, and a two-word spelling, are listed but not written', async () => {
  const dir = folder({ 'a.json': [p('Log in to the login page; log in, login, login, login and login.'), p('Online and on-line, online and on-line.')] });
  const r = await call(dir, ['terms', '--suggest', 'docs', '--write', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(
    JSON.parse(r.stdout).map((g) => [g.spellings.map((s) => `${s.count} ${s.word}`), g.added]),
    [
      [['5 login', '2 log in'], []],
      [['2 online', '2 on-line'], []],
    ],
  );
  assert.equal(fs.existsSync(path.join(dir, 'portable-doc.json')), false);
});

test('terms without --suggest, with stdin or with no folder exits 2', async () => {
  const dir = harbour();
  for (const args of [['terms', 'docs'], ['terms', '--suggest', '-'], ['terms', '--suggest']]) assert.equal((await call(dir, args)).status, 2, args.join(' '));
});
