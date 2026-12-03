// Every fix path is idempotent: lint --fix (every fixable rule on, sentence and title case),
// check --fix, format --write with and without --canonical, toc --write, upgrade --write and
// ids --write, run a second time, change nothing and name no fix. A fix that changed its own
// output would make watch --fix and format-on-save loop. Each path's fix runs in this process
// over every shared case in fixtures/, every valid golden input and the hard cases below, each
// run on the text the run before wrote; the CLI itself runs each path twice over the hard cases,
// a folder of files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { fixtureCases } from '../../scripts/lib/fixture-cases.mjs';
import { canonical } from './canonical.js';
import { fillIds } from './commands/ids.js';
import { writeToc } from './commands/toc.js';
import { upgraded } from './commands/upgrade.js';
import { laidWith } from './format-indent.js';
import { main } from './index.js';
import { fixDoc } from './lint-fix-core.js';

const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);
const text = (value) => ({ type: 'text', value });
const heading = (level, value) => ({ type: 'heading', level, content: [text(value)] });
const para = (value) => ({ type: 'paragraph', content: value === '' ? [] : [text(value)] });

// "Git" sits inside "GitHub" and "Node" inside "Node.js": a second fix must not grow either.
const TERMS = { Git: 'GitHub', Node: 'Node.js', 'e-mail': 'email' };

const HARD = {
  'a term whose fix holds the term': [heading(1, 'Git and Node notes'), para('Push to Git, run Node.js and Node, write by e-mail; GitHub stays GitHub.')],
  'h1 then h4 then h2': [heading(1, 'Harbour'), heading(4, 'Fuel'), heading(2, 'Moorings'), heading(5, 'Fees'), heading(3, 'Water')],
  'an empty paragraph between two empty paragraphs': [para('Before.'), para(''), para(''), para(''), para('After.')],
  'a stale toc of a doc with duplicate headings': [heading(1, 'Guide'), { type: 'toc', items: [{ text: 'Old', level: 1, anchor: 'old' }] }, heading(2, 'Setup'), heading(2, 'Setup'), heading(3, 'Setup')],
  'a word three times in a row': [para('Tie the the the rope.')],
  'a recased heading that makes a term': [heading(1, 'node setup'), para('Read on.')],
  'old field names': [{ type: 'heading', level: 1, text: 'Old names' }, heading(3, 'Below')],
};

/** Every shared case (and, for a round-trip case, its blocks as stored), every valid golden input and the hard cases, as [name, doc]. */
async function docs() {
  const out = [];
  for (const c of await fixtureCases()) {
    out.push([`${c.folder} ${c.name}`, { blocks: c.blocks }]);
    if (Array.isArray(c.input)) out.push([`${c.folder} ${c.name}, as stored`, { blocks: c.input }]);
  }
  for (const dir of ['blocks', 'limits']) {
    const at = new URL(`../../goldens/${dir}/`, import.meta.url);
    for (const file of fs.readdirSync(at).filter((f) => f.endsWith('.golden.json')).sort()) {
      const { input } = JSON.parse(fs.readFileSync(new URL(file, at), 'utf8'));
      if (isMap(input) && validate({ blocks: [input] }).ok) out.push([`goldens/${dir}/${file}`, { blocks: [input] }]);
    }
  }
  for (const [name, blocks] of Object.entries(HARD)) out.push([`this test: ${name}`, { blocks }]);
  return out;
}

const lintFix = (headingCase) => (doc) => ({ doc, fixes: fixDoc(blocksOf(doc), new Set(), TERMS, headingCase).fixes.length });
// Each path's fix on a parsed doc, as the command runs it: { doc, fixes }, or { text } for format's layout.
const FIXES = {
  'lint --fix, sentence case': lintFix('sentence'),
  'lint --fix, title case': lintFix('title'),
  'check --fix': (given) => {
    const { doc, changed } = upgraded(given);
    return { doc, fixes: changed.length + fixDoc(blocksOf(doc), new Set(), TERMS, 'sentence').fixes.length };
  },
  'format --write': (doc) => ({ text: laidWith(doc, '  ') }),
  // The key order, compact: the layout is format --write's, held above, and pretty 400-deep docs are slow.
  'format --write --canonical': (doc) => ({ text: JSON.stringify(canonical(doc)) }),
  // A single file: a doc with no toc block gets one, so every case is held.
  'toc --write': (doc) => ({ doc, fixes: Array.isArray(doc.blocks) && writeToc(doc.blocks).changed ? 1 : 0 }),
  'upgrade --write': (given) => {
    const { doc, changed } = upgraded(given);
    return { doc, fixes: changed.length };
  },
  'ids --write': (doc) => ({ doc, fixes: fillIds(doc).length }),
};

/** `fix` on a file's text: { text, fixes }, a doc's text compact; a layout that changes the text is one fix. */
function fixText(fix, input) {
  const out = fix(JSON.parse(input));
  if (out.text !== undefined) return { text: out.text, fixes: out.text === input ? 0 : 1 };
  return { text: JSON.stringify(out.doc), fixes: out.fixes };
}

const all = await docs();


// The CLI over the hard cases: its config, its arguments over the docs folder, and the line it prints for a file it fixed.
const config = (headingCase) => ({ lint: { terms: TERMS, headingCase } });
const PATHS = [
  { name: 'lint --fix, sentence case', config: config('sentence'), args: ['lint', 'docs', '--fix', '--write'], fixed: /: fixed / },
  { name: 'lint --fix, title case', config: config('title'), args: ['lint', 'docs', '--fix', '--write'], fixed: /: fixed / },
  { name: 'check --fix', config: config('sentence'), args: ['check', 'docs', '--fix'], fixed: /: fixed / },
  { name: 'format --write', args: ['format', 'docs', '--write'], fixed: /: formatted$/m },
  { name: 'format --write --canonical', args: ['format', 'docs', '--write', '--canonical'], fixed: /: formatted$/m },
  { name: 'toc --write', args: ['toc', 'docs', '--write'], fixed: /: wrote the toc at / },
  { name: 'upgrade --write', args: ['upgrade', 'docs', '--write'], fixed: /: upgraded$/m },
  { name: 'ids --write', args: ['ids', 'docs', '--write'], fixed: /: \d+ ids? added$/m },
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fixes-idempotent-'));
const home = process.cwd();
after(() => {
  process.chdir(home);
  fs.rmSync(root, { recursive: true, force: true });
});

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  r.status = await main(args, io);
  return r;
}

const hard = Object.entries(HARD);
const fileOf = (name) => `c${hard.findIndex(([n]) => n === name)}.json`;
const files = (dir) => fs.readdirSync(dir).sort().map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]);

/** Runs `p` twice over the hard cases in a folder of its own: { first, second, before, once, twice }, the file texts as [file, text]. */
async function cliTwice(p) {
  const at = fs.mkdtempSync(path.join(root, 'path-'));
  fs.mkdirSync(path.join(at, 'docs'));
  for (const [name, blocks] of hard) fs.writeFileSync(path.join(at, 'docs', fileOf(name)), JSON.stringify({ blocks }));
  if (p.config) fs.writeFileSync(path.join(at, 'portable-doc.json'), JSON.stringify(p.config));
  process.chdir(at);
  try {
    const before = files('docs');
    const first = await call(p.args);
    const once = files('docs');
    const second = await call(p.args);
    return { first, second, before, once, twice: files('docs') };
  } finally {
    process.chdir(home);
  }
}

const runs = {};
for (const p of PATHS) runs[p.name] = await cliTwice(p);

// Every run is done before the first test is named, so no test ends while a run still writes.
for (const [name, fix] of Object.entries(FIXES)) {
  test(`${name}, in process: a second run over every case changes nothing and names no fix`, () => {
    const moved = [];
    let changedFirst = 0;
    for (const [doc, given] of all) {
      const before = JSON.stringify(given);
      const once = fixText(fix, before);
      if (once.fixes) changedFirst++;
      const again = fixText(fix, once.text);
      if (again.fixes || again.text !== once.text) moved.push(`${doc}: ${again.fixes} fixes`);
    }
    assert.ok(changedFirst > 0, 'the first run fixed nothing');
    assert.deepEqual(moved, []);
  });
}

for (const p of PATHS) {
  test(`${p.name}, the CLI over the hard cases: the second run changes no file and names no fix`, () => {
    const { first, second, before, once, twice } = runs[p.name];
    assert.ok(once.some(([, t], i) => t !== before[i][1]), `the first run fixed nothing\n${first.stdout}${first.stderr}`);
    assert.deepEqual(twice.filter(([, t], i) => t !== once[i][1]).map(([f]) => f), [], 'the second run changed these files');
    assert.deepEqual((second.stdout + second.stderr).split('\n').filter((l) => p.fixed.test(l)), [], 'the second run named a fix');
    assert.equal(second.status, first.status, second.stdout + second.stderr);
  });
}

const fixed = (p, name) => JSON.parse(runs[p].twice.find(([f]) => f === fileOf(name))[1]);

test('a terms entry mapping Git to GitHub and Node to Node.js grows neither GitHub nor Node.js, run once or twice', () => {
  const { blocks } = fixed('lint --fix, sentence case', 'a term whose fix holds the term');
  assert.equal(blocks[0].content[0].value, 'GitHub and Node.js notes');
  assert.equal(blocks[1].content[0].value, 'Push to GitHub, run Node.js and Node.js, write by email; GitHub stays GitHub.');
  assert.equal(fixed('check --fix', 'a term whose fix holds the term').blocks[1].content[0].value, blocks[1].content[0].value);
});

test('one lint --fix takes a word written three times down to one, and gives a heading title case made into a term that term', () => {
  assert.equal(fixed('lint --fix, sentence case', 'a word three times in a row').blocks[0].content[0].value, 'Tie the rope.');
  assert.equal(fixed('lint --fix, title case', 'a recased heading that makes a term').blocks[0].content[0].value, 'Node.js Setup');
});

test('one run fixes the heading jumps, the empty paragraphs and the stale toc of duplicate headings', () => {
  assert.deepEqual(fixed('lint --fix, sentence case', 'h1 then h4 then h2').blocks.map((b) => b.level), [1, 2, 2, 3, 3]);
  assert.deepEqual(fixed('lint --fix, sentence case', 'an empty paragraph between two empty paragraphs').blocks.map((b) => b.content[0].value), ['Before.', 'After.']);
  assert.deepEqual(fixed('toc --write', 'a stale toc of a doc with duplicate headings').blocks[1].items.map((i) => i.anchor), ['guide', 'setup', 'setup-2', 'setup-3']);
});
