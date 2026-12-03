// Every fix is idempotent: each path that rewrites a doc (lint --fix with every fixable rule on, in
// sentence and in title case, check --fix, format --write with and without --canonical, toc --write,
// upgrade --write, ids --write and ids --write --dedupe) run a second time over its own output changes
// no byte and names no fix. A fix that moves its own output again makes watch --fix and
// format-on-save loop, and every commit noisy. Run over every shared case in fixtures/ (a round-trip
// case's stored input too, old names and all), every golden input, and the hard cases below.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { main } from './index.js';

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const heading = (level, value) => ({ type: 'heading', level, content: [{ type: 'text', value }] });
const words = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const empty = () => ({ type: 'paragraph', content: [] });

// The team's words: Git's fix holds Git ("GitHub"), Node's holds Node as a whole word ("Node.js").
const TERMS = { Git: 'GitHub', Node: 'Node.js', 'e-mail': 'email' };

/** Docs a careless fix would move again on its second run. */
const HARD = {
  'a term whose fix holds the term': [heading(1, 'Use Git with Node'), words('Git, GitHub, Node and Node.js; e-mail and email.')],
  'h1 then h4 then h2': [heading(1, 'Harbour'), heading(4, 'Tides'), heading(2, 'Weather'), heading(6, 'Wind')],
  'an empty paragraph between two empty paragraphs': [words('Before.'), empty(), empty(), empty(), words('After.')],
  'a stale toc of a doc with duplicate headings': [
    heading(1, 'Setup'),
    { type: 'toc', items: [{ text: 'Old', level: 2, anchor: 'old' }] },
    heading(2, 'Setup'),
    heading(2, 'Setup'),
    heading(3, 'Notes'),
  ],
  'a word three and four times in a row': [words('Go to the the the dock and and and and wait.')],
  'headings out of case with a term': [heading(1, 'install The node Tool'), heading(2, 'Set up GitHub For Git')],
  'blocks with the same id': [{ id: 'a', ...words('One.') }, { id: 'a', ...words('Two.') }, words('Three.')],
};

/** Every doc to fix, as [name, doc]. */
async function docs() {
  const out = [];
  for (const { folder, name, blocks, input } of await fixtureCases()) {
    out.push([`${folder} ${name}`, { blocks }]);
    if (input !== undefined) out.push([`${folder} ${name} (stored input)`, Array.isArray(input) ? { blocks: input } : input]);
  }
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input)) out.push([`goldens/${dir}/${file}`, { blocks: [input] }]);
    }
  }
  for (const [name, blocks] of Object.entries(HARD)) out.push([`this test: ${name}`, { title: 'Hard case', blocks }]);
  return out;
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fixes-idempotent-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
// One folder per heading case, each with the team's portable-doc.json, so lint and check read it.
const folder = (headingCase) => {
  const dir = path.join(root, headingCase);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { headingCase, terms: TERMS } }));
  return dir;
};
const SENTENCE = folder('sentence');
const TITLE = folder('title');

// Each fix path: where it runs, its args before the file, and the words that name a fix it made.
const PATHS = [
  ['lint --fix --write (sentence case)', SENTENCE, ['lint', '--fix', '--write'], /: fixed /],
  ['lint --fix --write (title case)', TITLE, ['lint', '--fix', '--write'], /: fixed /],
  ['check --fix', SENTENCE, ['check', '--fix'], /: fixed /],
  ['format --write', SENTENCE, ['format', '--write'], /: formatted/],
  ['format --write --canonical', SENTENCE, ['format', '--write', '--canonical'], /: formatted/],
  ['toc --write', SENTENCE, ['toc', '--write'], /: wrote the toc/],
  ['upgrade --write', SENTENCE, ['upgrade', '--write'], /: upgraded|->/],
  ['ids --write', SENTENCE, ['ids', '--write'], /: \d+ ids? |: id /],
  ['ids --write --dedupe', SENTENCE, ['ids', '--write', '--dedupe'], /: \d+ ids? |: id /],
];

async function call(cwd, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const was = process.cwd();
  process.chdir(cwd);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(was);
  }
  return r;
}

test('every fix path changes nothing and names no fix on its second run, over every shared case, golden and hard case', async () => {
  const all = await docs();
  assert.ok(all.length > 100, `only ${all.length} docs read`);
  const moved = [];
  let fixedOnce = 0;
  for (const [label, cwd, args, said] of PATHS) {
    const file = path.join(cwd, 'doc.json');
    for (const [name, doc] of all) {
      const given = JSON.stringify(doc);
      fs.writeFileSync(file, given);
      await call(cwd, [...args, file]);
      const once = fs.readFileSync(file, 'utf8');
      if (once !== given) fixedOnce++;
      const second = await call(cwd, [...args, file]);
      const twice = fs.readFileSync(file, 'utf8');
      const named = `${second.stdout}${second.stderr}`.split('\n').filter((line) => said.test(line));
      if (twice !== once || named.length) moved.push(`${label} on ${name}: ${twice !== once ? 'the doc changed again' : named.join('; ')}`);
    }
  }
  // No skip-pass: the first runs must have had something to fix.
  assert.ok(fixedOnce > all.length, `the first runs changed only ${fixedOnce} docs`);
  assert.deepEqual(moved, []);
});

test('a term whose fix holds the term is put in once: Git becomes GitHub, never GitHubHub; Node becomes Node.js, never Node.js.js', async () => {
  const file = path.join(SENTENCE, 'terms.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [words('Git and GitHub, Node and Node.js.')] }));
  const first = await call(SENTENCE, ['lint', '--fix', '--write', '--only', 'terms', file]);
  assert.equal(first.status, 0, first.stderr);
  const value = () => JSON.parse(fs.readFileSync(file, 'utf8')).blocks[0].content[0].value;
  assert.equal(value(), 'GitHub and GitHub, Node.js and Node.js.');
  const second = await call(SENTENCE, ['lint', '--fix', '--write', '--only', 'terms', file]);
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.stderr, '');
  assert.equal(value(), 'GitHub and GitHub, Node.js and Node.js.');
  // lint holds Node.js as the team's word, not as a use of Node.
  const lint = await call(SENTENCE, ['lint', '--only', 'terms', file]);
  assert.equal(lint.status, 0, lint.stdout + lint.stderr);
});

test('a word three times in a row is fixed in one run', async () => {
  const file = path.join(SENTENCE, 'repeat.json');
  fs.writeFileSync(file, JSON.stringify({ blocks: [words('Go to the the the dock.')] }));
  const first = await call(SENTENCE, ['lint', '--fix', '--write', '--only', 'repeated-word', file]);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).blocks[0].content[0].value, 'Go to the dock.');
  assert.equal(first.stderr.split('\n').filter(Boolean).length, 2, first.stderr);
});
