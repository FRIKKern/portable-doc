// SPDX-License-Identifier: Apache-2.0
// Synthetic literal expectations live outside the reader and the renderer.
// This file runs only inside the pipe-checked worker.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parser as product } from '../packages/text/from-markdown-inline.js';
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

  const trace = { shown: input, size: input.length, pieces: [['copy', input.length, input.length]] };
  const output = renderProtected(trace, tokens);
  assert.notEqual(output, trace);
  // A missing first mask shifts all later token ids. Prove coverage
  // before comparing those ids with the independently planted owners.
  protection(sample, sample.owners, { hidden: output.hidden, shown: output.shown });
  protection(sample, [], output, false);
  assert.ok(output.shown === expected, 'wrong rendering');
}


// Reproduce the review streams exactly. A block-spanning twin can
// never grant anything. Outside Markdown, compare to the pinned reader.
function random(seed) {
  return () => {
    seed = seed + 0x6d2b79f5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function* twins() {
  const rnd = random(0x7a11b00c);
  const pick = a => a[Math.floor(rnd() * a.length)];
  for (let i = 0; i < 60000; i++) {
    const d = pick(['https://h#token=abc', 'x?token=ab*c*d', 'https://u:p@h/', 'x?key=a~~b~~c', '//u:p_q_@h', 'https://h?password=a**b**']);
    const [o, c] = pick([['`', '`'], ['<!--', '-->'], ['<b title="', '">'], ['<?', '?>'], ['``', '``'], ['<![CDATA[', ']]>']]);
    const mid = pick(['\n', '\n\n', '\n\n    ', '\n\n> ', '\n\n- ', '\n\n```\n', '\n\n# ', '\n\ntext ', '\n\n<div>\n']);
    const t = pick(['', 'intro\n\n', '[x](https://docs.example/)\n\n']) + '[a' + o + ']: ' + d + mid + pick(['', 'q', 'q ']) + c + pick(['', ' x']) + ']: ' + d + pick(['', ' tail', '\n\nmore']);

    yield [t, 'text'];
  }
}

function* outside() {
  const rnd = random(0xd1ff0b17);
  const P = ['https://u:p@h/', 'https://h#token=abc', '?key=abc', 'password=abc', '//u:p@h', 'jdbc:x://h;password=abc', ' ', ' ', ';', ',', '|', '&', '=', '"', "'", '(', ')', '{', '}', '<', '>', '`', 'x', '\n', '@', ':', '#', '?', '{"a":', '[', ']', '[[', '[1,', '["'];
  for (let i = 0; i < 300000; i++) {
    let t = ''; for (let k = 1 + Math.floor(rnd() * 9); k > 0; k--) t += P[Math.floor(rnd() * P.length)];
    const context = ['text', 'field', 'address', 'connection'][Math.floor(rnd() * 4)];
    if (context === 'text' && t.includes('[')) continue;

    yield [t, context];
  }
}

async function streams() {
  const raw = execFileSync('git', ['show', '3db7ac8e203a1e0171eb6fa26c40c91bfecfa10e:packages/text/url-mask-readers.js'],
    { cwd: new URL('../', import.meta.url), encoding: 'utf8' });
  const source = raw.replace("'./url-mask-map.js'", JSON.stringify(new URL('../packages/text/url-mask-map.js', import.meta.url)));
  const parent = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  assert.notEqual(parent.readUrlTokens, readUrlTokens);
  for (const [production, stream, expected] of [[78, twins(), 60000], [79, outside(), 267226]]) {
    let total = 0;
    // Keep the guard around the full replay. The last safe selection
    // is the exact draw index within this deterministic stream.
    const position = [0, production];
    diagnose('Markdown replay', () => {
      for (const [text, context] of stream) {
        position[0] = total++;
        const prior = production === 78 ? [] : parent.readUrlTokens(text, { context });
        const actual = readUrlTokens(text, { context });
        requireInvariant(JSON.stringify(prior) === JSON.stringify(actual), 'I2');
      }
    }, undefined, undefined, position);
    assert.equal(total, expected);
  }
}

let count = 0, controls = 0, refusals = 0, growth = 0;
await test('reader verdicts, boundaries, controls and cost', async () => {
  await streams();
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
  for (const input of [
    '[a`]: https://h#token=abc\n\n    code ` x]: https://h#token=abc',
    '[a`]: https://u:p@h/\n\n```\ncode ` x]: https://u:p@h/\n```',
    '[a<!--]: https://h?token=abc\n\n--> x]: https://h?token=abc',
    '[a<b title="]: https://h?token=abc\n\n"> x]: https://h?token=abc',
    '[a`]: x?token=ab*c*d\n\ntext ` x]: x?token=ab*c*d',
    '[x]: https://h?token=abc',
    'x %% [a](https://h#token=abc%%def)', 'x %% [a](https://h?token=abc%%def)',
    '[[a]](https://u:p@h/)', '<template>[a](https://u:p@h/)</template>',
    'https://x/[a](https://u:p@h/)', '[a](https://u:p@h/)\r', '[a](https://u:p@h/)\0',
    '[<b title="](https://h#token=abc">x</b>)](https://docs.example/guide)',
    '![<b title="](https://h#token=abc">x</b>)](https://docs.example/guide)',
    '[x]: /doc (https://h#token=y)', '[x]: https://h/' + '('.repeat(32) + 'x' + ')'.repeat(32) + '#token=x',
  ]) run(input, input);
  for (const context of ['text', 'field', 'address', 'connection']) {
    for (const input of ['[[],"jdbc:x://h;password=abc"]', 'Server=h;Extra=[[]];Password=abc',
      '[ [],"[x](https://u:p@h/)"]']) run(input, input, { context });
  }
  run('[x](https://h?token=x)', '[x](https://h?token=(hidden))');
  run('![alt](https://u:p@h/ "title")', '![alt](https://u:(hidden)@h/ "title")');
  run('[x](https://u:p@h) ![x](https://u:p@h)', '[x](https://u:(hidden)@h) ![x](https://u:(hidden)@h)');
  diagnose('unfinished Markdown row 190', () => {
    for (const input of [
      '<https://h/[x](?token=a>', 'a \\[x\\](https://h?token=abc b <!-- [x]( -->',
      '[x](https://h?token=x%29', '[x](https://h#token=x', '{"ok":1} [x](https://h?%74oken=x',
      '[x](https://h?%74oken=x [docs](/guide)', '[x](https://h?%74oken=x\n',
      '[x](https://h#token=x\n', 'intro\n\n[x](https://h#token=x',
      '[x](https://h/' + '('.repeat(33) + 'x' + ')'.repeat(33) + '#token=x)\n',
      '[x](https://h#token=x <template>', '[x](https://h#token=x %%',
      '[x](https://h#token=x\r', '[x](https://h#token=x\0',
      '`y](https://h?token=abc`', '<!-- [x](https://h?token=abc -->',
      'a <!-- [x](https://h?token=abc -->', '\\[x\\](https://h?token=abc',
      '\\[x](https://h?token=abc', 'x[i]:(a;b=1',
      '`[x](` \\[x](https://h?token=abc', '\\[x](https://h?token=abc `[x](`',
    ]) check(input, input, {});
    const code = '[docs](/guide) `[x](https://h?%74oken=x`';
    check(code, code, {});
  });
  // Independent productions for the review seed. Only the first two
  // plant owners. A later link cannot close an earlier unfinished one.
  let boundaries = 0;
  for (const [i, draw] of draws(0x5e173673, 1000).entries()) {
    diagnose('product text boundaries', d => {
      const body = encodeURIComponent(d.password.join(''));
      const head = (i % 2 ? '![alt](' : '[label](') + 'https://h?%74oken=';
      const part = head + body;
      for (const suffix of [')', ' "title")']) {
        const source = part + suffix;
        check(source, head + '(hidden)' + suffix, {}, readUrlTokens,
          { source, owners: [[head.length, part.length]], separators: [], neighbours: [] });
      }
      for (const source of ['`' + part + '`', '[docs](/guide) `' + part + '`', '``' + part + '``',
        '    ' + part, '```\n' + part + '\n```', '{"ok":1} ' + part + ')', part + ')\n', part + '\n'])
        check(source, source, {});
      for (const source of ['{"ok":1} ' + part, part + ' [docs](/guide)'])
        check(source, source, {});
      boundaries += 12;
    }, draw, undefined, [i, 81]);
  }
  assert.equal(boundaries, 12000);
  let normalized = 0;
  for (const [i, draw] of draws(0x3653, 24).entries()) {
    diagnose('normalized URLs', d => {
      const value = d.password.join('');
      const raw = encodeURIComponent(value) + '+%40%2F';
      for (const [open, close] of [['', ''], ['[x](', ')'], ['![x](', ' "image")']]) {
        for (const [prefix, body, suffix] of [
          ['https://u:', value + '@x', '@h/path'],
          ['https://u:', value + ':x', '@h:8443/path?q=public'],
          ['https://h?%74oken=', raw, '&x=y#public'],
          ['https://h?key=&key=', raw, '&key=#public'],
        ]) {
          const a = open + prefix, b = suffix + close, source = a + body + b;
          const owners = [[a.length, a.length + body.length]];
          check(source, a + '(hidden)' + b, {}, readUrlTokens, { source, owners, separators: [], neighbours: [] });
          normalized++;
        }
      }
    }, draw, undefined, [i, 80]);
  }
  assert.equal(normalized, 288);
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
        const active = variant === 2 || variant === 10;
        const owners = active ? [[left.length, left.length + body.length]] : [];
        check(source, active ? left + '(hidden)' + right : source, {}, readUrlTokens,
          { source, owners, separators: [], neighbours: [] });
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
  diagnose('product destination depth row 191', () => {
    const d = '('.repeat(33) + 'x' + ')'.repeat(33);
    const emitted = input => product.parse(input, {}).flatMap(b => b.children ?? [])
      .filter(t => t.type === 'link_open' && !t.markup).length;
    for (const input of [
      ']( ok `[x](' + d + ')`', '[x](https://h/\u00a0' + d + ')', '[x]: https://h/\u00a0' + d,
      '[x](https://h/' + d + '#token=x)', '[x]: https://h/' + d + '#token=x',
    ]) {
      assert.equal(emitted(input), 0);
      check(input, input, {});
    }
    // Inside angle delimiters parentheses are data, not Markdown nesting.
    const angle = '[x](<https://h/' + d + '>)';
    assert.equal(emitted(angle), 1);
    check(angle, angle, {});
    for (const n of [32, 33]) {
      const input = '[x](' + 'https://h?next='.repeat(n) + 'x)';
      assert.equal(emitted(input), 1);
      if (n === 32) check(input, input, {});
      else assert.throws(() => readUrlTokens(input), { name: 'MaskingRefused', code: 'masking_limit' });
    }
  });
  diagnose('controls row 192', () => {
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
    refuse('https://h?next='.repeat(5) + 'x'.repeat(1_900_000), {}, 'masking_limit');
    refuse('x'.repeat(2_000_001), {}, 'masking_limit');
    refuse('https://h?next='.repeat(33) + 'x', {}, 'masking_limit');
    refuse('https://u:p@h https://i:q@j', { work: 100 }, 'masking_limit');
  });
  // Keep literal rows 1–178 distinct from count and timing failures.
  // Five reads took about 0.5 ms at 512 fields. Amortize short CPU
  // disturbances over equal batches, warming both sizes before pairing.
  const ratio = diagnose('reader counts row 193', () => {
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
  // Production 91 carries only a bounded CPU ratio in thousandths.
  diagnose('reader growth', () => {
    assert.ok(ratio > 0 && ratio <= 6);
    growth++;
  }, undefined, undefined, [Math.min(999999, Math.ceil(1000 * ratio)), 91]);
});
assert.deepEqual([count, controls, refusals, growth], [178, 3, 5, 1], 'missing reader probes');
completeProbes();
