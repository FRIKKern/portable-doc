// SPDX-License-Identifier: Apache-2.0
// lint's banned-words: with portable-doc.json lint.bannedWords, each entry's word or phrase is named as an
// error with its reason wherever a reader meets it (text, headings, alt text, captions, link words and
// address paths, meta.title and meta.description), case aside; code only with inCode true; a doc under an
// allowIn glob is left alone; off by default; the CLI and MCP lint agree.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { callTool } from '../mcp/tools.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { allowedIn, bannedWordProblems } from './lint-banned-words.js';
import { links } from './link-list.js';

const text = (value) => ({ type: 'text', value });
const para = (...content) => ({ type: 'paragraph', content: content.map((c) => (typeof c === 'string' ? text(c) : c)) });
const link = (href, words) => ({ type: 'link', href, children: [text(words)] });
const falcon = [{ word: 'Project Falcon', reason: 'unreleased' }];
const doc = {
  meta: { title: 'Harbour planner', description: 'What project falcon brings to the harbour office' },
  blocks: [
    { type: 'heading', level: 2, content: [text('Tides')] },
    para('Project Falcon ships in May; the PROJECT FALCONRY club is another thing.'),
    { type: 'image', src: 'shots/tides.png', alt: 'The Project Falcon tide chart' },
    para('Read ', link('#tides', 'the project-falcon notes'), ' and ', link('https://example.com/project-falcon/notes', 'the release notes'), '.'),
    { type: 'code', language: 'sh', code: 'falcon --project "Project Falcon"' },
    para('Run ', { type: 'text', value: 'Project Falcon', marks: ['code'] }, ' locally.'),
  ],
};
const reason = (where = '') => `"%s"${where} is a word the team must not publish: unreleased; take it out`;
const banned = (blocks, options) => lint(blocks, String, options).filter((p) => p.rule === 'banned-words');

/** The CLI's reply to `args`, run in a temp git root holding docs/guide.json and internal/guide.json (both `doc`) and `config` (null: none) as portable-doc.json. */
async function cli(config, args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'banned-words-'));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const folder of ['docs', 'internal']) {
    fs.mkdirSync(path.join(dir, folder));
    fs.writeFileSync(path.join(dir, folder, 'guide.json'), JSON.stringify(doc));
  }
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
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

test('"Project Falcon" in text, meta, alt text, link words and an address path is an error with its reason; code and FALCONRY are not', () => {
  const rows = banned(doc.blocks, { bannedWords: falcon, meta: doc.meta });
  assert.deepEqual(rows.map((p) => [p.path, p.message, p.severity]), [
    ['/meta/description', reason().replace('%s', 'project falcon'), 'error'],
    ['/blocks/1', reason().replace('%s', 'Project Falcon'), 'error'],
    ['/blocks/2', reason(' in the alt text').replace('%s', 'Project Falcon'), 'error'],
    ['/blocks/3', reason().replace('%s', 'project-falcon'), 'error'],
    ['/blocks/3', reason(' in the address https://example.com/project-falcon/notes').replace('%s', 'project-falcon'), 'error'],
  ]);
});

test('inCode true names it in code blocks and inline code too', () => {
  const rows = banned(doc.blocks, { bannedWords: [{ ...falcon[0], inCode: true }], meta: doc.meta });
  assert.deepEqual(rows.filter((p) => p.message.includes(' in code ')).map((p) => p.path), ['/blocks/4', '/blocks/5']);
  assert.equal(rows.length, 7);
});

test('a doc an allowIn glob takes is left alone, from its path or its end from any folder on it', () => {
  const allowed = [{ ...falcon[0], allowIn: ['internal/**'] }];
  assert.equal(allowedIn(['internal/**'], 'internal/guide.json'), true);
  assert.equal(allowedIn(['internal/**'], '../site/internal/a/guide.json'), true);
  assert.equal(allowedIn(['internal/**'], 'docs/guide.json'), false);
  assert.deepEqual(banned(doc.blocks, { bannedWords: allowed, fileName: './internal/guide.json' }), []);
  assert.equal(banned(doc.blocks, { bannedWords: allowed, fileName: 'docs/guide.json' }).length, 4);
});

test('off by default, and lint on the folder names it in docs/ only, as errors, with allowIn internal/**', async () => {
  assert.deepEqual(banned(doc.blocks, { meta: doc.meta }), []);
  const config = { lint: { bannedWords: [{ ...falcon[0], allowIn: ['internal/**'] }] } };
  const r = await cli(config, ['lint', 'docs', 'internal', '--json', '--only', 'banned-words']);
  assert.equal(r.status, 1, r.stderr);
  const rows = JSON.parse(r.stdout).map((d) => [path.normalize(d.file).split(path.sep).join('/'), d.problems.length, [...new Set(d.problems.map((p) => p.severity))]]);
  assert.deepEqual(rows, [['docs/guide.json', 5, ['error']], ['internal/guide.json', 0, []]]);
  const quiet = await cli(null, ['lint', 'docs', 'internal', '--json', '--only', 'banned-words']);
  assert.equal(quiet.status, 0, quiet.stderr);
});

test('a wrong entry is a usage error naming it', async () => {
  for (const [entry, message] of [
    ['Project Falcon', /"lint\.bannedWords" entry 1 must be an object with a word/],
    [{ word: '' }, /entry 1 needs a word/],
    [{ word: 'Falcon', allowIn: 'internal/**' }, /entry 1's allowIn must be a list of globs/],
    [{ word: 'Falcon', why: 'x' }, /entry 1 has the unknown key "why"/],
  ]) {
    const r = await cli({ lint: { bannedWords: [entry] } }, ['lint', 'docs']);
    assert.equal(r.status, 2, JSON.stringify(entry));
    assert.match(r.stderr, message);
  }
});

test('MCP lint gives the rows lint --json gives, and a doc sent under internal/ is left alone', async () => {
  const config = { lint: { bannedWords: [{ ...falcon[0], allowIn: ['internal/**'] }] } };
  const one = (await callTool({}, 'lint', { doc, config, only: ['banned-words'] })).structuredContent;
  const r = await cli(config, ['lint', 'docs/guide.json', '--json', '--only', 'banned-words']);
  assert.deepEqual(one.problems.map((p) => [p.path, p.message, p.severity]), JSON.parse(r.stdout).map((p) => [p.path, p.message, p.severity]));
  const docs = [{ name: 'docs/guide.json', doc }, { name: 'internal/guide.json', doc }];
  const reply = (await callTool({}, 'lint', { docs, config, only: ['banned-words'] })).structuredContent;
  assert.deepEqual(reply.docs.map((d) => [d.name, d.problems.length]), [['docs/guide.json', 5], ['internal/guide.json', 0]]);
});

test('a 1 MB doc with 200 entries is matched in linear time', () => {
  const words = Array.from({ length: 200 }, (_, i) => ({ word: `Code Name ${i}`, reason: 'unreleased' }));
  const line = 'The harbour office opens the gates at dawn, and Code Name 7 is not said. '.repeat(10);
  const blocks = Array.from({ length: 1400 }, () => para(line));
  assert.ok(JSON.stringify(blocks).length > 1_000_000);
  assert.equal(underBudget(1500, () => bannedWordProblems(blocks, links(blocks), { bannedWords: words })).length, 14000);
});

test('check keeps banned-words an error with no lint.severity, so check --fail-on error fails on it', async () => {
  const r = await cli({ lint: { bannedWords: falcon } }, ['check', 'docs', '--fail-on', 'error']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /docs\/guide\.json: error lint banned-words at /);
  const warned = await cli({ lint: { bannedWords: falcon, severity: { 'banned-words': 'warning' } } }, ['check', 'docs', '--fail-on', 'error']);
  assert.doesNotMatch(warned.stdout, /error lint banned-words/, 'lint.severity still sets it');
});
