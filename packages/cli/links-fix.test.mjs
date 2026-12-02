// links --check --fix rewrites each dead relative link, #name or [[target]] with one clear near address, and lists the rest.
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

const heading = (value, level = 2) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const linked = (href) => ({ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href }] }] });
const wiki = (target) => ({ type: 'paragraph', content: [{ type: 'wikilink', target, children: [{ type: 'text', value: target }] }] });
const hrefs = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).blocks.slice(1).map((b) => b.content[0].marks?.[0].href ?? `[[${b.content[0].target}]]`);

/** A temp folder holding `docs`, a map from file name to its doc. */
function folder(docs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'links-fix-'));
  for (const [name, doc] of Object.entries(docs)) fs.writeFileSync(path.join(dir, name), JSON.stringify(doc));
  return dir;
}

// setup.json was renamed set-up.json (one edit away), the heading #instal is a typo and [[Gide]] names guide.json's title.
const renamed = (extra = []) =>
  folder({
    'set-up.json': { blocks: [heading('Install')] },
    'guide.json': { title: 'Guide', blocks: [heading('Usage')] },
    'notes.json': { blocks: [heading('Install', 1), linked('./setup.json'), linked('./setup.json#install'), linked('#instal'), ...extra] },
  });

test('links --check --fix rewrites a renamed file, keeping its #name, a #name typo and a [[target]] typo, and exits 0', async () => {
  const dir = renamed([wiki('Gide')]);
  const notes = path.join(dir, 'notes.json');
  const r = await call(['links', '--check', '--fix', dir]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stderr, '');
  const lines = r.stdout.trimEnd().split('\n');
  assert.deepEqual(lines.slice(0, -1), [
    `${notes}: relinked ./setup.json -> ./set-up.json at /blocks/1`,
    `${notes}: relinked ./setup.json#install -> ./set-up.json#install at /blocks/2`,
    `${notes}: relinked #instal -> #install at /blocks/3`,
    `${notes}: relinked [[Gide]] -> [[Guide]] at /blocks/4`,
  ]);
  assert.match(lines.at(-1), /^4 .* checked, 0 missing;/);
  assert.deepEqual(hrefs(notes), ['./set-up.json', './set-up.json#install', '#install', '[[Guide]]']);
  // A second run has nothing left to fix.
  const again = await call(['links', '--check', '--fix', dir]);
  assert.equal(again.status, 0, again.stdout);
  assert.doesNotMatch(again.stdout, /relinked/);
  fs.rmSync(dir, { recursive: true });
});

test('a dead link with two equally near docs is left and listed; the clear one is fixed; exit 1', async () => {
  const dir = folder({
    'a-1.json': { blocks: [] },
    'a-2.json': { blocks: [] },
    'notes.json': { blocks: [heading('Install', 1), linked('./a.json'), linked('#instal')] },
  });
  const notes = path.join(dir, 'notes.json');
  const r = await call(['links', '--check', '--fix', dir]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const lines = r.stdout.trimEnd().split('\n');
  assert.equal(lines[0], `${notes}: relinked #instal -> #install at /blocks/2`);
  assert.match(lines[1], new RegExp(`^${notes.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: missing \\./a\\.json at /blocks/1; did you mean \\./a-[12]\\.json\\?$`));
  assert.match(lines[2], /checked, 1 missing;/);
  assert.deepEqual(hrefs(notes), ['./a.json', '#install']);
  fs.rmSync(dir, { recursive: true });
});

test('--dry-run says what it would relink, writes no file and exits 1', async () => {
  const dir = renamed();
  const before = Object.fromEntries(fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n), 'utf8')]));
  const r = await call(['links', '--check', '--fix', '--dry-run', dir]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /: would relink \.\/setup\.json -> \.\/set-up\.json at \/blocks\/1\n/);
  assert.match(r.stdout, /: would relink #instal -> #install at \/blocks\/3\n/);
  assert.doesNotMatch(r.stdout, /: relinked /);
  assert.deepEqual(Object.fromEntries(fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n), 'utf8')])), before);
  fs.rmSync(dir, { recursive: true });
});

test('--json lists what was fixed and what is left', async () => {
  const dir = renamed([linked('./zzzzzzzz.json')]);
  const notes = path.join(dir, 'notes.json');
  const r = await call(['links', '--check', '--fix', '--json', dir]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), {
    fixed: [
      { file: notes, path: '/blocks/1', from: './setup.json', to: './set-up.json' },
      { file: notes, path: '/blocks/2', from: './setup.json#install', to: './set-up.json#install' },
      { file: notes, path: '/blocks/3', from: '#instal', to: '#install' },
    ],
    left: [{ file: notes, href: './zzzzzzzz.json', path: '/blocks/4', near: null }],
  });
  fs.rmSync(dir, { recursive: true });
});

test('--fix needs --check and files; --dry-run needs --fix', async () => {
  assert.equal((await call(['links', '--fix', 'x.json'])).status, 2);
  assert.equal((await call(['links', '--check', '--dry-run', 'x.json'])).status, 2);
  assert.equal((await call(['links', '--check', '--fix'])).status, 2);
});

test('check --fix relinks them too, so no link is left missing', async () => {
  const dir = renamed();
  const notes = path.join(dir, 'notes.json');
  const r = await call(['check', dir, '--fix']);
  assert.match(r.stdout, new RegExp(`${notes.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: relinked \\./setup\\.json -> \\./set-up\\.json at /blocks/1\n`));
  assert.match(r.stdout, /: relinked #instal -> #install at \/blocks\/3\n/);
  assert.doesNotMatch(r.stdout, /links missing/);
  assert.deepEqual(hrefs(notes), ['./set-up.json', './set-up.json#install', '#install']);
  fs.rmSync(dir, { recursive: true });
});
