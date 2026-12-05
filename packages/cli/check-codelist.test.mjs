// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's codelists: render fills a codelist block's missing label from its list ("Norway (NO)"),
// check's codelist check names a value not in its list and a stored label other than the list's, and a list
// file outside the repo or over 1 MB is a config error. Synthetic docs and lists.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fillCodelists } from './codelist.js';
import { main } from './index.js';

// Each call runs the CLI from a temp folder with a .git in it, so the config search stops there.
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

const COUNTRIES = [{ code: 'NO', label: 'Norway' }, { code: 'SE', label: 'Sweden' }];
const field = (value, extra = {}) => ({ type: 'codelist', label: 'Country', codelistId: 'countries', value, ...extra });
const DOC = { title: 'Offices', blocks: [field('NO'), field('XX'), field('SE', { _code_label: 'Swedenn' }), field('DK', { codelistId: 'other' })] };

// A repo (a folder holding .git) inside its own temp folder, so a file beside the repo is outside it.
function repo(codelists = { countries: 'lists/countries.json' }, list = JSON.stringify(COUNTRIES)) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'codelist-')));
  const dir = path.join(top, 'repo');
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'lists'));
  fs.writeFileSync(path.join(dir, 'lists', 'countries.json'), list);
  fs.writeFileSync(path.join(top, 'outside.json'), JSON.stringify(COUNTRIES));
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify({ codelists }));
  fs.writeFileSync(path.join(dir, 'doc.json'), JSON.stringify(DOC));
  return dir;
}

test('render fills a missing label from the configured list: "Norway (NO)" in Markdown and text, the file unchanged', async () => {
  const dir = repo();
  const before = fs.readFileSync(path.join(dir, 'doc.json'), 'utf8');
  const md = await call(dir, ['render', 'doc.json', '--format', 'markdown']);
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /\*\*Country:\*\* Norway \(NO\)/);
  assert.match(md.stdout, /\*\*Country:\*\* XX/, 'a code not in the list is written alone');
  assert.match(md.stdout, /\*\*Country:\*\* Swedenn \(SE\)/, 'a stored label is kept');
  assert.match(md.stdout, /\*\*Country:\*\* DK/, 'a list not configured fills nothing');
  const text = await call(dir, ['render', 'doc.json', '--format', 'text']);
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /Country: Norway \(NO\)/);
  assert.equal(fs.readFileSync(path.join(dir, 'doc.json'), 'utf8'), before);
});

test('check reports a value not in its list and a stored label other than the list\'s', async () => {
  const dir = repo();
  const r = await call(dir, ['check', 'doc.json', '--json']);
  assert.equal(r.status, 1, r.stderr);
  const rows = JSON.parse(r.stdout).filter((p) => p.check === 'codelist');
  assert.deepEqual(rows.map((p) => [p.rule, p.path]), [['codelist-unknown', '/blocks/1/value'], ['codelist-label', '/blocks/2/_code_label']]);
  assert.match(rows[0].message, /"XX" is not in codelist "countries"/);
  assert.match(rows[1].message, /"Swedenn" is not codelist "countries"'s "Sweden" for "SE"/);
  const skipped = await call(dir, ['check', 'doc.json', '--json', '--skip', 'codelist']);
  assert.deepEqual(JSON.parse(skipped.stdout).filter((p) => p.check === 'codelist'), []);
});

test('without codelists the check does not run and prints no count line', async () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'portable-doc.json'), '{}');
  const r = await call(dir, ['check', 'doc.json']);
  assert.doesNotMatch(r.stdout + r.stderr, /codelist/);
});

test('a list file outside the repo, over 1 MB, or not a list of { code, label } is a config error, exit 2', async () => {
  const cases = [
    [repo({ countries: '../outside.json' }), /codelists "countries" file "\.\.\/outside\.json" is outside the repo/],
    [repo(undefined, JSON.stringify([{ code: 'NO', label: 'x'.repeat(1024 * 1024) }])), /more than the 1048576 \(1 MB\) a codelist may/],
    [repo(undefined, '{"NO": "Norway"}'), /must be a JSON list of \{ "code": "NO", "label": "Norway" \}/],
    [repo({ countries: 'lists/none.json' }), /codelists "countries" file "lists\/none\.json" cannot be read \(ENOENT\)/],
  ];
  for (const [dir, error] of cases) {
    for (const args of [['check', 'doc.json'], ['render', 'doc.json', '--format', 'markdown']]) {
      const r = await call(dir, args);
      assert.equal(r.status, 2, `${args[0]}: ${r.stderr}`);
      assert.match(r.stderr, error, args[0]);
    }
  }
});

test('a codelists value that is not a map of ids to files is refused as the config is read', async () => {
  for (const codelists of [[], {}, { countries: '' }, { countries: 3 }]) {
    const r = await call(repo(codelists), ['check', 'doc.json']);
    assert.equal(r.status, 2, JSON.stringify(codelists));
    assert.match(r.stderr, /"codelists" must be an object of codelist ids to JSON files/);
  }
});

test('fillCodelists fills nested blocks as a copy and leaves the doc alone when nothing is missing', () => {
  const lists = new Map([['countries', new Map([['NO', 'Norway']])]]);
  const doc = { blocks: [{ type: 'columns', columns: [[field('SE')], [field('NO')]] }] };
  const filled = fillCodelists(doc, lists);
  assert.notEqual(filled, doc);
  assert.equal(JSON.stringify(doc).includes('_code_label'), false, 'the doc itself is not changed');
  assert.match(JSON.stringify(filled), /"_code_label":"Norway"/);
  const done = { blocks: [field('NO', { _code_label: 'Norge' })] };
  assert.equal(fillCodelists(done, lists), done);
  assert.equal(fillCodelists(doc, null), doc);
});
