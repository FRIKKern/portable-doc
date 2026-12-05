// SPDX-License-Identifier: Apache-2.0
// portable-doc.json's codelists: render fills a codelist value's missing label from its list, and check's
// codelist check names values not in their list and stored labels the list labels otherwise. A list file
// outside the repo, or over 1 MB, is a config error. Synthetic repos in a temp folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'codelist-')));
const write = (file, data) => {
  fs.mkdirSync(path.dirname(path.join(tmp, file)), { recursive: true });
  fs.writeFileSync(path.join(tmp, file), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`);
};
// Each repo has a .git, so the config search stops there and "inside the repo" means inside it.
const repo = (name, codelists) => {
  fs.mkdirSync(path.join(tmp, name, '.git'), { recursive: true });
  write(`${name}/portable-doc.json`, { codelists });
};
async function call(cwd, ...args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(path.join(tmp, cwd));
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const code = (value, label) => ({ type: 'codelist', label: 'Country', codelistId: 'countries', value, ...(label === undefined ? {} : { _code_label: label }) });
const COUNTRIES = [{ code: 'NO', label: 'Norway' }, { code: 'SE', label: 'Sweden' }];

repo('main', { countries: 'codelists/countries.json' });
write('main/codelists/countries.json', COUNTRIES);
write('main/docs/trip.json', { title: 'Trip', blocks: [code('NO'), code('XX'), code('SE', 'Svensk'), code('SE', 'Sweden')] });
write('main/docs/plain.json', { title: 'Plain', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'No lists here.' }] }] });

test('render fills a missing label from the list: "Norway (NO)" in Markdown and text; a stored label is kept', async () => {
  const md = await call('main', 'render', 'docs/trip.json', '--format', 'markdown');
  assert.equal(md.status, 0, md.stderr);
  assert.match(md.stdout, /\*\*Country:\*\* Norway \(NO\)/);
  assert.match(md.stdout, /\*\*Country:\*\* XX\n/);
  assert.match(md.stdout, /\*\*Country:\*\* Svensk \(SE\)/);
  const text = await call('main', 'render', 'docs/trip.json', '--format', 'text');
  assert.match(text.stdout, /^Country: Norway \(NO\)$/m);
  // The doc file itself is unchanged.
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'main/docs/trip.json'), 'utf8')).blocks[0]._code_label, undefined);
});

test('check names a value not in its list and a stored label that differs; --skip codelist leaves it out', async () => {
  const r = await call('main', 'check', 'docs', '--json');
  assert.equal(r.status, 1, r.stderr);
  const rows = JSON.parse(r.stdout).filter((p) => p.check === 'codelist');
  assert.deepEqual(rows.map((p) => [path.basename(p.file), p.rule, p.path]), [['trip.json', 'codelist-unknown', '/blocks/1'], ['trip.json', 'codelist-label', '/blocks/2']]);
  assert.match(rows[0].message, /XX.* is not in codelist .*countries/);
  assert.match(rows[1].message, /Svensk.*Sweden/);
  const skipped = await call('main', 'check', 'docs', '--skip', 'codelist', '--json');
  assert.deepEqual(JSON.parse(skipped.stdout).filter((p) => p.check === 'codelist'), []);
  const picked = await call('main', 'check', 'docs', '--rule', 'codelist-unknown', '--json');
  assert.deepEqual(JSON.parse(picked.stdout).map((p) => p.rule), ['codelist-unknown']);
});

test('a doc with no codelist block runs no codelist check', async () => {
  const r = await call('main', 'check', 'docs/plain.json');
  assert.notEqual(r.status, 2, r.stderr);
  assert.doesNotMatch(r.stdout + r.stderr, /codelist/);
});

test('a list file outside the repo, over 1 MB, or not a list is a config error; an address is refused unread', async () => {
  repo('out/repo', { countries: '../countries.json' });
  write('out/countries.json', COUNTRIES);
  write('out/repo/docs/trip.json', { blocks: [code('NO')] });
  for (const args of [['check', 'docs'], ['render', 'docs/trip.json', '--format', 'text']]) {
    const r = await call('out/repo', ...args);
    assert.equal(r.status, 2, args[0]);
    assert.match(r.stderr, /portable-doc\.json\W* codelists\.\W?countries\W? .*countries\.json.* is outside the repo/, args[0]);
  }
  repo('big', { countries: 'countries.json' });
  write('big/countries.json', `[${'{"code":"NO","label":"Norway"},'.repeat(40000)}{"code":"SE"}]`);
  write('big/trip.json', { blocks: [code('NO')] });
  const big = await call('big', 'check', 'trip.json');
  assert.equal(big.status, 2);
  assert.match(big.stderr, /is over 1 MB/);
  repo('shape', { countries: 'countries.json' });
  write('shape/countries.json', { NO: 'Norway' });
  write('shape/trip.json', { blocks: [code('NO')] });
  assert.match((await call('shape', 'check', 'trip.json')).stderr, /must be a list of \{ "code": "NO", "label": "Norway" \}/);
  repo('web', { countries: 'https://example.com/countries.json' });
  write('web/trip.json', { blocks: [code('NO')] });
  const web = await call('web', 'check', 'trip.json');
  assert.equal(web.status, 2);
  assert.match(web.stderr, /"codelists" must map each codelist id to a JSON file in the repo/);
});
