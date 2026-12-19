// SPDX-License-Identifier: Apache-2.0
// Postman stopgap. Replay the same synthetic URL at each occurrence separately.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { plant } from '../../scripts/fixtures/import-secrets/planted.mjs';
import { baseline, trace } from '../../scripts/lib/url-userinfo-baseline.mjs';
import { casesFor, history, overlaps, passwords, regressions, sweep, verdicts } from '../../scripts/lib/url-userinfo-cases.mjs';
import { format } from './formats/postman.js';
import { EXAMPLE_CUT, fromPostman } from './postman-import.js';

const collection = (item, extra) => JSON.stringify({ info: { name: 'Synthetic' }, item, ...extra });
const endpoint = (url) => fromPostman(collection([{ request: { url } }])).doc.blocks[1].path;
const saved = (body) => fromPostman(collection([{ request: 'h', response: [{ body }] }])).doc.blocks[3].value;

test('hide through the last authority @ only, including a nested scheme and an indeterminate host', () => {
  for (const [input, expected] of [
    ['https://alice:s3c@ret@host/p', 'https://(hidden)@host/p'],
    ['https://u://v:pass@host', 'https://(hidden)@host'],
    ['https://a@b@c@host', 'https://(hidden)@host'],
    ["https://u:pa@ss'word@host/x", 'https://(hidden)@host/x'],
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
    [{ host: 'u:p@q@db' }, '(hidden)@db'],
  ]) assert.equal(endpoint(input), expected);
  const auth = { type: 'https://u:p@q@host' };
  const { doc } = fromPostman(collection([{ request: { url: 'h', auth } }], { auth }));
  assert.deepEqual(doc.blocks.filter(b => b.type === 'paragraph').map(b => b.content[0].value), Array(2).fill('Authentication: https://(hidden)@host.'));
});

test('keep both form passes and the old saved-response cut even when masking shortens the body', () => {
  assert.equal(saved('{"link":"https://u:p@h","mail":"a@b"}'), '{"link":"https://(hidden)@h","mail":"a@b"}');
  assert.equal(saved('url=https://u:p@h&token=abc@TAIL'), 'url=https://(hidden)@h&token=(hidden)');
  assert.equal(saved('token=abc@TAIL&url=https://u:p@q@h'), 'token=(hidden)&url=https://(hidden)@h');
  assert.equal(saved('token=abc\nhttps://u:p@TAIL;token=abc@h'), 'token=(hidden)\nhttps://(hidden)@(hidden);token=(hidden)');
  assert.equal(saved('https://u:p@h;token=abc'), 'https://(hidden)@h;token=(hidden)');
  assert.equal(saved('https://u:p@h;token=abc@x https://u:p@h;token=abc'), 'https://(hidden)@(hidden);token=(hidden) https://(hidden)@h;token=(hidden)');
  const prefix = 'https://u:p@tail@h/';
  const fill = 'x'.repeat(EXAMPLE_CUT - 'https://(hidden)@tail@h/'.length);
  assert.equal(saved(prefix + fill + 'OMITTED'), 'https://(hidden)@h/' + fill + '\n...');
  assert.equal(saved('https://u:p@' + 'z'.repeat(EXAMPLE_CUT) + '@h'), 'https://(hidden)\n...');
  for (const [padding, visible] of [[4060, ' https:'], [4059, ' https:/']]) {
    const fill = 'x'.repeat(padding);
    assert.equal(saved('https://u:p@LONGTAIL@h/ ' + fill + ' https://v:q@tail@b'), 'https://(hidden)@h/ ' + fill + visible + '\n...');
  }
});

// Count @ signs in a single fixture field. A path containing :// is not a
// scheme. Quoted URLs can contain literal & and ; even inside a form.
function ambiguousInput(input) {
  for (const match of input.matchAll(/(^|[\s"'=,|;&?#])(?:[a-z][a-z\d+.:-]*:|\{\{\w+\}\}:)?\/\/([^\s/?#]*)/gi)) {
    const [start, prefix, tail] = match;
    let authority = tail;
    if (prefix === '=') authority = tail.split(/[&;][^=&;]+=/, 1)[0];
    if (prefix === '"') authority = tail.split(/(?<!\\)"/, 1)[0];
    if (prefix === "'") authority = tail.split(/(?<!\\)'/, 1)[0];
    if (authority.split('@').length > 2) return true;
    // The nested u://v:pass exception can have just one @.
    if (authority.endsWith(':') && input.startsWith('//', match.index + start.length)) return true;
  }
  return false;
}

const separate = [], paths = [];
for (const host of ['h', 'h:8443', '[::1]', '[2001:db8::3]:8080', 'db.example']) {
  const url = 'https://u:p@' + host;
  for (const prefix of ['url=', 'https://outer/?next='])
    for (const sep of ['&', ';']) separate.push(prefix + url + sep + 'mail=a@b');
  paths.push(url + '/://a@b@c');
}

const review = [
  ['https://h?next=//u:p@TAIL@host', 'https://h?next=//(hidden)@host'],
  ['url=//u:p@TAIL@host&mail=a@b', 'url=//(hidden)@host&mail=a@b'],
  ['url="https://u:p@h"&mail=a@b', 'url="https://(hidden)@h"&mail=a@b'],
  ['url=https://u:p@h&x=a@b', 'url=https://(hidden)@h&x=a@b'],
  ['https://u:p@h/foo://a@b@c', 'https://(hidden)@h/foo://(hidden)@b@c'],
  ['{"url":"//u:p@TAIL@host"}', '{"url":"//(hidden)@host"}'],
  ["HTTPS://u:p@TAIL'!x@host/p", 'HTTPS://(hidden)@host/p'],
  ["https://u:p@TAIL'%40x@host/p", 'https://(hidden)@host/p'],
  ["https://u:p@TAIL'&x@host/p", 'https://(hidden)@host/p'],
  ...['h:99999', '[bad]', 'h%2Fbad', 'h|x', '[::1]:65536'].map(h => ['https://u:p@TAIL@' + h + '/p', '(hidden)']),
  ['https://u:p@TAIL@[::1]:65535/p', 'https://(hidden)@[::1]:65535/p'],
  ...[',', '&next=', '?next='].map(sep => ['https://u:p@TAIL@h' + sep + 'https://v:q@y@b', 'https://(hidden)@h' + sep + 'https://(hidden)@b']),
  ['https://h?next=https://u:p@TAIL;token=x@host', 'https://h?next=https://(hidden)@TAIL;token=(hidden)'],
  ['p=1&url=https://u:p@TAIL;token=x@host', 'p=1&url=https://(hidden)@TAIL;token=(hidden)'],
  ['https://u://v:pass@host', 'https://(hidden)@host'],
  ['https://u:p@TAIL@h?token=syn@z', 'https://(hidden)@h?token=(hidden)'],
  ['url=https://u:p@q@h&mail=a@b', 'url=https://(hidden)@h&mail=a@b'],
  ['url=https://u:p@q@[bad]/p&mail=a@b', 'url=(hidden)&mail=a@b'],
  ['{{proto}}://u:p@q@h', '{{proto}}://(hidden)@h'],
  ['jdbc:postgresql://u:p@q@h', 'jdbc:postgresql://(hidden)@h'],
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

test('I1 at each Postman occurrence, byte-identical ordinary fixtures and single-@ authorities', async t => {
  const old = (await baseline(t)).fromPostman;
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
  for (const input of [...separate, ...paths]) {
    assert.equal(ambiguousInput(input), false, input);
    assert.deepEqual(fromPostman(placements(input)), old(placements(input)), input);
  }
  for (const [input, expected] of review)
    assert.deepEqual(outputs(fromPostman, placements(input)).rows, Array(23).fill(expected), input);
  const rows = [...corpus, ...review, ...[...separate, ...paths].map(input => [input])];
  let ordinary = 0, changes = 0;
  for (const [input] of rows) {
    const text = placements(input);
    const { rows: before, raw } = outputs(old, text), { rows: after } = outputs(fromPostman, text);
    if (!ambiguousInput(input)) {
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
  assert.ok(ordinary && changes);
  t.diagnostic(`${rows.length * 23} placements, ${ordinary} ordinary inputs byte-identical, ${changes} widened masks`);
});
