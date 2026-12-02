import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixDoc } from './lint-fix.js';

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

const terms = { 'e-mail': 'email', Github: 'GitHub' };
const doc = () => ({
  blocks: [
    { type: 'paragraph', content: [{ type: 'text', value: 'Send an ' }, { type: 'text', value: 'e-mail', marks: [{ type: 'bold' }] }, { type: 'text', value: ' to the harbour.' }] },
    { type: 'code', lang: 'sh', value: 'send --e-mail harbour' },
  ],
});

/** A temp git root holding doc.json and a portable-doc.json with `lint`. */
function repo(lintConfig, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'terms-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  for (const [name, value] of Object.entries(extra)) fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: lintConfig }));
  return dir;
}
const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8'));

test('e-mail in a paragraph is flagged with the word to use; the same word in a code block is not', async () => {
  const dir = repo({ terms });
  const r = await call(dir, ['lint', 'doc.json']);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout, 'doc.json: terms at /blocks/0: "e-mail" is not the word the team uses; write "email"\n');
});

test('lint --fix --write puts email in and keeps the bold mark around it; the code block stays as written', async () => {
  const dir = repo({ terms });
  const r = await call(dir, ['lint', 'doc.json', '--fix', '--write']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stderr, 'doc.json: fixed terms at /blocks/0: e-mail -> email\n');
  const fixed = read(dir);
  assert.deepEqual(fixed.blocks[0].content[1], { type: 'text', value: 'email', marks: [{ type: 'bold' }] });
  assert.deepEqual(fixed.blocks[1], doc().blocks[1]);
});

test('check flags and check --fix rewrites the terms, as lint does', async () => {
  const dir = repo({ terms });
  const before = await call(dir, ['check', 'doc.json']);
  assert.equal(before.status, 1);
  assert.match(before.stdout, /doc\.json: lint terms at \/blocks\/0: "e-mail" is not the word the team uses; write "email"/);
  const fixed = await call(dir, ['check', 'doc.json', '--fix']);
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  assert.match(fixed.stdout, /doc\.json: fixed 1 \(upgrade 0, lint 1\)/);
  assert.equal(read(dir).blocks[0].content[1].value, 'email');
});

test('--ignore terms leaves the rule out and unfixed; --only terms runs just it', async () => {
  const dir = repo({ terms });
  assert.equal((await call(dir, ['lint', 'doc.json', '--ignore', 'terms'])).status, 0);
  const fix = await call(dir, ['lint', 'doc.json', '--fix', '--write', '--ignore', 'terms']);
  assert.equal(fix.status, 0);
  assert.equal(read(dir).blocks[0].content[1].value, 'e-mail');
  const only = await call(dir, ['lint', 'doc.json', '--only', 'terms', '--json']);
  assert.deepEqual(JSON.parse(only.stdout).map((p) => p.rule), ['terms']);
  assert.equal((await call(dir, ['check', 'doc.json', '--ignore', 'terms'])).status, 0);
});

test('lint.terms may name a JSON file of terms, from the config file\'s folder', async () => {
  const dir = repo({ terms: 'terms.json' }, { 'terms.json': terms });
  const r = await call(dir, ['lint', 'doc.json']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /terms at \/blocks\/0/);
});

test('a terms list that is not words to words is a usage error naming the file', async () => {
  for (const bad of [['email'], { 'e-mail': '' }, { email: 'email' }, { '': 'x' }, 'missing.json']) {
    const r = await call(repo({ terms: bad }), ['lint', 'doc.json']);
    assert.equal(r.status, 2, JSON.stringify(bad));
    assert.match(r.stderr, /portable-doc\.json: .*lint\.terms/, JSON.stringify(bad));
  }
});

test('terms match whole words, case and all, never in inline code, maths, a terminal or a link address', () => {
  const blocks = [
    { type: 'heading', level: 2, text: 'Github and e-mail' },
    { type: 'paragraph', content: [{ type: 'text', value: 'github, e-mails, re-e-mailing and GithubActions' }] },
    { type: 'paragraph', content: [{ type: 'text', value: 'e-mail', marks: ['code'] }, { type: 'code', value: 'Github' }, { type: 'math', value: 'e-mail' }] },
    { type: 'paragraph', content: [{ type: 'link', href: 'https://example.com/e-mail', children: [{ type: 'text', value: 'mail us' }] }] },
    { type: 'terminal', title: 'e-mail', children: [{ type: 'paragraph', content: [{ type: 'text', value: 'e-mail' }] }] },
    { type: 'image', src: '/img/Github.png', alt: 'The Github logo' },
  ];
  const got = lint(blocks, String, { terms }).filter((p) => p.rule === 'terms');
  assert.deepEqual(got.map((p) => [p.path, p.message.split('"')[1]]), [['/blocks/0', 'Github'], ['/blocks/0', 'e-mail'], ['/blocks/5', 'Github']]);
  const { fixes } = fixDoc(blocks, new Set(), terms);
  assert.deepEqual(fixes.map((f) => [f.path, f.message]), [['/blocks/0', 'Github -> GitHub'], ['/blocks/0', 'e-mail -> email'], ['/blocks/5', 'Github -> GitHub']]);
  assert.equal(blocks[0].text, 'GitHub and email');
  assert.equal(blocks[5].alt, 'The GitHub logo');
  assert.equal(blocks[5].src, '/img/Github.png');
  assert.equal(blocks[3].content[0].href, 'https://example.com/e-mail');
  assert.equal(blocks[4].children[0].content[0].value, 'e-mail');
  assert.deepEqual(lint(blocks, String, { terms }).filter((p) => p.rule === 'terms'), []);
});

test('lint --fix --write of a term in a heading with no id keeps its old #anchor, so links to it still find it', async () => {
  const dir = repo({ terms });
  const blocks = [
    { type: 'heading', level: 2, text: 'Send e-mail' },
    { type: 'paragraph', content: [{ type: 'link', href: '#send-e-mail', children: [{ type: 'text', value: 'how to write' }] }] },
    { type: 'heading', level: 2, text: 'Keep it', id: 'own' },
  ];
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify({ blocks }));
  const r = await call(dir, ['lint', 'doc.json', '--fix', '--write']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const fixed = read(dir);
  assert.deepEqual(fixed.blocks[0], { type: 'heading', level: 2, text: 'Send email', id: 'send-e-mail' });
  assert.deepEqual(fixed.blocks[2], blocks[2]);
  const links = await call(dir, ['links', 'doc.json', '--check']);
  assert.equal(links.status, 0, links.stdout + links.stderr);
});

test('without terms the rule finds nothing, and lint is as it was', () => {
  assert.deepEqual(lint(doc().blocks).filter((p) => p.rule === 'terms'), []);
  assert.deepEqual(fixDoc(doc().blocks).fixes, []);
});
