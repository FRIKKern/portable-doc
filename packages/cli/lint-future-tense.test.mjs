// SPDX-License-Identifier: Apache-2.0
// lint's future-tense: with portable-doc.json lint.futureTense true, "will" before a verb in English text is
// named; lint --fix writes the present after you, we, they or a singular subject and reports the rest; quotes,
// code, headings and sentences about a real future event are left alone; off by default; MCP lint agrees.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { fixDoc } from './lint-fix-core.js';
import { fixFutureTense, futureTenseProblems } from './lint-future-tense.js';

const text = (value) => ({ type: 'text', value });
const para = (value) => ({ type: 'paragraph', content: [text(value)] });
const doc = (lang = 'en') => ({
  meta: { lang },
  blocks: [
    para('The command will print a list.'),
    para('Then you will see the tide tables.'),
    para('Then it will be created.'),
    para('In version 3 this will change.'),
    para('The guide says "the command will print" here.'),
    { type: 'heading', level: 2, content: [text('What the tool will do')] },
    { type: 'code', lang: 'sh', value: '# this will print a list' },
  ],
});
const on = { lint: { futureTense: true } };
const only = ['--only', 'future-tense'];

/** The CLI's reply to `args`, run in a temp git root holding doc.json (in `lang`) and `config` (null: none) as portable-doc.json. */
async function cli(config, args, lang = 'en') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'future-tense-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc(lang)));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  const r = { stdout: '', stderr: '', dir };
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

const fixed = (value, lang) => {
  const blocks = [para(value)];
  fixDoc(blocks, new Set(), undefined, undefined, false, undefined, { futureTense: true, lang });
  return blocks[0].content[0].value;
};
const messages = (value, lang) => futureTenseProblems([para(value)], { on: true, lang }).map((p) => p.message);

test('with lint.futureTense, "will" before a verb is named; a version, a quote, a heading and code are left alone', async () => {
  const r = await cli(on, ['lint', 'doc.json', '--json', ...only]);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((p) => [p.path, p.message]), [
    ['/blocks/0', '"will print" is the future tense; write "prints"'],
    ['/blocks/1', '"will see" is the future tense; write "see"'],
    ['/blocks/2', '"will be created" is the future tense; write what happens in the present, unless it is a real future event'],
  ]);
});

test('lint --fix writes "The command prints a list" and "you see"; "it will be created" is reported only', async () => {
  const r = await cli(on, ['lint', 'doc.json', '--fix', '--write', ...only]);
  assert.equal(r.status, 1, r.stderr + r.stdout);
  assert.match(r.stderr, /doc\.json: fixed future-tense at \/blocks\/0: "will print" -> "prints"\n/);
  const out = JSON.parse(fs.readFileSync(path.join(r.dir, 'doc.json'), 'utf8'));
  assert.deepEqual(out.blocks.slice(0, 2), [para('The command prints a list.'), para('Then you see the tide tables.')]);
  assert.deepEqual(out.blocks.slice(2), doc().blocks.slice(2), 'the passive, the version, the quote, the heading and the code stay');
});

test('the -s form after a singular subject, the base form after you, we and they, be to is or are', () => {
  assert.equal(fixed('Running this will create a file.'), 'Running this creates a file.');
  assert.equal(fixed('We will go and they will have it.'), 'We go and they have it.');
  assert.equal(fixed('It will be ready. You will be ready.'), 'It is ready. You are ready.');
  assert.equal(fixed('The batch will finish and it will do the rest.'), 'The batch finishes and it does the rest.');
  assert.equal(fixed('The process will copy it.'), 'The process copies it.');
});

test('a plural or unclear subject and "will be" with a past participle are reported, not rewritten', () => {
  assert.equal(fixed('The commands will run. Clicking Save will open it. The file is shown.'), 'The commands will run. Clicking Save will open it. The file is shown.');
  assert.equal(messages('The commands will run.').length, 1);
  assert.deepEqual(messages('The doc will be written.'), ['"will be written" is the future tense; write what happens in the present, unless it is a real future event']);
});

test('real future events, questions, will as a noun and other languages are left alone', () => {
  for (const value of ['This will change in the next release.', 'It will move on 2027-01-01.', 'The page will be removed later.', 'In the future we will add more.', 'Will this work?', 'Free will matters, and you can stop at will.', 'It will also print.']) assert.deepEqual(messages(value), [], value);
  assert.deepEqual(messages('The command will print.', 'nb'), []);
  assert.equal(messages('The command will print.', 'en-GB').length, 1);
});

test('off by default, and a value that is not true or false is a usage error', async () => {
  const off = await cli(null, ['lint', 'doc.json', '--json', ...only]);
  assert.equal(off.status, 0, off.stderr);
  assert.deepEqual(JSON.parse(off.stdout), []);
  assert.deepEqual(lint(doc().blocks, String, { meta: { lang: 'en' } }).filter((p) => p.rule === 'future-tense'), []);
  assert.equal(lint(doc().blocks, String, { futureTense: true }).filter((p) => p.rule === 'future-tense').length, 3);
  const bad = await cli({ lint: { futureTense: 'yes' } }, ['lint', 'doc.json']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"lint\.futureTense" must be true or false/);
  const severity = await cli({ lint: { futureTense: true, severity: { 'future-tense': 'error' } } }, ['lint', 'doc.json', '--json', ...only]);
  assert.equal(JSON.parse(severity.stdout)[0].severity, 'error', 'lint.severity applies');
});

test('a 1 MB sentence of hits and quotes is scanned in linear time', () => {
  const run = [para('the tool will go and you will see "x will y" '.repeat(22000))];
  assert.equal(underBudget(1500, () => futureTenseProblems(run, { on: true })).length, 44000);
});

test('a long run of ", “, ‘ or « with no closer is read in linear time', () => {
  for (const open of ['\u201c', '\u2018', '\u00ab', '"']) {
    const run = [para(`The tool will print ${open.repeat(100000)}`)];
    assert.deepEqual(underBudget(250, () => futureTenseProblems(run, { on: true })), [{ rule: 'future-tense', path: '/blocks/0', message: '"will print" is the future tense; write "prints"' }], open);
  }
  assert.deepEqual(messages('\u2018The tool will print \u201cit will go\u201d'), ['"will print" is the future tense; write "prints"'], 'an opener with no closer leaves a later quote of another kind as it was');
});

test('--fix of 40,000 hits in one string is written in linear time', () => {
  let run;
  const before = () => {
    run = [para('You will see it, '.repeat(40000))];
  };
  const fixes = underBudget(250, () => fixFutureTense(run, { on: true }), 'fixFutureTense', { before });
  assert.equal(fixes.length, 40000);
  assert.deepEqual(fixes[0], { rule: 'future-tense', path: '/blocks/0', message: '"will see" -> "see"' });
  assert.equal(run[0].content[0].value, 'You see it, '.repeat(40000));
});

test('MCP lint with lint.futureTense in its config gives what the CLI gives, and fix writes the same', async () => {
  const { problems } = (await callTool({}, 'lint', { doc: doc(), config: on, only: ['future-tense'] })).structuredContent;
  assert.deepEqual(problems.map(({ severity, uri, ...p }) => p), JSON.parse((await cli(on, ['lint', 'doc.json', '--json', ...only])).stdout), 'MCP adds each row its severity and its rule\'s uri');
  const reply = (await callTool({}, 'lint', { doc: doc(), config: on, only: ['future-tense'], fix: true })).structuredContent;
  assert.deepEqual(reply.doc.blocks.slice(0, 2), [para('The command prints a list.'), para('Then you see the tide tables.')]);
  assert.deepEqual(reply.problems.map((p) => p.path), ['/blocks/2']);
  assert.deepEqual((await callTool({}, 'lint', { doc: doc(), only: ['future-tense'] })).structuredContent.problems, []);
});
