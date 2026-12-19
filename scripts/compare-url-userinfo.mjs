// SPDX-License-Identifier: Apache-2.0
// node --test scripts/compare-url-userinfo.mjs
// Reproduce the PR table and sweep against the pinned pre-fix tree without switching branches.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { casesFor, outputs, overlaps, passwords, regressions } from './lib/url-userinfo-cases.mjs';

const base = '89e2df7af67d76937ae375af8cb5c71c8d1bcca3';
const root = fileURLToPath(new URL('../', import.meta.url));

async function load(dir) {
  const files = ['postman-import.js', 'shell-secrets.js', 'url-secret.js'];
  return Object.assign({}, ...await Promise.all(files.map((file) => import(pathToFileURL(join(dir, 'packages/text', file))))));
}

function unpack(dir) {
  const files = ['package.json', 'packages/text', 'packages/validate', 'spec'];
  const input = execFileSync('git', ['archive', base, '--', ...files], { cwd: root, maxBuffer: 32 * 1024 * 1024 });
  mkdirSync(join(dir, 'node_modules/@portable-doc'), { recursive: true });
  execFileSync('tar', ['-xf', '-', '-C', dir], { input });
  for (const name of ['validate', 'text']) {
    symlinkSync(join(dir, 'packages', name), join(dir, 'node_modules/@portable-doc', name), 'dir');
  }
  symlinkSync(join(root, 'node_modules/markdown-it'), join(dir, 'node_modules/markdown-it'), 'dir');
}

const prefixes = [
  'ghp_', 'gho_', 'ghu_', 'ghs_', 'ghr_', 'github_pat_', 'glpat-', 'xoxa-', 'xoxb-', 'xoxp-', 'xoxr-', 'xoxs-',
  'npm_', 'sk_live_', 'sk_test_', 'rk_live_', 'rk_test_', 'sk-', 'AKIA', 'ASIA', 'AIza',
];
const punctuation = [...'@=;&:/%#?"\'\\', '%40', '//', '@TAIL;more=abc', '@a=b'];
const masked = 'https://(hidden)@host/x';

function* contexts(input, withUser, shown = masked) {
  yield [input, shown, withUser];
  const json = (url) => JSON.stringify({ url, mail: 'a@b' });
  const form = (url) => `url=${JSON.stringify(url)}&mail=a@b`;
  const single = (url) => "url='" + url.replace(/['\\]/g, "\\$&") + "'&mail=a@b";
  for (const wrap of [json, form, single]) yield [wrap(input), wrap(shown)];
}

function* sweep() {
  for (const prefix of prefixes) {
    for (const suffix of ['Syn', 'Synthetic1234567890']) yield* contexts(`https://${prefix}${suffix}@host/x`, masked);
    for (const user of ['u', 'team;ci', 'team&ci']) {
      for (const mark of punctuation) {
        yield* contexts(`https://${user}:${prefix}Synth${mark}Tail9@host/x`, `https://${user}:(hidden)@host/x`);
      }
    }
  }
  for (const sep of ['?', '#', ';', '&']) {
    for (const field of ['token', 'access_token', 'password']) {
      for (const nested of ['x=1', 'to=a']) {
        yield* contexts(`https://u:p@TAIL${sep}${field}=abc?${nested}@Synth9`, 'https://u:(hidden)', 'https://(hidden)');
      }
    }
  }
  // Postman also accepts bracketed names and names beyond the URL pair scanner's size limit.
  for (const name of ['token[]', 'access_token[0]', 'token' + 'x'.repeat(64)]) {
    yield [`https://u:p@h?${name}=abc?x=1@Synth9`, 'https://(hidden)'];
  }
  for (const token of ['Synth123', 'SyntheticWithoutDigit']) yield* contexts(`https://${token}@host/x`, masked);
}

// Credit neither version for keeping more of an ambiguous suffix. Require an
// exact mask of the whole password and preservation of any clear recipient.
function equivalent(input, before, expected) {
  if (before === expected) return true;
  for (const tail of ['host#ref@x', 'host//section@x?to=a@b', 'host:8443/a@b?to=c@d']) {
    if (!input.endsWith('@' + tail)) continue;
    const full = expected.slice(0, expected.indexOf('(hidden)@') + '(hidden)@'.length) + tail;
    return before === full || before === full.replace('//section', '//(hidden)');
  }
  return false;
}

const labels = { raw: 'R', postman: 'P', shell: 'S', command: 'C', bare: 'B', environment: 'E', shared: 'U' };
const code = (s) => '`' + s.replaceAll('\n', '\\n') + '`';
function group(values) {
  const groups = new Map();
  for (const [key, text] of Object.entries(values)) {
    const prefix = { command: 'curl --url ', bare: 'curl ', environment: 'DB=' }[key] ?? '';
    assert.ok(text.startsWith(prefix));
    const value = text.slice(prefix.length);
    groups.set(value, (groups.get(value) ?? '') + labels[key]);
  }
  return [...groups].map(([value, keys]) => keys + ' ' + code(value)).join('<br>');
}

test('compare synthetic URL masking with main', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'url-userinfo-'));
  const main = join(dir, 'main');
  t.after(() => rmSync(main, { recursive: true, force: true }));
  unpack(main);
  const [old, current] = await Promise.all([load(main), load(root)]);
  t.diagnostic(dir);

  function compare(row) {
    const [input] = row;
    const { actual: before } = outputs(old, row);
    const { actual: after, expected } = outputs(current, row);
    const keys = Object.keys(expected);
    assert.ok(input && keys.length && keys.every((k) => before[k] && after[k] && expected[k]));
    const result = keys.some((k) => after[k] !== expected[k]) ? 'worse'
      : keys.every((k) => equivalent(input, before[k], expected[k])) ? 'equal' : 'better';
    return { input, before, after, expected, result };
  }

  for (const group of [passwords, overlaps, regressions, prefixes, punctuation]) assert.ok(group.length > 0);
  const table = [...passwords.flatMap((p) => casesFor(p)), ...overlaps, ...regressions].map(compare);
  const extra = Array.from(sweep(), compare);
  const header = '| Input | Before (' + base.slice(0, 8) + ') | After | Result |\n| --- | --- | --- | --- |';
  const lines = table.map(({ input, before, after, result }) =>
    `| ${code(input)} | ${group(before)} | ${group(after)} | ${result} |`);
  writeFileSync(join(dir, 'table.md'), [header, ...lines, ''].join('\n'));
  writeFileSync(join(dir, 'sweep.jsonl'), extra.map((row) => JSON.stringify(row) + '\n').join(''));
  for (const [name, rows] of Object.entries({ table, sweep: extra })) {
    assert.ok(rows.length);
    assert.equal(new Set(rows.map((r) => r.input)).size, rows.length);
    const counts = { better: 0, equal: 0, worse: 0 };
    let checks = 0;
    for (const row of rows) {
      counts[row.result]++;
      checks += Object.keys(row.expected).length;
    }
    t.diagnostic(`${name} ${rows.length} inputs, ${checks} outputs ${JSON.stringify(counts)}`);
  }
  assert.deepEqual([...table, ...extra].filter((r) => r.result === 'worse').slice(0, 1), []);
});
