// SPDX-License-Identifier: Apache-2.0
// Synthetic literal expectations live outside the reader and the renderer.
// This file runs only inside the pipe-checked worker.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readUrlTokens } from '../packages/text/url-mask-readers.js';
import { MaskingRefused, renderProtected } from '../packages/text/url-mask-map.js';
import { completeProbes, diagnose, requireInvariant, requireReach } from './lib/url-mask-diagnostics.mjs';
import { protection } from './lib/url-mask-checks.mjs';
import MarkdownIt from 'markdown-it';
import { parser as product } from '../packages/text/from-markdown-inline.js';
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
  ['[docs](https://i:a(b)c@docs.example/guide)', '[docs](https://i:(hidden)@docs.example/guide)'],
  ['[[https://h#token=x]](https://docs.example/guide)', '[[https://h#token=x]](https://docs.example/guide)'],
  ['[[https://h?token=x]](https://docs.example/guide)', '[[https://h?token=x]](https://docs.example/guide)'],
  ['[docs](https://i:a[[b]]((c))d@docs.example/guide)', '[docs](https://i:(hidden)@docs.example/guide)'],
  ['[docs](https://h/a[b](c)#token=x)', '[docs](https://h/a[b](c)#token=(hidden))'],
  ['[((https://h#token=x))](https://docs.example/guide)', '[((https://h#token=x))](https://docs.example/guide)'],
  ['[docs](https://h/a(bd#token=x) tail', null],
  ['[![alt](https://h#token=x)PUBLIC](https://example)', '[![alt](https://h#token=x)PUBLIC](https://example)'],
  ['[docs](https://h "https://h#token=x) tail', null],
  ['[docs](\nhttps://h#token=x)', '[docs](\nhttps://h#token=x)'],
  ['[docs](<https://h#token=x> "PUBLIC")', '[docs](<https://h#token=(hidden)> "PUBLIC")'],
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
  ['![alt](https://h#token=x)', '![alt](https://h#token=(hidden))'],
  ...[
    '[<b title="](https://h#token=abc">x</b>)](https://docs.example/guide)',
    '![<b title="](https://h#token=abc">x</b>)](https://docs.example/guide)',
    'https://x/[a](https://u:p@h/)',
    'https://x/![a](https://u:p@h/)',
  ].map(input => [input, input]),
  ...['[see #token=abc][ref]', '[password=abc][ref]', '![chart #token=abc][ref]', '[token=abc][]', '[password=abc]']
    .map((label, i) => {
      const input = label + (i === 4 ? '' : '\n\n' + (i === 3 ? '[token=abc]' : '[ref]') + ': https://docs.example/guide');
      return [input, input];
    }),
];

const markdown = new MarkdownIt('default', product.options);
function check(input, expected, options, reader = readUrlTokens, sample) {
  // Literal rows have a unique source partition. Trees carry planted
  // coordinates so neither side obtains its owners from the reader.
  sample ??= { source: input, owners: partition(input, expected).hidden, separators: [], neighbours: [] };
  const tokens = reader(input, options);
  // A second parser instance bounds every actual addition in single-link
  // probes. The grammar independently fixes the exact permitted positions.
  if (input.startsWith('[') && tokens.length) {
    const state = new markdown.inline.State(input, markdown, {}, []);
    const end = markdown.helpers.parseLinkLabel(state, 0, true);
    const dest = markdown.helpers.parseLinkDestination(input, end + 2, input.length);
    requireInvariant(end > 0 && input[end + 1] === '(' && dest.ok, 'I2');
    for (const token of tokens) for (const [a, b] of token.layers[0])
      requireInvariant(end + 2 <= a && b <= dest.pos, 'I2');
  }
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
  const boundary = input => assert.throws(() => readUrlTokens(input),
    e => e instanceof MaskingRefused && ['masking_boundary', 'masking_limit'].includes(e.code));
  const run = (input, expected, options) => diagnose('reader row ' + ++count, () => {
    if (expected === null) return boundary(input);
    check(input, expected, options);
    if (expected.split('(hidden)').length > 2) {
      const rest = readUrlTokens(input, options).slice(1);
      assert.throws(() => check(input, expected, options, () => rest), /I1/);
      dropped++;
    }
  });
  requireReach(rows.length);
  for (const row of rows) run(...row);
  assert.equal(count, 69);
  assert.equal(markdown.options.html, true);
  assert.equal(markdown.options.linkify, true);
  assert.equal(dropped, 10);
  assert.equal(new Set(prefixes).size, 21);
  for (const prefix of prefixes) run('https://' + prefix + 'x@h', 'https://(hidden)@h');
  // The three JSON rows need PR 7. The shared overlap targets include
  // old crossing masks, so check those in the legacy replay instead.
  for (const { row: [input, whole, shared] } of verdicts) {
    if (input.startsWith('{')) continue;
    run(input, whole, { policy: 'userinfo' });
    if (shared && shared !== 'https://u:(hidden)') run(input, shared);
  }
  assert.equal(dropped, 17);
  for (const context of ['text', 'field']) for (const sep of ['|', ','])
    run('https://h#token=abc' + sep + 'https://docs.example/guide',
      'https://h#token=(hidden)' + sep + 'https://docs.example/guide', { context });
  run('Server=h;Password="abc";', 'Server=h;Password="(hidden)";', { context: 'connection' });
  run('u:p@h|v:q@j', 'u:(hidden)@h|v:(hidden)@j', { context: 'address' });
  const json = '{"url":"https://u:p@h","mail":"a@b"}';
  for (const context of ['text', 'field', 'address', 'connection']) run(json, json, { context });
  for (const input of ['[1,2]: /doc (https://h#token=y)', '["https://h#token=x"]: /doc',
    '{"ok":1} [docs](/guide)', '[docs](/guide) {"ok":1}']) run(input, input);
  assert.equal(dropped, 18);
  // Construct owners from the leaves, before either reader or renderer.
  let families = 0;
  for (const [i, draw] of draws(0x3653, 24).entries()) {
    diagnose('list ownership', d => {
      const p = d.tail.join('');
      function leaves(context, pieces) {
        const owners = [];
        let source = '', shown = '';
        for (const [j, part] of pieces.entries()) {
          if (j % 2) owners.push([source.length, source.length + part.length]);
          source += part;
          shown += j % 2 ? '(hidden)' : part;
        }
        check(source, shown, { context }, readUrlTokens, { source, owners, neighbours: [], separators: [] });
        families++;
      }
      for (const sep of ['|', ',', ' ']) {
        for (const context of ['text', 'field']) {
          leaves(context, ['https://h#token=', p, sep + 'https://docs.example/guide']);
          leaves(context, ['https://h?token=', p, sep + 'https://v:', p, '@j']);
        }
        leaves('address', ['u:', p, '@h' + sep + 'v:', p, '@j']);
      }
      for (const q of ['', '"', "'"])
        leaves('connection', ['Server=h;Password=' + q, p, q + ';User=public;']);
    }, draw, undefined, [i, 75]);
  }
  assert.equal(families, 24 * 18);
  let links = 0;
  for (const [i, draw] of draws(0x3653, 24).entries()) {
    for (let variant = 0; variant < 16; variant++) {
      diagnose('link grammar', d => {
        const [left, body, right] = [...linkGrammar({ ...d, depth: i % 4 + 1 })][variant];
        if (!body) return check(left, left, {});
        const source = left + body + right;
        const owners = [[left.length, left.length + body.length]];
        check(source, left + '(hidden)' + right, {}, readUrlTokens,
          { source, owners, neighbours: [[0, left.length], [left.length + body.length, source.length]], separators: [] });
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
  diagnose('multiple destinations row 126', () => {
    // Independently planted offsets for both tokens, with the same URL in
    // plain text, a label, an image description and the destination pair.
    const url = 'https://h#token=x';
    const left = url + ' [' + url + '](https://h#token=';
    const middle = ') ![' + url + '](https://h#token=';
    const source = left + 'x' + middle + 'x)';
    const owners = [[left.length, left.length + 1], [source.length - 2, source.length - 1]];
    check(source, left + '(hidden)' + middle + '(hidden))', {}, readUrlTokens,
      { source, owners, neighbours: [], separators: [] });
  });
  let ambiguous = 0;
  for (const [i, draw] of draws(0x3653, 24).entries()) {
    for (let variant = 0; variant < 38; variant++) {
      diagnose('uncertain link', d => {
        const inputs = [...uncertainLinks(d)];
        assert.equal(inputs.length, 38);
        const input = inputs[variant];
        if (variant === 36 || [2, 3, 4].includes(variant % 9)) boundary(input);
        else check(input, input, {});
      }, draw, undefined, [i + 24, variant + 1]);
      ambiguous++;
    }
  }
  assert.equal(ambiguous, 912);
  diagnose('reference depth row 144', () => {
    for (const intro of ['[x]: ', '[x](']) {
      const reference = n => intro + 'https://h/' + '('.repeat(n) + 'x' + ')'.repeat(n) +
        '#token=x' + (intro.endsWith('(') ? ')' : '');
      const ok = reference(32);
      const start = ok.lastIndexOf('x');
      assert.deepEqual(readUrlTokens(ok).map(t => t.layers[0][0]), [[start, start + 1]]);
      assert.throws(() => readUrlTokens(reference(33)), { name: 'MaskingRefused', code: 'masking_limit' });
    }
    boundary('[x](https://h#token=x');
    assert.deepEqual(readUrlTokens('[x](plain'), []);
  });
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
          boundary(prefix + hidden + suffix);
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
  diagnose('growth row 116', () => {
    const measure = n => {
      const input = 'a'.repeat(n * 64) + ' ' + 'url=https://u:p@h&mail=a@b '.repeat(n);
      return threadMicros(() => {
        for (let i = 0; i < 5; i++) assert.equal(readUrlTokens(input).length, n);
      });
    };
    measure(512);
    const ratio = growthRatio(measure, 512, 2048);
    assert.ok(ratio > 0 && ratio <= 6);
    growth++;
  });
});
assert.deepEqual([count, controls, refusals, growth], [143, 3, 4, 1], 'missing reader probes');
completeProbes();
