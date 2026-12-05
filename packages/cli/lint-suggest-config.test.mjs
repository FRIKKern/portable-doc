// SPDX-License-Identifier: Apache-2.0
// lint --suggest-config proposes a lint.severity from a folder's problems: a rule with none an error,
// one with up to --max a warning, one with more off; --write merges it into portable-doc.json, the
// rules the file already sets kept and the rest of the file as it was.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { main } from './index.js';

const home = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-suggest-config-'));
// 160 words in sentences of four: a long paragraph with no long sentence.
const long = (n) => ({ id: `p${n}`, type: 'paragraph', text: 'The boat is red. '.repeat(40).trim() });
const image = (n) => ({ id: `i${n}`, type: 'image', src: `https://example.com/boat-${n}.png` });
const DOC = { title: 'Boats', blocks: [...Array.from({ length: 40 }, (_, n) => long(n)), ...Array.from({ length: 3 }, (_, n) => image(n))] };
const CONFIG = { exclude: ['drafts/**'], lint: { headingCase: 'sentence', severity: { 'long-sentence': 'warning' } }, vars: { product: 'Boats' } };

before(() => {
  fs.mkdirSync(path.join(tmp, '.git')); // the config search stops here
  fs.mkdirSync(path.join(tmp, 'docs'));
  fs.writeFileSync(path.join(tmp, 'docs', 'boats.json'), JSON.stringify(DOC));
  process.chdir(tmp);
});
after(() => {
  process.chdir(home);
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}
const section = (stdout) => JSON.parse(stdout.slice(0, stdout.indexOf('\n\n')));

test('no problems is an error, up to 5 a warning with its problems listed, more off with its count', async () => {
  const r = await call(['lint', 'docs', '--suggest-config', '--no-config']);
  assert.equal(r.status, 0, r.stderr);
  const { severity } = section(r.stdout).lint;
  assert.equal(severity['long-sentence'], 'error');
  assert.equal(severity['image-alt'], 'warning');
  assert.equal(severity['long-paragraph'], 'off');
  assert.equal(severity.spelling, undefined, 'spelling needs lint.dictionaries, so it is left out');
  assert.match(r.stdout, /^# long-paragraph +40 {2}off$/m);
  assert.match(r.stdout, /^ {2}image-alt +3 {2}warning$/m);
  assert.match(r.stdout, /^ {2}spelling +0 {2}left out: needs lint\.dictionaries$/m);
  assert.match(r.stdout, /image-alt, 3 problems to fix now:\n(docs\/boats\.json: image-alt at \/blocks\/4[0-2]: .*\n){3}/);
  assert.doesNotMatch(r.stdout, /long-paragraph at/, 'an off rule shows its count, not its problems');
  assert.equal(fs.existsSync(path.join(tmp, 'portable-doc.json')), false, 'nothing is written without --write');
});

test('--max 2 turns a rule with 3 problems off; --max outside 0 to 1000, or without --suggest-config, is a usage error', async () => {
  const r = await call(['lint', 'docs', '--suggest-config', '--max', '2', '--no-config']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(section(r.stdout).lint.severity['image-alt'], 'off');
  assert.equal((await call(['lint', 'docs', '--suggest-config', '--max', '1001', '--no-config'])).status, 2);
  assert.match((await call(['lint', 'docs', '--max', '2', '--no-config'])).stderr, /--max .* goes with --suggest-config/);
  assert.match((await call(['lint', 'docs', '--suggest-config', '--json'])).stderr, /--suggest-config takes/);
});

test('--write merges into portable-doc.json under lint.severity: the rules it sets kept, nothing else changed', async () => {
  const file = path.join(tmp, 'portable-doc.json');
  fs.writeFileSync(file, `${JSON.stringify(CONFIG, null, 2)}\n`);
  const r = await call(['lint', 'docs', '--suggest-config', '--write']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /added \d+ rules to lint\.severity in portable-doc\.json, 1 it set kept\n$/);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { severity, ...lint } = data.lint;
  assert.equal(severity['long-sentence'], 'warning', 'the key the file set wins');
  assert.equal(severity['image-alt'], 'warning');
  assert.equal(severity['long-paragraph'], 'off');
  assert.equal(severity['heading-case'], 'error', 'lint.headingCase is set, so heading-case runs');
  assert.deepEqual(lint, { headingCase: 'sentence' });
  assert.deepEqual({ ...data, lint: undefined }, { ...CONFIG, lint: undefined });
  assert.deepEqual(Object.keys(data), Object.keys(CONFIG));
  // A second run adds nothing and leaves the file as it is.
  const text = fs.readFileSync(file, 'utf8');
  const again = await call(['lint', 'docs', '--suggest-config', '--write']);
  assert.match(again.stdout, /added 0 rules/);
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  assert.equal((await call(['lint', 'docs', '--suggest-config', '--write', '--no-config'])).status, 2);
});
