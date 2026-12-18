// SPDX-License-Identifier: Apache-2.0
// lint's time-relative: words that go stale ("currently", "new", "next month") in a sentence with no ISO date or
// version number, off until lint.timeRelative, the add and remove lists, a non-English doc getting the add list only,
// not fixed by lint --fix, lint.severity applying, the same rows from MCP lint, and long or hostile text read in linear time.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { callTool } from '../mcp/tools.js';
import { LINT_FIXABLE } from './check-sarif.js';
import { main } from './index.js';
import { lint } from './lint-core.js';
import { timeRelativeProblems } from './lint-time-relative.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lint-time-relative-')));
fs.mkdirSync(path.join(tmp, '.git'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const on = (blocks, options = {}) => lint(blocks, String, { timeRelative: true, ...options }).filter((p) => p.rule === 'time-relative');
const words = (blocks, options) => on(blocks, options).map((p) => /^"([^"]+)"/.exec(p.message)[1]);
const text = (value, marks) => (marks ? { type: 'text', value, marks } : { type: 'text', value });
const para = (...runs) => ({ type: 'paragraph', content: runs.map((r) => (typeof r === 'string' ? text(r) : r)) });
const message = (w) => `"${w}" goes stale as time passes; say the date or version instead, such as "as of December 2026" or "since version 2.3"`;

async function call(args, cwd) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true };
  const back = process.cwd();
  process.chdir(cwd);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

test('a stale word in a sentence with no date or version gives time-relative', () => {
  assert.deepEqual(on([para('This is currently in beta.')]), [{ rule: 'time-relative', path: '/blocks/0', message: message('currently') }]);
  assert.deepEqual(words([para('The new API is out. Exports come soon, next month or next   year.')]), ['new', 'soon', 'next month', 'next year']);
  assert.deepEqual(words([para('Recently, at the moment and these days: the latest, upcoming, newly built tool, today and nowadays.')]), ['Recently', 'at the moment', 'these days', 'latest', 'upcoming', 'newly', 'today', 'nowadays']);
  assert.deepEqual(words([para('This year beats last year.')]), ['This year', 'last year']);
  assert.deepEqual(words([para('Renewal is a brand-new news item.')]), [], 'only whole words, not inside another or a hyphenated one');
  assert.deepEqual(words([para('Ships ', text('cur', ['strong']), text('rently', ['em']), ' soon.')]), ['soon'], 'a word split by marks is not read as its halves');
});

test('a sentence holding an ISO date or a version number is anchored', () => {
  assert.deepEqual(on([para('As of 2026-12-04, this is currently in beta.')]), []);
  assert.deepEqual(on([para('As of ', text('2026-12', ['strong']), ', this is currently in beta.')]), [], 'a date in another text run of the sentence');
  assert.deepEqual(on([para('Since v2 the new API is here.'), para('Version 3.1 is the latest.'), para('From version 4 it ships soon.')]), []);
  assert.deepEqual(words([para('As of 2026-12-04 it is in beta. It is currently slow.')]), ['currently'], 'only the sentence holding it');
});

test('code, maths, quotes, headings, link words and names are left alone', () => {
  assert.deepEqual(on([para('Run ', text('currently', ['code']), ' to see.')]), []);
  assert.deepEqual(on([{ type: 'code', lang: 'sh', code: 'echo "new release soon"' }]), []);
  assert.deepEqual(on([para('Run ', { type: 'inlineCode', value: 'latest' }, ' to see.')]), []);
  assert.deepEqual(on([para('He said "it ships soon" to us.')]), []);
  assert.deepEqual(on([{ type: 'quote', content: [para('It ships soon.')] }, { type: 'heading', level: 2, content: [text('New features')] }]), []);
  assert.deepEqual(on([para('Read ', { type: 'link', href: 'https://example.com/news', content: [text('the latest news')] }, ' first.')]), []);
  assert.deepEqual(on([para('Read ', text('the latest news', [{ type: 'link', href: 'https://example.com/news' }]), ' first.')]), []);
  assert.deepEqual(on([para('The office moved to New York.')]), [], 'a capital mid-sentence is a name');
  assert.deepEqual(words([{ type: 'image', src: 'a.png', alt: 'The new dashboard', caption: 'Released recently.' }]), ['recently', 'new'], 'captions and alt text are words a reader meets');
});

test('timeRelativeAdd and timeRelativeRemove change the list; a doc not in English gets the add list only', () => {
  assert.deepEqual(words([para('Use the new API.')]), ['new']);
  assert.deepEqual(on([para('Use the new API.')], { timeRelativeRemove: ['new'] }), []);
  assert.deepEqual(words([para('This is not done as yet.')], { timeRelativeAdd: ['as yet'] }), ['as yet']);
  assert.deepEqual(on([para('This is not done as yet.')], { timeRelativeAdd: ['as yet'], timeRelativeRemove: ['As Yet'] }), [], 'case aside');
  const nb = { lang: 'nb' };
  assert.deepEqual(on([para('Dette er nytt. The new API is out.')], { meta: nb }), [], 'no English list for nb');
  assert.deepEqual(words([para('Dette er nytt nå. The new API is out.')], { meta: nb, timeRelativeAdd: ['nytt'] }), ['nytt']);
  assert.deepEqual(words([para('The new API is out.')], { meta: { lang: 'en-GB' } }), ['new']);
});

test('off until lint.timeRelative; lint --fix leaves it; lint.severity applies; a wrong list is named; MCP lint gives the same rows', async () => {
  const doc = { blocks: [para('This is currently in beta.'), para('As of 2026-12-04, this is currently in beta.'), para('The new API is out.')] };
  assert.deepEqual(lint(structuredClone(doc.blocks), String).filter((p) => p.rule === 'time-relative'), []);
  assert.equal(LINT_FIXABLE.has('time-relative'), false);
  const dir = path.join(tmp, 'doc');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(doc));
  const plain = await call(['lint', '--json', 'doc.json'], dir);
  assert.deepEqual(JSON.parse(plain.stdout), [], plain.stderr);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { timeRelative: true } }));
  const set = await call(['lint', '--json', 'doc.json'], dir);
  assert.equal(set.status, 1, set.stderr);
  const rows = JSON.parse(set.stdout);
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['time-relative', '/blocks/0'], ['time-relative', '/blocks/2']]);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { timeRelative: true, timeRelativeRemove: ['new'], severity: { 'time-relative': 'error' } } }));
  const removed = JSON.parse((await call(['lint', '--json', 'doc.json'], dir)).stdout);
  assert.deepEqual(removed.map((p) => [p.path, p.severity]), [['/blocks/0', 'error']], 'remove and lint.severity apply');
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { timeRelative: true, timeRelativeAdd: 'as yet' } }));
  assert.match((await call(['lint', 'doc.json'], dir)).stderr, /"lint\.timeRelativeAdd" must be a list of words or phrases/);
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ lint: { timeRelative: true } }));
  assert.equal((await call(['lint', '--fix', 'doc.json'], dir)).status, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8')), doc, 'lint --fix writes no words');

  const strip = (p) => ({ rule: p.rule, path: p.path, message: p.message });
  const viaConfig = (await callTool({}, 'lint', { doc, config: { lint: { timeRelative: true } } })).structuredContent.problems;
  assert.deepEqual(viaConfig.map(strip), rows.map(strip));
  assert.deepEqual((await callTool({}, 'lint', { doc })).structuredContent.problems, []);
});

const direct = (blocks) => timeRelativeProblems(blocks, { on: true }).map((p) => `${p.path} ${/^"([^"]+)"/.exec(p.message)[1]}`);
const linked = (value) => text(value, [{ type: 'link', href: 'https://example.com' }]);
const rows = (n, w, at = '/blocks/0') => Array.from({ length: n }, () => ({ rule: 'time-relative', path: at, message: message(w) }));

test('quotes with no closer, quotes and links before many hits, and a capital after a long run with no word are read in linear time', () => {
  // As before: a quote opens at its mark and closes at the first mark after it that closes it; one never closed quotes nothing.
  assert.deepEqual(direct([para('He said “soon”, «new» and ‘latest’, then “today, and ‘ currently.')]), ['/blocks/0 today', '/blocks/0 currently']);
  assert.deepEqual(direct([para('" new " new " soon')]), ['/blocks/0 new', '/blocks/0 soon']);
  assert.deepEqual(direct([para(linked('new'), ' new ', linked(''), 'new soon ', linked('the latest'), ' today')]), ['/blocks/0 new', '/blocks/0 new', '/blocks/0 soon', '/blocks/0 today']);
  assert.deepEqual(direct([para('— New ships soon. New is out. 42 New ones.')]), ['/blocks/0 New', '/blocks/0 soon', '/blocks/0 New']);

  const n = 20000;
  const unclosed = [para(`${'“'.repeat(n)}${'‘'.repeat(n)}${'«'.repeat(n)} new`)];
  assert.deepEqual(underBudget(250, () => timeRelativeProblems(unclosed, { on: true })), rows(1, 'new'));
  const quotedThenHits = [para(`${'"a" “b” '.repeat(n)}${'new '.repeat(n)}`)];
  assert.deepEqual(underBudget(250, () => timeRelativeProblems(quotedThenHits, { on: true })), rows(n, 'new'));
  const linksThenHits = [para(...Array.from({ length: n }, () => linked('x')), ' new'.repeat(n))];
  assert.deepEqual(underBudget(250, () => timeRelativeProblems(linksThenHits, { on: true })), rows(n, 'new'));
  const capitals = [para(`${'-'.repeat(4 * n)}${' New'.repeat(n)}`)];
  assert.deepEqual(underBudget(250, () => timeRelativeProblems(capitals, { on: true })), rows(1, 'New'));
});

test('added phrases are matched as before, case aside and first in order, and a long one is read in linear time', () => {
  const added = (value, add) => timeRelativeProblems([para(value)], { on: true, lang: 'nb', add }).map((p) => /^"([^"]+)"/.exec(p.message)[1]);
  assert.deepEqual(added('next month, next week and next monthly; next-month.', ['next', 'next month']), ['next month', 'next', 'next']);
  assert.deepEqual(added('a b c b c a \t b a_b', ['a b', 'b c']), ['a b', 'b c', 'a b']);
  assert.deepEqual(added('SOON ſoon Sóon kKk KK Σς σσ.', ['soon', 'kk', 'σσ']), ['SOON', 'ſoon', 'σσ']);
  assert.deepEqual(added('I am ı and i, (new) x(new) [a.b]', ['i', '(new)', '[a.b]']), ['I', 'i', '(new)', '[a.b]']);

  // A phrase of many words over a long run of its first word: each place was read up to the phrase's length.
  const long = `${'a '.repeat(400)}b`;
  const run = [para(`${'a '.repeat(600000)}b`)];
  assert.deepEqual(underBudget(250, () => timeRelativeProblems(run, { on: true, lang: 'nb', add: [long] })), rows(1, long));
  const longer = `${'a '.repeat(20000)}b`;
  assert.deepEqual(underBudget(250, () => timeRelativeProblems([para(`${'a '.repeat(40000)}c`)], { on: true, lang: 'nb', add: [longer, 'a'] })), rows(40000, 'a'));
});
