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

const base = '08fe007e44e230ca67677171be331c3acd14644d';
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
  // Main's bare curl pair rule treats github_pat_ followed by = as a
  // secret name. Its value already includes the host in these six cases.
  const bare = /:github_pat_Synth(?:@a)?=/.test(input) ? 'https://(hidden)' : shown;
  yield [input, shown, withUser, { bare }];
  const json = (url) => JSON.stringify({ url, mail: 'a@b' });
  const form = (url) => `url=${JSON.stringify(url)}&mail=a@b`;
  const single = (url) => "url='" + url.replace(/['\\]/g, "\\$&") + "'&mail=a@b";
  for (const wrap of [json, form, single]) yield [wrap(input), wrap(shown)];
}

function* sweep() {
  // Separate URLs in the same command, list, query, form or JSON string.
  for (const password of ['p', 'p@q', 'p=ss', 'pa%40ss', 'pa;ss']) {
    const first = `https://u:${password}@host/x`;
    const second = 'https://v:q@second/y';
    const urls = [first, second];
    for (const sep of [' ', ',', '|', '?next=', '?x=1&other=', '&other=']) {
      const prefix = sep === '&other=' ? 'url=' : '';
      const shown = prefix + masked + sep + 'https://(hidden)@second/y';
      const shared = prefix + 'https://u:(hidden)@host/x' + sep + 'https://v:(hidden)@second/y';
      yield [prefix + first + sep + second, shown, shared, { urls }];
    }
    for (const wrap of [
      (url) => JSON.stringify({ url, other: second, mail: 'a@b' }),
      (url) => JSON.stringify(JSON.stringify({ url, other: second, mail: 'a@b' })),
      (url) => JSON.stringify({ url, other: second, mail: 'a@b' }).replaceAll('"', '\\"'),
      (url) => `url="${url}"&other="${second}"&mail=a@b`,
    ]) {
      yield [wrap(first), wrap(masked).replace(second, 'https://(hidden)@second/y'), undefined, { urls }];
    }
  }
  for (const key of ['url', 'link']) {
    const first = 'https://u:p@host/x';
    const prefix = key + '=';
    const suffix = '&mail=a@b';
    yield [prefix + first + suffix, prefix + masked + suffix, prefix + 'https://u:(hidden)@host/x' + suffix, { urls: [first] }];
  }
  // An ampersand starts a new field even if the next value is an email.
  for (const field of ['?next=', '#redirect=']) {
    for (const suffix of ['&other=a@b', '&x=1&other=a@b', '&other=https://v:q@second/y']) {
      const inner = 'https://u:p@host/x';
      const prefix = 'https://outer/path' + field;
      const second = 'https://v:q@second/y';
      const urls = suffix.includes(second) ? [inner, second] : [inner];
      const tail = suffix.replace(second, 'https://(hidden)@second/y');
      yield [prefix + inner + suffix, prefix + masked + tail, undefined, { urls }];
    }
  }
  for (const sep of ['?flag', '?x=1', '?x=1&y=2']) {
    const url = 'https://u:p@host/x' + sep;
    const suffix = '&mail=a@b';
    yield [url + suffix, masked + sep + suffix, 'https://u:(hidden)@host/x' + sep + suffix, { urls: [url] }];
  }
  for (const user of ['u?x', 'u#x', 'a@b']) {
    for (const password of ['Pa&ss=Syn9', 'p@a=b', 'p=//Synth9', 'p://Synth9']) {
      yield* contexts(`https://${user}:${password}@host/x`, `https://${user}:(hidden)@host/x`);
    }
  }
  // These user names exercise separators before the password colon.
  for (const name of ['u', 'a@b', 'u?x', 'u#x']) {
    for (const mark of punctuation) {
      const input = `https://${name}:Syn${mark}9@host/x`;
      const shown = `https://${name}:(hidden)@host/x`;
      yield* contexts(input, shown);
      for (const sep of ['?', '#']) {
        const redirect = `https://outer/path${sep}redirect=`;
        yield [redirect + input, redirect + masked, redirect + shown, { urls: [input] }];
      }
      for (const sep of [' ', '\n', '&other=', '?next=', ',']) {
        const prefix = sep === '&other=' ? 'url=' : '';
        const second = 'https://v:q@second/y';
        yield [prefix + input + sep + second, prefix + masked + sep + 'https://(hidden)@second/y', undefined, { urls: [input, second] }];
      }
      for (const depth of [1, 2, 3]) {
        const nest = (url) => {
          let value = JSON.stringify({ url, mail: 'a@b' });
          for (let i = 0; i < depth; i++) value = JSON.stringify({ nested: value });
          return value;
        };
        yield [nest(input), nest(masked)];
      }
    }
  }
  for (const sep of ['?', '#']) {
    const redirect = 'https://h/' + sep + 'next=';
    const url = 'https://app?token=Synth9';
    const safe = redirect + 'https://app?token=(hidden)';
    yield [redirect + url, safe, safe, { urls: [url] }];
  }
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

// Recover source coordinates from the rendered strings, independently of either
// scanner. The synthetic inputs never contain literal replacement markers.
function hidden(input, shown) {
  assert.ok(!input.includes('(hidden)'));
  const [prefix, ...parts] = shown.split('(hidden)');
  assert.ok(input.startsWith(prefix), JSON.stringify({ input, shown }));
  let from = prefix.length;
  const spans = [];
  for (const [index, part] of parts.entries()) {
    const end = index === parts.length - 1 ? input.length - part.length : input.indexOf(part, from + 1);
    assert.ok(end > from && input.startsWith(part, end), JSON.stringify({ input, shown, from, end }));
    spans.push([from, end]);
    from = end + part.length;
  }
  assert.equal(from, input.length);
  return spans;
}

// Fixture boundaries come from the wrappers and literal URLs, not production code.
function tokens(input, urls) {
  if (urls) return urls.map((url) => {
    const at = input.indexOf(url);
    assert.ok(at >= 0);
    return [at, at + url.length];
  });
  const start = input.indexOf('https://');
  assert.ok(start >= 0);
  let end = input.length;
  if (input.startsWith('{')) {
    const mail = input.indexOf('mail');
    assert.ok(mail > start);
    end = input.lastIndexOf(',', mail) - 1;
    while (input[end - 1] === '\\') end--;
  } else if (input.endsWith('&mail=a@b')) end = input.indexOf('&mail=') - 1;
  return [[start, end]];
}

function properties(input, before, after, urls) {
  const allowed = tokens(input, urls);
  assert.ok(allowed.length && allowed.every(([start, end]) => end > start));
  const failures = [];
  for (const k of Object.keys(after)) {
    const prefix = { command: 'curl --url ', bare: 'curl ', environment: 'DB=' }[k] ?? '';
    const spans = (output) => {
      assert.ok(output.startsWith(prefix));
      return hidden(input, output.slice(prefix.length));
    };
    const previous = spans(before[k]);
    const current = spans(after[k]);
    for (const [a, b] of previous) {
      for (let i = a; i < b; i++) {
        if (!current.some(([x, y]) => x <= i && i < y)) {
          failures.push({ rule: 'I1', k, a, b, i });
          break;
        }
      }
    }
    for (const [a, b] of current) {
      if (!allowed.some(([x, y]) => x <= a && b <= y)) failures.push({ rule: 'I2', k, a, b, allowed });
    }
  }
  return failures;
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

test('a missing mask fails I1 and a mask hiding the next field fails I2', () => {
  const first = 'https://u:p@host/x';
  const input = first + '&mail=a@b';
  const before = { raw: masked + '&mail=a@b' };
  assert.equal(properties(input, before, { raw: input }, [first])[0].rule, 'I1');
  assert.equal(properties(input, before, { raw: 'https://(hidden)@b' }, [first])[0].rule, 'I2');
});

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
    // The shared API exposes offsets too. Cross-check the independent mapping
    // against both public span lists, including inputs with multiple @ signs.
    if (expected.shared) {
      for (const [api, rendered] of [[old, before], [current, after]]) {
        assert.deepEqual(hidden(input, rendered.shared), api.urlPasswords(input).map(({ start, end }) => [start, end]));
      }
    }
    const failures = properties(input, before, after, row[3]?.urls);
    const result = failures.length || keys.some((k) => after[k] !== expected[k]) ? 'worse'
      : keys.every((k) => equivalent(input, before[k], expected[k])) ? 'equal' : 'better';
    return { input, before, after, expected, result, failures };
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
    assert.ok(rows.some((r) => Object.values(r.before).some((s) => s.includes('(hidden)'))), 'no main masks');
    assert.ok(rows.some((r) => Object.values(r.after).some((s) => s.includes('(hidden)'))), 'no branch mask');
    assert.equal(new Set(rows.map((r) => r.input)).size, rows.length);
    const counts = { better: 0, equal: 0, worse: 0 };
    let checks = 0;
    for (const row of rows) {
      counts[row.result]++;
      checks += Object.keys(row.expected).length;
    }
    for (const rule of ['I1', 'I2']) {
      const failed = rows.flatMap((r) => r.failures).filter((f) => f.rule === rule);
      t.diagnostic(`${name} ${rule}: ${failed.length} violations across ${checks} outputs`);
    }
    t.diagnostic(`${name} ${rows.length} inputs, ${checks} outputs ${JSON.stringify(counts)}`);
  }
  assert.equal([...table, ...extra].find((r) => r.result === 'worse'), undefined);
});
