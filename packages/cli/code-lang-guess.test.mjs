// SPDX-License-Identifier: Apache-2.0
// code-language's lint --fix: a code block with no language gets the one its code clearly reads as;
// a block too short, unclear or in a terminal is left, with why on stderr; a named language is kept;
// the scorer is one pass over the text, so a 1 MB block takes little time.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { guessLanguage } from './code-lang-guess.js';
import { main } from './index.js';

const code = (value, more) => ({ type: 'code', value, ...more });
const CLEAR = {
  json: '{\n  "harbour": "north",\n  "depths": [2, 3]\n}',
  yaml: 'name: tides\non:\n  push:\n    branches: [main]',
  bash: '$ npm install portable-doc\n$ npx portable-doc check docs',
  html: '<ul>\n  <li>North pier</li>\n  <li>South pier</li>\n</ul>',
  css: '.tide {\n  color: teal;\n  margin: 0;\n}',
  sql: 'SELECT harbour, depth\nFROM tides\nWHERE depth > 2;',
  python: 'def depth(day):\n    return day * 2',
  javascript: 'const depth = (day) =>\n  day * 2;',
};
const doc = () => ({
  blocks: [
    ...Object.values(CLEAR).map((value) => code(value)),
    code('npm install portable-doc'),
    code('git: main\nnpm: 10'),
    code('{\n  "harbour": "north"\n}', { lang: 'text' }),
    { type: 'terminal', children: [code('$ npm test\nok 1 tides')] },
  ],
});

/** lint --fix on doc.json in a temp git root: { status, stdout, stderr }. */
async function fix() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'code-lang-guess-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc()));
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(['lint', 'doc.json', '--fix'], io);
  } finally {
    process.chdir(back);
    fs.rmSync(dir, { recursive: true });
  }
  return r;
}

test('lint --fix names each clear block: JSON, YAML, a $ npm install, HTML, CSS, a SELECT, a Python def and a JS arrow function', async () => {
  const r = await fix();
  const fixed = JSON.parse(r.stdout).blocks;
  const langs = Object.keys(CLEAR);
  assert.deepEqual(fixed.slice(0, langs.length).map((b) => b.lang), langs);
  langs.forEach((lang, i) => assert.match(r.stderr, new RegExp(`doc\\.json: fixed code-language at /blocks/${i}: no language -> ${lang}\\n`)));
  assert.deepEqual(fixed.slice(0, langs.length).map((b) => b.value), Object.values(CLEAR), 'the code is kept as it was');
});

test('a one-line block, an ambiguous block and a terminal are left with why; a block with a language is untouched', async () => {
  const r = await fix();
  const fixed = JSON.parse(r.stdout).blocks;
  const n = Object.keys(CLEAR).length;
  assert.deepEqual(fixed.slice(n), doc().blocks.slice(n));
  assert.match(r.stderr, new RegExp(`doc\\.json: left code-language at /blocks/${n}: one line is too little to tell its language\\n`));
  assert.match(r.stderr, new RegExp(`doc\\.json: left code-language at /blocks/${n + 1}: it reads as yaml or bash about as well\\n`));
  assert.match(r.stderr, new RegExp(`doc\\.json: left code-language at /blocks/${n + 3}/children/0: code in a terminal is a session, not one language\\n`));
  assert.doesNotMatch(r.stderr, new RegExp(`code-language at /blocks/${n + 2}\\b`), 'text names a language');
  // What is left is still linted, so the exit says a person has work.
  assert.equal(r.status, 1);
  assert.match(r.stderr, new RegExp(`doc\\.json: code-language at /blocks/${n}: the code block has no language`));
  assert.deepEqual(guessLanguage('Tide tables\nare printed yearly'), { why: 'no one language shows clearly in it' });
});

test('a 1 MB block is scored in one pass: many lines, one long line and a run of < signs', () => {
  const lines = 'depth: 2\n'.repeat(120_000);
  const long = `x = ${'a'.repeat(1_000_000)}\ny`;
  const tags = `<${'<a'.repeat(500_000)}\n</a>`;
  const guesses = underBudget(1500, () => [lines, long, tags].map(guessLanguage));
  assert.deepEqual(guesses[0], { lang: 'yaml' });
  assert.ok(guesses[1].why && guesses[2].why, JSON.stringify(guesses));
});
