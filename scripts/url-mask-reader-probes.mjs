// SPDX-License-Identifier: Apache-2.0
// Synthetic literal expectations live outside the reader and the renderer.
// This file runs only inside the pipe-checked worker.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readUrlTokens } from '../packages/text/url-mask-readers.js';
import { MaskingRefused, renderProtected } from '../packages/text/url-mask-map.js';
import { completeProbes, diagnose, requireInvariant, requireReach } from './lib/url-mask-diagnostics.mjs';
import { protection } from './lib/url-mask-checks.mjs';
import { draws, linkGrammar, referenceLabels, uncertainLinks } from './lib/url-mask-grammar.mjs';
import { trace as partition } from './lib/url-userinfo-baseline.mjs';
import { prefixes, verdicts } from './lib/url-userinfo-cases.mjs';
import { growthRatio } from './lib/growth-ratio.mjs';
import { threadMicros } from './lib/thread-cpu.mjs';

const rows = [
  ['https://guest@h/mod@v1', 'https://guest@h/mod@v1'],
  ['https://guest@h:443/mod@v1', 'https://guest@h:443/mod@v1'],
  ['https://h:8443//users/@me', 'https://h:8443//users/@me'],
  ['https://[::1]:80/u/@me', 'https://[::1]:80/u/@me'],
  ['https://[::1]/@me', 'https://[::1]/@me'],
  ['https://h:8443?token=a@b', 'https://h:8443?token=(hidden)'],
  ['https://u:@h', 'https://u:@h'],
  ['https://u:p@', 'https://u:(hidden)@'],
  ['https://u:p@one/path@two', 'https://u:(hidden)@two'],
  ['https://u:p%40%2F%3F%23%3A%26%3B@h', 'https://u:(hidden)@h'],
  ['https://u%3Ap@h', 'https://u%3Ap@h'],
  ['https://u:p%Z"q@h', 'https://u:(hidden)@h'],
  ['https://u:p@h?foo:bar=1&mail=a@b', 'https://u:(hidden)@h?foo:bar=1&mail=a@b'],
  ['https://u:p@h#foo:bar=1&mail=a@b', 'https://u:(hidden)@h#foo:bar=1&mail=a@b'],
  ['https://u:p@h?token=abc?x=1@b&to=a@b', 'https://u:(hidden)@(hidden)?token=(hidden)&to=a@b'],
  ['https://u:123;token=abc@h', 'https://u:(hidden);token=(hidden)'],
  ['https://h?next=https://u:123;ab=cd@h&mail=a@b', 'https://h?next=https://u:(hidden)@h&mail=a@b'],
  ['https://h?token=https://u:p@h?a=b&mail=a@b', 'https://h?token=(hidden)?a=(hidden)&mail=a@b'],
  ['https://h?token=abc#visible', 'https://h?token=(hidden)#visible'],
  ['path?next=https://u:p@h&mail=a@b', 'path?next=https://u:(hidden)@h&mail=a@b'],
  ['jdbc:sqlserver://h:1433;user=sa;password=ab//cd@x;db=z', 'jdbc:sqlserver://h:1433;user=sa;password=(hidden);db=z'],
  ['Server=h;Password=x=y;User=ab@h', 'Server=h;Password=(hidden);User=ab@h', { context: 'connection' }],
  ['//u:p@h,//v:q@h|{{proto}}://i:r@j', '//u:(hidden)@h,//v:(hidden)@h|{{proto}}://i:(hidden)@j'],
  ['s+.-9://u:p@h<mail@x>\u0060//i:r@j\u0060', 's+.-9://u:(hidden)@h<mail@x>\u0060//i:(hidden)@j\u0060'],
  ['"https://u:p@h"@x', '"https://u:(hidden)@h"@x'],
  ['url="https://u:p&x=1@h"&mail=a@b', 'url="https://u:(hidden)@h"&mail=a@b'],
  ['url="https://u:p\\"&x=1@h"&mail=a@b', 'url="https://u:(hidden)@h"&mail=a@b'],
  ['note=x\r\n//u:p&ss@h', 'note=x\r\n//u:(hidden)@h'],
  ['https://u:p&ss@h', 'https://u:(hidden)@h', { context: 'field' }],
  ['u:p@h', 'u:(hidden)@h', { context: 'address' }],
  ['url=https://u:p@h,https://i:q@j&mail=a@b', 'url=https://u:(hidden)@h,https://i:(hidden)@j&mail=a@b'],
  ['https://h?to=//u:p@h;//i:q@j&mail=a@b', 'https://h?to=//u:(hidden)@h;//i:(hidden)@j&mail=a@b'],
  ['https://u:p="x@h https://i:q@j"', 'https://u:(hidden)@h https://i:(hidden)@j"'],
  ['path?token=x#visible', 'path?token=(hidden)#visible'],
  ['https://u:p@h:8443?token=a@b', 'https://u:(hidden)@(hidden):8443?token=(hidden)'],
  ['https://h?to=https://u:123;token=a@b', 'https://h?to=https://u:(hidden);token=(hidden)'],
  ['https://abcdef1@h', 'https://abcdef1@h'],
  ['https://abcdefg1@h', 'https://(hidden)@h'],
  ['https://abcdefghijklmnopqrs@h', 'https://abcdefghijklmnopqrs@h'],
  ['https://abcdefghijklmnopqrst@h', 'https://(hidden)@h'],
  ['[https://h#token=x](https://docs.example/guide)', '[https://h#token=x](https://docs.example/guide)'],
  ['https://h#token=x]', 'https://h#token=(hidden)]'],
  ['[https://h?token=x](https://docs.example/guide)', '[https://h?token=x](https://docs.example/guide)'],
  ['[[https://h#token=x]](https://docs.example/guide)', '[[https://h#token=x]](https://docs.example/guide)'],
  ['[[https://h?token=x]](https://docs.example/guide)', '[[https://h?token=x]](https://docs.example/guide)'],
  ['[((https://h#token=x))](https://docs.example/guide)', '[((https://h#token=x))](https://docs.example/guide)'],
  ['[docs](https://h/a(bd#token=x) tail', '[docs](https://h/a(bd#token=x) tail'],
  ['[![alt](https://h#token=x)PUBLIC](https://example)', '[![alt](https://h#token=x)PUBLIC](https://example)'],
  ['[docs](https://h "https://h#token=x) tail', '[docs](https://h "https://h#token=x) tail'],
  ['[docs](\nhttps://h#token=x)', '[docs](\nhttps://h#token=x)'],
  ...[
    '![<https://x/]> [x]key=abc][ref]',
    '![<https://x/]> [x]#token=abc][ref]',
    '![<https://x/]> [[x]]password=abc][ref]',
    '![<https://x/]> [x](https://h#token=y)key=abc][ref]',
    '![<https://x/]> [x]key=abc](https://h#token=y)',
  ].map(alt => {
    const input = alt.endsWith('[ref]') ? alt + '\n\n[ref]: https://docs.example/guide' : alt;
    return [input, input];
  }),
  ...['[see #token=abc][ref]', '[password=abc][ref]', '![chart #token=abc][ref]', '[token=abc][]', '[password=abc]']
    .map((label, i) => {
      const input = label + (i === 4 ? '' : '\n\n' + (i === 3 ? '[token=abc]' : '[ref]') + ': https://docs.example/guide');
      return [input, input];
    }),
];

function check(input, expected, options, reader = readUrlTokens, sample) {
  // Literal rows have a unique source partition. Trees carry planted
  // coordinates so neither side obtains its owners from the reader.
  sample ??= { source: input, owners: partition(input, expected).hidden, separators: [], neighbours: [] };
  const tokens = reader(input, options);
  if (input.includes('[') && !options?.context) requireInvariant(!tokens.length, 'I2');
  const trace = { shown: input, size: input.length, pieces: [['copy', input.length, input.length]] };
  const output = renderProtected(trace, tokens);
  assert.notEqual(output, trace);
  // A missing first mask shifts all later token ids. Prove coverage
  // before comparing those ids with the independently planted owners.
  protection(sample, sample.owners, { hidden: output.hidden, shown: output.shown });
  protection(sample, [], output, false);
  assert.ok(output.shown === expected, 'wrong rendering');
}

let count = 0, controls = 0, refusals = 0, growth = 0;
await test('reader verdicts, boundaries, controls and cost', () => {
  let dropped = 0;
  const run = (input, expected, options) => diagnose('reader row ' + ++count, () => {
    check(input, expected, options);
    if (expected.split('(hidden)').length > 2) {
      const rest = readUrlTokens(input, options).slice(1);
      assert.throws(() => check(input, expected, options, () => rest), /I1/);
      dropped++;
    }
  });
  requireReach(rows.length);
  // The prior targets remain recorded in rows. Only complete URLs with
  // exact offsets are eligible. All other cases must have zero grants.
  const active = new Map([
    [6, 'https://h:8443?token=(hidden)'],
    [9, 'https://u:(hidden)@one/path@two'],
    [10, 'https://u:(hidden)@h'],
    [13, 'https://u:(hidden)@h?foo:bar=1&mail=a@b'],
    [14, 'https://u:(hidden)@h#foo:bar=1&mail=a@b'],
    [15, 'https://u:(hidden)@h?token=(hidden)&to=a@b'],
    [18, 'https://h?token=(hidden)&mail=a@b'],
    [19, 'https://h?token=(hidden)#visible'],
    [35, 'https://u:(hidden)@h:8443?token=(hidden)'],
  ]);
  for (const [i, [input, , options]] of rows.entries()) run(input, active.get(i + 1) ?? input, options);
  assert.equal(count, 60);
  assert.equal(new Set(prefixes).size, 21);
  for (const prefix of prefixes) {
    const source = 'https://' + prefix + 'x@h';
    run(source, source);
  }
  for (const [i, { row: [input] }] of verdicts.entries())
    for (const policy of ['userinfo', 'shared'])
      run(input, i === 14 ? 'https://u:(hidden)@h?token=(hidden)' : input, { policy });
  assert.equal(dropped, 4);
  for (const [input, context] of [
    ['jdbc:postgresql://h/db?password=abc&user=public', 'connection'],
    ['jdbc:postgresql://h/token?user=public', 'connection'],
    ['Password=abc\r\nUser=public;', 'connection'],
    ['Server=h;Password="abc";', 'connection'],
    ['u:p@h;v:q@j', 'address'], ['u:p@h|v:q@j', 'address'],
    ['//u:p@h)mail@j', 'text'],
    ['https://h?token=https://i/guide;public=visible', 'field'],
    ['{"url":"https://u:p@h","mail":"a@b"}', 'field'],
    ['[1,2]: /doc (https://h#token=y)', 'text'],
    ['["https://h#token=x"]: /doc', 'text'],
    ['{"ok":1} [docs](/guide)', 'text'], ['[docs](/guide) {"ok":1}', 'text'],
    ['https://h#token=abc|https://docs.example/guide', 'text'],
    ['https://h#token=abc,https://docs.example/guide', 'field'],
  ]) run(input, input, { context });
  let families = 0;
  for (const [i, draw] of draws(0x3653, 24).entries()) {
    diagnose('deferred containers', d => {
      const p = d.tail.join('');
      for (const sep of ['|', ',', ' ']) {
        for (const context of ['text', 'field']) {
          for (const tail of ['https://docs.example/guide', 'https://v:' + p + '@j']) {
            const source = 'https://h#token=' + p + sep + tail;
            check(source, source, { context });
            families++;
          }
        }
        const address = 'u:' + p + '@h' + sep + 'v:' + p + '@j';
        check(address, address, { context: 'address' });
        families++;
      }
      for (const q of ['', '"', "'"]) {
        const source = 'Server=h;Password=' + q + p + q + ';User=public;';
        check(source, source, { context: 'connection' });
        families++;
      }
    }, draw, undefined, [i, 75]);
  }
  assert.equal(families, 24 * 18);
  let links = 0;
  for (const [i, draw] of draws(0x3653, 24).entries()) {
    for (let variant = 0; variant < 16; variant++) {
      diagnose('link grammar', d => {
        const [left, body, right] = [...linkGrammar({ ...d, depth: i % 4 + 1 })][variant];
        const source = body ? left + body + right : left;
        check(source, source, {});
      }, draw, undefined, [i, 50 + variant]);
      links++;
    }
  }
  assert.equal(links, 384);
  let references = 0;
  for (const [i, draw] of draws(0x3653, 24).entries()) {
    diagnose('reference labels', d => {
      const labels = [...referenceLabels(d)];
      assert.equal(labels.length, 24);
      for (const label of labels) {
        // No token may grant a mask anywhere in reference or alt text.
        const p = d.password.join('');
        const source = 'https://i:' + p + '@h ' + label + '\nhttps://i:' + p + '@h';
        check(source, source, {}, readUrlTokens,
          { source, owners: [], neighbours: [[0, source.length]], separators: [] });
        references++;
      }
    }, draw, undefined, [i, 71]);
  }
  assert.equal(references, 576);
  let ambiguous = 0;
  for (const [i, draw] of draws(0x3653, 24).entries()) {
    for (let variant = 0; variant < 38; variant++) {
      diagnose('uncertain link', d => {
        const inputs = [...uncertainLinks(d)];
        assert.equal(inputs.length, 38);
        const input = inputs[variant];
        check(input, input, {});
      }, draw, undefined, [i + 24, variant + 1]);
      ambiguous++;
    }
  }
  assert.equal(ambiguous, 912);
  // Invalid Markdown grants no new ownership. A previous pair mask
  // can already contain a closing delimiter, which must stay hidden.
  let malformed = 0;
  for (const [i, draw] of draws(0x3653, 24).entries()) {
    for (const [j, n] of [1, 2, 3, 4, 33].entries()) {
      diagnose('invalid destination', d => {
        const body = d.password.join('');
        const open = '('.repeat(n);
        for (const [prefix, hidden, suffix] of [
          ['[docs](https://h/a' + open + 'bd?token=', body + ')', ' tail'],
          ['[docs](https://i:', 'a' + open + body, '@h/guide)'],
          ['['.repeat(n) + 'https://i:', body, '@h/guide'],
        ]) {
          const source = prefix + hidden + suffix;
          const shown = prefix + '(hidden)' + suffix;
          const before = [[prefix.length, prefix.length + hidden.length]];
          const tokens = readUrlTokens(source);
          const copy = s => ['copy', s.length, s.length];
          const pieces = [copy(prefix), ['mask', hidden.length, 8], copy(suffix)];
          const output = renderProtected({ size: source.length, shown, pieces }, tokens);
          protection({ source, owners: [], neighbours: [], separators: [] }, before, output);
          assert.deepEqual(tokens, []);
          assert.equal(output.shown, shown);
        }
      }, draw, undefined, [i, 66 + j]);
      malformed += 3;
    }
  }
  assert.equal(malformed, 360);
  diagnose('controls row 115', () => {
    const [input, expected] = rows[12];
    for (const reader of [() => [], () => [{ layers: [[[0, input.length]]], matches: [[0, input.length]] }],
      () => [{ layers: [[[10, input.lastIndexOf('@')]]], matches: [[0, input.lastIndexOf('@') - 10]] }]]) {
      assert.notEqual(reader, readUrlTokens);
      assert.throws(() => check(input, expected, {}, reader), controls === 0 ? /I1/ : /I2/);
      controls++;
    }
    function refuse(input, options, code) {
      assert.throws(() => readUrlTokens(input, options),
        e => e instanceof MaskingRefused && e.code === code && e.message === 'URL masking could not finish' && !('cause' in e));
      refusals++;
    }
    refuse('https://u:p@h', { policy: 'invalid' }, 'masking_boundary');
    refuse('x'.repeat(2_000_001), {}, 'masking_limit');
    refuse('https://h?next='.repeat(33) + 'x', {}, 'masking_limit');
    refuse('https://u:p@h https://i:q@j', { work: 100 }, 'masking_limit');
  });
  // Warm both sizes and amortize short CPU disturbances over equal batches.
  // Keep the seven alternating pairs, 4× step and 6× bar (decision 0020).
  const ratio = diagnose('reader work row 203', () => {
    const measure = n => {
      const input = 'https://h?' + 'token=abc&'.repeat(n);
      return threadMicros(() => {
        for (let i = 0; i < 32; i++) assert.equal(readUrlTokens(input).length, n);
      });
    };
    measure(512);
    measure(2048);
    return growthRatio(measure, 512, 2048);
  });
  // A budget failure has its own numeric record, separate from data checks.
  diagnose('reader growth row 204', () => {
    assert.ok(ratio > 0 && ratio <= 6);
    growth++;
  });
});
assert.deepEqual([count, controls, refusals, growth], [146, 3, 4, 1], 'missing reader probes');
completeProbes();
