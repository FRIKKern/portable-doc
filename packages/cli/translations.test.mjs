// SPDX-License-Identifier: Apache-2.0
// translations [folder] checks a docs folder kept in several languages: translations missing for a language
// that has others, sections a translation lacks or adds, and, in git, translations older than their source's
// words. Each folder and repo is a throwaway under os.tmpdir().
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-translations-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The git that translations spawns inherits these: no user or system config, and no checkout above tmp.
const empty = path.join(tmp, 'gitconfig');
fs.writeFileSync(empty, '');
Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_CEILING_DIRECTORIES: tmp, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(['translations', ...args], io);
  return r;
}

const h = (id, text) => ({ type: 'heading', level: 2, ...(id ? { id } : {}), text });
const p = (text) => ({ type: 'paragraph', text });
const GUIDE = { title: 'Guide', blocks: [h('install', 'Install'), p('Run the installer once.'), h('use', 'Use it'), p('Open the app.')] };
const FAQ = { title: 'FAQ', blocks: [h(null, 'Questions'), p('Ask away.')] };

let n = 0;
/** A fresh folder holding `files` ({ path: doc }). */
function folder(files) {
  const dir = path.join(tmp, `f${n++}`);
  for (const [name, doc] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), typeof doc === 'string' ? doc : JSON.stringify(doc));
  }
  return dir;
}

test('guide.nb.json lacking a section and no guide.de.json while faq has one: an incomplete and a missing problem', async () => {
  const dir = folder({
    'guide.json': GUIDE,
    'guide.nb.json': { title: 'Veiledning', blocks: [h('install', 'Installer'), p('Kjør installasjonen én gang.')] },
    'faq.json': FAQ,
    'faq.nb.json': { blocks: [h(null, 'Spørsmål'), p('Spør i vei.')] },
    'faq.de.json': { blocks: [h(null, 'Fragen'), p('Fragen Sie.')] },
  });
  const r = await call([dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /not in a git repository: stale translations not checked/);
  assert.deepEqual(JSON.parse(r.stdout), {
    languages: [{ lang: 'de', done: 1, missing: 1, incomplete: 0, stale: 0 }, { lang: 'nb', done: 1, missing: 0, incomplete: 1, stale: 0 }],
    problems: [
      { kind: 'missing', lang: 'de', source: 'guide.json', translation: 'guide.de.json' },
      { kind: 'incomplete', lang: 'nb', source: 'guide.json', translation: 'guide.nb.json', lacks: ['Use it'], extra: [] },
    ],
  });
  const text = await call([dir]);
  assert.equal(text.status, 0);
  for (const line of ['lang  done  missing  incomplete  stale', 'de    1     1        0           0', 'missing     de  guide.de.json  no translation of guide.json', 'incomplete  nb  guide.nb.json  lacks "Use it"'])
    assert.ok(text.stdout.split('\n').includes(line), `no line ${line}\n${text.stdout}`);
  const check = await call([dir, '--check']);
  assert.equal(check.status, 1);
  const clean = folder({ 'guide.json': GUIDE, 'guide.nb.json': GUIDE });
  assert.equal((await call([clean, '--check'])).status, 0);
});

test('top-level en/ and nb/ folders are found as the layout; headings match by id, else by place among their level', async () => {
  const dir = folder({
    'en/guide.json': GUIDE,
    // Translated titles: the first by its id, the second by its place among the level-2 headings left.
    'nb/guide.json': { blocks: [h('install', 'Installer'), p('Kjør.'), h(null, 'Bruk'), p('Åpne.'), h(null, 'Ekstra')] },
    'en/setup/start.json': FAQ,
    'index.json': FAQ,
  });
  const r = await call([dir, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).problems, [
    { kind: 'incomplete', lang: 'nb', source: 'en/guide.json', translation: 'nb/guide.json', lacks: [], extra: ['Ekstra'] },
    { kind: 'missing', lang: 'nb', source: 'en/setup/start.json', translation: 'nb/setup/start.json' },
  ]);
  // portable-doc.json's translations.layout wins: as suffixes, en/ and nb/ hold sources only.
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ translations: { layout: 'suffix' } }));
  assert.deepEqual(JSON.parse((await call([dir, '--json'])).stdout), { languages: [], problems: [] });
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ translations: { layout: 'nested' } }));
  const bad = await call([dir]);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"translations.layout" must be "suffix" or "folders"/);
});

test('in git, a source whose words changed after its translation makes it stale; a key-order change does not', async () => {
  const repo = path.join(tmp, 'repo');
  fs.mkdirSync(repo);
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
  const put = (name, doc, indent) => fs.writeFileSync(path.join(repo, name), JSON.stringify(doc, null, indent));
  git('init', '-q');
  put('guide.json', GUIDE);
  put('guide.nb.json', { blocks: [h('install', 'Installer'), p('Kjør.'), h('use', 'Bruk'), p('Åpne.')] });
  git('add', '.');
  git('commit', '-q', '-m', 'Guide and its translation');
  // Keys reordered and re-indented: the same words.
  put('guide.json', { blocks: GUIDE.blocks, title: GUIDE.title }, 4);
  git('commit', '-q', '-am', 'Reformat the guide');
  let r = await call([repo, '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr, /not in a git repository/);
  assert.deepEqual(JSON.parse(r.stdout), { languages: [{ lang: 'nb', done: 1, missing: 0, incomplete: 0, stale: 0 }], problems: [] });
  put('guide.json', { ...GUIDE, blocks: [...GUIDE.blocks.slice(0, 3), p('Open the app and sign in.')] });
  git('commit', '-q', '-am', 'Say how to sign in');
  const words = git('rev-parse', '--short=7', 'HEAD').trim();
  r = await call([repo, '--json', '--check']);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), {
    languages: [{ lang: 'nb', done: 0, missing: 0, incomplete: 0, stale: 1 }],
    problems: [{ kind: 'stale', lang: 'nb', source: 'guide.json', translation: 'guide.nb.json', commit: words }],
  });
  assert.match((await call([repo])).stdout, new RegExp(`stale       nb  guide.nb.json  guide.json changed its words in ${words}`));
  // The translation brought up to date in a later commit: no longer stale.
  put('guide.nb.json', { blocks: [h('install', 'Installer'), p('Kjør.'), h('use', 'Bruk'), p('Åpne og logg inn.')] });
  git('commit', '-q', '-am', 'Oversett innlogging');
  assert.equal((await call([repo, '--check'])).status, 0);
});

test('translations takes one folder and a language tag', async () => {
  const dir = folder({ 'guide.json': GUIDE });
  assert.equal((await call([path.join(dir, 'guide.json')])).status, 2);
  assert.equal((await call([dir, dir])).status, 2);
  const r = await call([dir, '--source', 'not a tag']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /not a language tag/);
  assert.match((await call([dir])).stdout, /^no translations found \(layout suffix, source en\)/);
});
