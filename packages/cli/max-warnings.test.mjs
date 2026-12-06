// SPDX-License-Identifier: Apache-2.0
// check and lint --max-warnings <n> (and lint.maxWarnings in portable-doc.json): warnings pass up to n,
// one more fails the run with "N warnings, more than the allowed M", and an error fails as before.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';

const text = (value) => [{ type: 'text', value }];
const heading = (level, value) => ({ type: 'heading', level, content: text(value) });
// A 40-word sentence: one long-sentence warning and nothing else.
const long = (n) => ({ type: 'paragraph', content: text(`${Array.from({ length: 40 }, (_, i) => `w${n}x${i}`).join(' ')}.`) });
const warned = (n) => ({ blocks: [heading(1, `Tides ${n}`), long(n)] });
// A heading jump, which lint.severity below makes an error, beside its warning.
const jumpy = { blocks: [heading(1, 'Currents'), heading(3, 'Rip currents'), long(9)] };

/** A temp folder, a git root, with content/ holding `count` docs of one warning each, and portable-doc.json when `config`. */
function folder(count, config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-warnings-'));
  fs.mkdirSync(path.join(dir, '.git'));
  fs.mkdirSync(path.join(dir, 'content'));
  if (config) fs.writeFileSync(path.join(dir, 'portable-doc.json'), JSON.stringify(config));
  for (let n = 0; n < count; n++) fs.writeFileSync(path.join(dir, 'content', `doc${n}.json`), JSON.stringify(warned(n)));
  return dir;
}

/** main(args) run in `dir`, as { status, stdout, stderr }. */
async function call(dir, args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: true, env: {} };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(args, io);
  } finally {
    process.chdir(back);
  }
  return r;
}

const OVER = /^5 warnings, more than the allowed 4$/m;

test('five warnings and no errors: exit 1 without a maximum, 0 with --max-warnings 5, 1 with 4 and the line', async () => {
  const dir = folder(5);
  for (const command of ['check', 'lint']) {
    assert.equal((await call(dir, [command, 'content'])).status, 1, command);
    const at = await call(dir, [command, 'content', '--max-warnings', '5']);
    assert.equal(at.status, 0, `${command}: ${at.stderr}`);
    assert.doesNotMatch(at.stderr, /more than the allowed/);
    const over = await call(dir, [command, 'content', '--max-warnings', '4']);
    assert.equal(over.status, 1, command);
    assert.match(over.stderr, OVER, command);
    assert.match(over.stdout, /long-sentence/, `${command} still lists the warnings`);
  }
});

test('lint.maxWarnings in portable-doc.json does the same, and the flag wins over it', async () => {
  for (const command of ['check', 'lint']) {
    assert.equal((await call(folder(5, { lint: { maxWarnings: 5 } }), [command, 'content'])).status, 0, command);
    const over = await call(folder(5, { lint: { maxWarnings: 4 } }), [command, 'content']);
    assert.equal(over.status, 1, command);
    assert.match(over.stderr, OVER, command);
    assert.equal((await call(folder(5, { lint: { maxWarnings: 4 } }), [command, 'content', '--max-warnings', '5'])).status, 0, command);
  }
  const bad = await call(folder(1, { lint: { maxWarnings: -1 } }), ['lint', 'content']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /"lint\.maxWarnings" must be a whole number from 0/);
});

test('check counts the warnings a baseline leaves, not those it hides', async () => {
  const dir = folder(5);
  await call(dir, ['check', 'content', '--write-baseline', 'base.json']);
  fs.writeFileSync(path.join(dir, 'content', 'doc5.json'), JSON.stringify(warned(5)));
  assert.equal((await call(dir, ['check', 'content', '--baseline', 'base.json', '--max-warnings', '1'])).status, 0);
  const over = await call(dir, ['check', 'content', '--baseline', 'base.json', '--max-warnings', '0']);
  assert.equal(over.status, 1);
  assert.match(over.stderr, /^1 warning, more than the allowed 0$/m);
});

test('an error still fails, however many warnings are allowed', async () => {
  const dir = folder(1, { lint: { severity: { 'heading-jump': 'error' } } });
  fs.writeFileSync(path.join(dir, 'content', 'jumpy.json'), JSON.stringify(jumpy));
  for (const command of ['check', 'lint']) {
    const r = await call(dir, [command, 'content', '--max-warnings', '100']);
    assert.equal(r.status, 1, command);
    assert.match(r.stdout, /error (?:lint )?heading-jump/, command);
    assert.doesNotMatch(r.stderr, /more than the allowed/, command);
  }
  const both = await call(dir, ['check', 'content', '--max-warnings', '1', '--fail-on', 'warning']);
  assert.equal(both.status, 2);
  assert.match(both.stderr, /--max-warnings .* cannot go with --fail-on warning/);
});

test('--json carries maxWarnings, warnings and exceeded, and --format ndjson its summary line', async () => {
  const dir = folder(5);
  for (const command of ['check', 'lint']) {
    for (const [max, exceeded] of [['5', false], ['4', true]]) {
      const r = await call(dir, [command, 'content', '--json', '--max-warnings', max]);
      const out = JSON.parse(r.stdout);
      assert.deepEqual([out.maxWarnings, out.warnings, out.exceeded], [Number(max), 5, exceeded], command);
      assert.ok(Array.isArray(out.problems), command);
      assert.equal(r.status, exceeded ? 1 : 0, command);
    }
    const lines = (await call(dir, [command, 'content', '--format', 'ndjson', '--max-warnings', '4'])).stdout.trim().split('\n').map((l) => JSON.parse(l));
    const summary = lines.at(-1);
    assert.deepEqual([summary.type, summary.warnings, summary.maxWarnings, summary.exceeded, summary.exit], ['summary', 5, 4, true, 1], command);
  }
});
