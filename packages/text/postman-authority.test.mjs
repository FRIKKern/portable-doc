// SPDX-License-Identifier: Apache-2.0
// Postman stopgap. Replay the same synthetic URL at each occurrence separately.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { plant } from '../../scripts/fixtures/import-secrets/planted.mjs';
import { baseline, trace } from '../../scripts/lib/url-userinfo-baseline.mjs';
import { casesFor, history, overlaps, passwords, prefixes, regressions, sweep, verdicts } from '../../scripts/lib/url-userinfo-cases.mjs';
import { format } from './formats/postman.js';
import { EXAMPLE_CUT, fromPostman } from './postman-import.js';

const collection = (item, extra) => JSON.stringify({ info: { name: 'Synthetic' }, item, ...extra });
const endpoint = (url) => fromPostman(collection([{ request: { url } }])).doc.blocks[1].path;
const saved = (body) => fromPostman(collection([{ request: 'h', response: [{ body }] }])).doc.blocks[3].value;

test('hide through the last authority @ only, preserving single-@ authorities and falling back for invalid hosts', () => {
  for (const [input, expected] of [
    ['https://alice:s3c@ret@host/p', 'https://(hidden)@host/p'],
    ['https://u://v:pass@host', 'https://u://(hidden)@host'],
    ['https://a@b@c@host', 'https://(hidden)@host'],
    ["https://u:pa@ss'word@host/x", "https://(hidden)@ss'word@host/x"],
    ['https://@host', 'https://@host'],
    ['https://user@host', 'https://(hidden)@host'],
    ['https://host/p@x', 'https://host/p@x'],
    ['https://host/p//a@b@c', 'https://host/p//(hidden)@b@c'],
    ['https://u:p@h&next=https://v:q@b', 'https://(hidden)@h&next=https://(hidden)@b'],
    ['https://u:p@x@h,https://v:q@y@b', 'https://(hidden)@h,https://(hidden)@b'],
    ['https://u:p@host/p@x?mail=a@b#c@d', 'https://(hidden)@host/p@x?mail=a@b#c@d'],
    ['https://u:p@q@/p', '(hidden)'],
    ['https://u:p@q@:80/p', '(hidden)'],
    ['https://u:p@q@[broken/p', '(hidden)'],
    ['https://u:p@q@[::1]:80/p', 'https://(hidden)@[::1]:80/p'],
    ['https://u:p@q@host?token=abc@TAIL', 'https://(hidden)@host?token=(hidden)'],
    ['https://' + 'u'.repeat(300) + '@tail@h', 'https://(hidden)@h'],
    ['https://' + 'x@'.repeat(100_000) + 'h', 'https://(hidden)@h'],
    [{ protocol: 'https', host: ['u:p@q@db', 'example'], path: ['x'] }, 'https://(hidden)@db.example/x'],
    [{ host: 'u:p@q@db' }, 'u:p@q@db'],
  ]) assert.equal(endpoint(input), expected);
  const auth = { type: 'https://u:p@q@host' };
  const { doc } = fromPostman(collection([{ request: { url: 'h', auth } }], { auth }));
  assert.deepEqual(doc.blocks.filter(b => b.type === 'paragraph').map(b => b.content[0].value), Array(2).fill('Authentication: https://(hidden)@host.'));
});

test('keep both form passes and the old saved-response cut even when masking shortens the body', () => {
  assert.equal(saved('{"link":"https://u:p@h","mail":"a@b"}'), '{"link":"https://(hidden)@h","mail":"a@b"}');
  assert.equal(saved('url=https://u:p@h&token=abc@TAIL'), 'url=https://(hidden)@h&token=(hidden)');
  assert.equal(saved('token=abc@TAIL&url=https://u:p@q@h'), 'token=(hidden)&url=https://(hidden)@h');
  assert.equal(saved('token=abc\nhttps://u:p@TAIL;token=abc@h'), 'token=(hidden)\nhttps://(hidden)@TAIL;token=(hidden)');
  assert.equal(saved('https://u:p@h;token=abc'), 'https://(hidden)@h;token=(hidden)');
  assert.equal(saved('https://u:p@h;token=abc@x https://u:p@h;token=abc'), 'https://(hidden)@h;token=(hidden) https://(hidden)@h;token=(hidden)');
  const prefix = 'https://u:p@tail@h/';
  const fill = 'x'.repeat(EXAMPLE_CUT - 'https://(hidden)@tail@h/'.length);
  assert.equal(saved(prefix + fill + 'OMITTED'), 'https://(hidden)@h/' + fill + '\n...');
  assert.equal(saved('https://u:p@' + 'z'.repeat(EXAMPLE_CUT) + '@h'), 'https://(hidden)\n...');
  for (const [padding, visible] of [[4060, ' https:'], [4059, ' https:/']]) {
    const fill = 'x'.repeat(padding);
    assert.equal(saved('https://u:p@LONGTAIL@h/ ' + fill + ' https://v:q@tail@b'), 'https://(hidden)@h/ ' + fill + visible + '\n...');
  }
});

// Independent fixture classifier. Split on every strict terminator before
// counting. Never exempt the generated property cases using this classifier.
const terminators = "/?#\\\"'` \t\n,;&<>()[]{}|";
function ambiguousInput(input) {
  for (const m of input.matchAll(/(^|[\s"'`=(<,;&?#\[{|])(?:[a-z][a-z\d+.-]*|\{\{[\w.-]+\}\}):\/\//gi)) {
    const field = input.slice(0, m.index + m[1].length).split(/[\s"'`]/).at(-1);
    if (/:\/\/.*[/?#]/.test(field) && !/[?#].*[=&?]$|\?$/.test(field)) continue;
    let count = 0;
    for (const c of input.slice(m.index + m[0].length)) {
      if (terminators.includes(c)) break;
      if (c === '@' && ++count === 2) return true;
    }
  }
  return false;
}

// KNOWN GAPS: credentials crossing a strict terminator and network paths
// stay at main's output until the redesign can establish ownership.
const unchanged = [
  '{"msg":"See https://u:p@h","mail":"a@b"}',
  '{"msg":"See https://u:p@h","mail":{"home":"a@b"}}',
  JSON.stringify({ o: JSON.stringify({ url: 'https://u:p@h', mail: 'a@b' }) }),
  ...['&', '(', ';', ','].map(c => 'https://u:p@h/file' + c + '//a@b@c' + (c === '(' ? ')' : '')),
  ...["to's=a@b", 'foo@bar', "to's=a@b&token=SYNTH", 'copy=a@b&token=SYNTH'].map(tail => 'https://outer/?next=https://u:p@h&' + tail),
  'url=https://u:p@h,mail=a@b',
  'https://outer/?next+url=//u:p@TAIL@host/x',
  'url=https://u:p@h&mail=a@b&auth=SYNTH',
  'url=https://u:p@h&mail=a@b&access_token=SYNTH',
  'https://u:p@TAIL;more=abc@host/x',
  'https://u:p@TAIL&more=abc@host/x',
  'https://u:p@TAIL==;more@host/x',
  'https://u://AB=CD@host',
  'https://u://AB@host?to=a@b',
  'https://u://v:pass@host',
  "HTTPS://u:p@TAIL'!x@host/p",
  '//u:p@TAIL@host',
  'https://(hidden)@h@b',
  'https://h/foo_bar://a@b@c',
  'https://h/foo~bar://a@b@c',
  'https://h/foo!bar://a@b@c',
  'https://h/foo;bar://a@b@c',
  'https://h/file&x://a@b@c',
  'https://h/a=b://a@b@c',
  'https://h/foo#bar://a@b@c',
  'https://h/search?q=foo_bar://a@b@c',
  'https://h/search?q=one,bar://a@b@c',
  'https://h/#part(foo://a@b@c)',
  'jdbc:postgresql://u:p@q@h',
];

const separate = [], paths = [];
for (const host of ['h', 'h:8443', '[::1]', '[2001:db8::3]:8080', 'db.example']) {
  const url = 'https://u:p@' + host;
  for (const prefix of ['url=', 'https://outer/?next='])
    for (const sep of ['&', ';']) separate.push(prefix + url + sep + 'mail=a@b');
  paths.push(url + '/://a@b@c');
}

const review = [
  ...['?next+url=', '?next%20url=', '#next+url='].map(key => ['https://outer/' + key + 'https://u:p@TAIL@host/x', 'https://outer/' + key + 'https://(hidden)@host/x']),
  ['https://outer/?next+url=https://u:p@TAIL@host/x&token=SYNTH', 'https://outer/?next+url=https://(hidden)@host/x&token=(hidden)'],
  ['https://u:p@q@h https://u:p@TAIL;more=abc@host', 'https://(hidden)@h https://(hidden)@TAIL;more=abc@host'],
  ['https://u:p@q@h https://u:p@TAIL&more=abc@host', 'https://(hidden)@h https://(hidden)@TAIL&more=abc@host'],
  ['https://u:p@q@h https://u:p;z@a@b', 'https://(hidden)@h https://(hidden)@a@b'],
  ['https://h?next=//u:p@TAIL@host', 'https://h?next=//(hidden)@TAIL@host'],
  ['url=//u:p@TAIL@host&mail=a@b', 'url=//(hidden)@TAIL@host&mail=a@b'],
  ['url="https://u:p@h"&mail=a@b', 'url="https://(hidden)@h"&mail=a@b'],
  ['url=https://u:p@h&x=a@b', 'url=https://(hidden)@h&x=a@b'],
  ['https://u:p@h/foo://a@b@c', 'https://(hidden)@h/foo://(hidden)@b@c'],
  ['{"url":"//u:p@TAIL@host"}', '{"url":"//(hidden)@TAIL@host"}'],
  ["HTTPS://u:p@TAIL'!x@host/p", "HTTPS://(hidden)@TAIL'!x@host/p"],
  ["https://u:p@TAIL'%40x@host/p", "https://(hidden)@TAIL'%40x@host/p"],
  ["https://u:p@TAIL'&x@host/p", "https://(hidden)@TAIL'&x@host/p"],
  ...['h:99999', '[bad]', 'h%2Fbad', '[::1]:65536'].map(h => ['https://u:p@TAIL@' + h + '/p', '(hidden)']),
  ['https://u:p@TAIL@h|x/p', 'https://(hidden)@h|x/p'],
  ['https://u:p@TAIL@[::1]:65535/p', 'https://(hidden)@[::1]:65535/p'],
  ...[',', '&next=', '?next='].map(sep => ['https://u:p@TAIL@h' + sep + 'https://v:q@y@b', 'https://(hidden)@h' + sep + 'https://(hidden)@b']),
  ['https://h?next=https://u:p@TAIL;token=x@host', 'https://h?next=https://(hidden)@TAIL;token=(hidden)'],
  ['p=1&url=https://u:p@TAIL;token=x@host', 'p=1&url=https://(hidden)@TAIL;token=(hidden)'],
  ['https://u://v:pass@host', 'https://u://(hidden)@host'],
  ['https://u:p@TAIL@h?token=syn@z', 'https://(hidden)@h?token=(hidden)'],
  ['url=https://u:p@q@h&mail=a@b', 'url=https://(hidden)@h&mail=a@b'],
  ['url=https://u:p@q@[bad]/p&mail=a@b', 'url=(hidden)&mail=a@b'],
  ['{{proto}}://u:p@q@h', '{{proto}}://(hidden)@h'],
  ['jdbc:postgresql://u:p@q@h', 'jdbc:postgresql://(hidden)@q@h'],
];

function placements(input) {
  const pair = [{ key: 'link', value: input }];
  const url = { raw: input, query: pair, variable: pair };
  const item = ['formdata', 'urlencoded', 'raw'].map(mode => ({
    request: { url, header: pair, body: { mode, [mode]: mode === 'raw' ? input : pair } },
  }));
  item.push({ request: input, response: [{ body: input }] });
  return collection([{ name: 'Folder', variable: pair, item }], { variable: pair });
}

function outputs(read, text) {
  const { doc, notices } = read(text);
  assert.deepEqual(notices, []);
  const rows = [], raw = new Set();
  for (const b of doc.blocks) {
    if (b.type === 'table') rows.push(b.rows[0][1][0].value);
    if (b.type === 'heading' && b.level === 2) rows.push(b.content[0].value.slice(4));
    if (b.type === 'api-endpoint') {
      rows.push(b.path);
      for (const p of b.params ?? []) rows.push(p.description);
    }
    if (b.type === 'code') {
      raw.add(rows.length);
      rows.push(b.value);
    }
  }
  assert.equal(rows.length, 23);
  return { rows, raw };
}

// Generate zero or one authority @ by construction. Append more only after
// a strict terminator. Every generated input is compared, with no filtering.
function checkOrdinary(old) {
  let seed = 0x3659;
  const pick = items => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return items[Math.floor(seed / 2 ** 32 * items.length)];
  };
  const contexts = [
    url => JSON.stringify({ msg: 'See ' + url, mail: 'a@b' }),
    url => 'url=' + url + '&mail=a@b&token=synthetic@tail',
    url => 'https://outer/?next=' + url + "&to's=a@b",
    url => url + '/file' + pick('&;(,') + '//a@b@c',
    url => 'Visit ' + url + ' or https://guest@second/p@x',
  ];
  let comparisons = 0;
  for (const wrap of contexts) for (let i = 0; i < 2500; i++) {
    const scheme = pick(['https', 'HTTP', 'x+y.z-9', 'postgres', '{{proto}}']);
    const user = pick(['', '@', 'u:p@', 'u:p%40q@', 'u:' + 'x'.repeat(257) + '@']);
    const host = pick(['host', 'h:8443', '[::1]:443', 'db.example', 'h' + seed]);
    const suffix = pick(terminators) + pick(['TAIL@host', 'a@b@c', 'mail=a@b', '//a@b@c', 'token=synthetic@tail']);
    const value = wrap(scheme + '://' + user + host + suffix);
    const text = collection([{ request: { url: value, body: { mode: 'raw', raw: value } }, response: [{ body: value }] }]);
    const expected = old(text);
    assert.ok(expected.doc.blocks.length && !expected.notices.length);
    assert.equal(JSON.stringify(fromPostman(text)), JSON.stringify(expected), value);
    comparisons++;
  }
  assert.equal(comparisons, 12500);
}

// R3: compare the complete result directly, including both fallback headings,
// both endpoints, the raw body and the saved example. No classifier or skips.
function checkEmbeddedSchemes(old) {
  for (const prefix of ['', ' ', '"', "'", '=', '(', '<', ',', ';', '&', '?', '#', '[', '{', '|', 'https://h/p?', 'https://h/?x&', 'https://h/#next='])
    assert.equal(endpoint(prefix + 'https://a@b@c'), prefix.trimStart() + 'https://(hidden)@c');
  for (const prefix of ['_', '.', '-', '+', '/', '%', ':', '@', '9', '!', '~', 'https://h/path;', 'https://h/?q=word|', 'https://h/#foo,'])
    assert.equal(endpoint(prefix + 'https://a@b@c'), prefix + 'https://(hidden)@b@c');
  function compare(host, component) {
    const path = [component + ':', '', 'a@b@c'];
    const raw = 'https://' + host + '/' + path.join('/');
    const url = { protocol: 'https', host, path, query: [{ key: 'link', value: raw }] };
    const text = collection([
      { request: { url, body: { mode: 'raw', raw } }, response: [{ body: raw }] },
      { request: raw },
    ]);
    const expected = old(text);
    assert.deepEqual(expected.notices, []);
    assert.equal(expected.doc.blocks.filter(b => b.type === 'api-endpoint' || b.type === 'heading' || b.type === 'code').length, 6);
    assert.equal(JSON.stringify(fromPostman(text)), JSON.stringify(expected), raw);
  }
  for (const host of ['h', 'u:p@h'])
    for (const component of ['foo', 'foo_bar', 'foo~bar', 'foo!bar', 'foo:bar', 'file&x', 'file&', 'foo_{{proto}}', 'foo_bar+b.z-9'])
      compare(host, component);

  let seed = 0x365903;
  const pick = items => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return items[Math.floor(seed / 2 ** 32 * items.length)];
  };
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_.+-';
  const word = () => Array.from({ length: pick([1, 3, 8, 16]) }, () => pick(chars)).join('');
  for (let i = 0; i < 5000; i++) {
    const host = pick(['h', 'u:p@h', 'h:8443', '[::1]', 'u@db.example']);
    const component = word() + pick('_~!:%.+-@$,;(|[{') + 'x' + word();
    compare(host, component);
    // Keep the word inside a parameter, away from a real redirect start.
    compare(host, pick(['search?q=dir/', 'search?prefix_', 'file#part/', 'file#next=dir/']) + component);
  }
}

test('I1 at each Postman occurrence, byte-identical ordinary fixtures and single-@ authorities', async t => {
  const old = (await baseline(t)).fromPostman;
  await t.test('12,500 ordinary JSON, form, query, path and prose cases match main (seed 0x3659)', () => checkOrdinary(old));
  await t.test('5,000 paths and 5,000 query or fragment values match main in assembled and raw URLs (seed 0x365903)', () => checkEmbeddedSchemes(old));
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  for (const text of [
    format.sample, read('../cli/fixtures/import-claims/postman.json'),
    plant(read('../../scripts/fixtures/import-secrets/postman.postman_collection.json')),
  ]) {
    const result = fromPostman(text);
    assert.ok(result.doc.blocks.length);
    assert.equal(JSON.stringify(result), JSON.stringify(old(text)));
  }
  assert.deepEqual(outputs(fromPostman, placements('https://u:p@q@h')).rows, Array(23).fill('https://(hidden)@h'));
  const corpus = [...passwords.flatMap(p => casesFor(p)), ...overlaps, ...regressions, ...sweep(), ...verdicts.map(v => v.row), ...history.map(r => r.slice(2))];
  assert.equal(corpus.length, 5585);
  assert.deepEqual([separate.length, paths.length], [20, 5]);
  for (const input of [...separate, ...paths, ...unchanged]) {
    assert.equal(ambiguousInput(input), false, input);
    assert.deepEqual(fromPostman(placements(input)), old(placements(input)), input);
  }
  for (const [input, expected] of review)
    assert.deepEqual(outputs(fromPostman, placements(input)).rows, Array(23).fill(expected), input);
  const rows = [...corpus, ...review, ...[...separate, ...paths].map(input => [input])];
  // 42 complete JSON URL values in the fixed sweep. Only the password
  // tail changes. The legacy mask already covers the preceding username.
  const extended = new Set(prefixes.flatMap(prefix => ['@', '@a=b'].map(punctuation =>
    JSON.stringify({ url: 'https://team&ci:' + prefix + 'Synth' + punctuation + 'Tail9@host/x', mail: 'a@b' }))));
  let widened = 0;
  let ordinary = 0, changes = 0;
  for (const [input] of rows) {
    const text = placements(input);
    const { rows: before, raw } = outputs(old, text), { rows: after } = outputs(fromPostman, text);
    if (extended.has(input)) {
      const expected = '{"url":"https://(hidden)@host/x","mail":"a@b"}';
      assert.ok(after.every(value => value === expected));
      widened++;
    } else if (!ambiguousInput(input)) {
      assert.equal(JSON.stringify(after), JSON.stringify(before), input);
      ordinary++;
    }
    for (const [i, shown] of after.entries()) {
      if (shown === before[i]) continue; // identical bytes already prove inclusion
      const source = raw.has(i) ? input : input.replace(/\s+/g, ' ').trim();
      const prior = trace(source, before[i]).hidden;
      const current = trace(source, shown).hidden;
      for (const [start, end] of prior) for (let j = start; j < end; j++)
        assert.ok(current.some(([a, b]) => a <= j && j < b), JSON.stringify({ input, i, j }));
      changes++;
    }
  }
  assert.equal(widened, 42);
  assert.ok(ordinary && changes);
  t.diagnostic(`${rows.length * 23} placements, ${ordinary} ordinary inputs byte-identical, ${changes} widened masks`);
});
