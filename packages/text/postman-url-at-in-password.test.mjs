// SPDX-License-Identifier: Apache-2.0
// fromPostman hides a URL's user and password up to the last @ before the host, so a password holding an @ is hidden whole.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fromPostman } from './postman-import.js';

const SCHEMA = 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json';
const collection = (item, more = {}) => JSON.stringify({ info: { _postman_id: 'p1', name: 'Shop API', schema: SCHEMA }, item, ...more });
const textOf = (item, more) => JSON.stringify(fromPostman(collection(item, more)).doc);

test('a password with an @ in it is hidden whole, so https://alice:s3c@ret@host shows host, not ret@host', () => {
  const json = textOf([{ name: 'r', request: { method: 'GET', url: 'https://alice:s3c@ret@api.example.com/items?page=2' } }]);
  assert.match(json, /https:\/\/\(hidden\)@api\.example\.com\/items\?page=2/);
  assert.doesNotMatch(json, /s3c|ret@/);
});

test('a variable, a header and a raw body with an @ in a URL password are hidden whole too', () => {
  const item = [{ name: 'r', request: { method: 'POST', url: 'h', header: [{ key: 'X-Up', value: 'DB=postgres://u:hd@r@db.example.com' }], body: { mode: 'raw', raw: '{"dsn": "mysql://u:bo@dy@db.example.com/app"}' } } }];
  const json = textOf(item, { variable: [{ key: 'db', value: 'postgres://app:va@r@db.example.com/app' }] });
  assert.doesNotMatch(json, /hd@r|r@db|bo@dy|dy@db|va@r/);
  assert.equal(json.match(/\(hidden\)@db\.example\.com/g).length, 3);
});

test('an @ after the host stays as written, and a long run of @ after // reads in linear time', () => {
  const json = textOf([{ name: 'r', request: { method: 'GET', url: 'https://api.example.com/u/@me?to=a@b#x@y' } }, { name: 's', request: { method: 'GET', url: 'https://ann@api.example.com/a@b' } }]);
  assert.match(json, /https:\/\/api\.example\.com\/u\/@me\?to=a@b#x@y/);
  assert.match(json, /https:\/\/\(hidden\)@api\.example\.com\/a@b/);
  for (const raw of [`//${'@'.repeat(200_000)}`, `//${'a@'.repeat(100_000)}`, '//a@'.repeat(70_000)]) {
    underBudget(1000, () => fromPostman(collection([{ name: 'r', request: { method: 'POST', url: 'h', body: { mode: 'raw', raw } } }])));
  }
});

test('an @ in the next form field cannot hide its name from token redaction', () => {
  for (const sep of ['&', ';']) {
    const raw = `url=https://u:p@h${sep}token=abc@TAIL`;
    const json = textOf([{ name: 'r', request: { method: 'POST', url: 'h', body: { mode: 'raw', raw } } }]);
    assert.ok(json.includes(`url=https://(hidden)@h${sep}token=(hidden)`), json);
    assert.doesNotMatch(json, /u:p|abc|TAIL/);
  }
});

test('a literal & or ; in a URL password still stays hidden before the next form pair', () => {
  for (const sep of ['&', ';']) {
    const raw = `url=https://u:pa${sep}ss@h&token=abc@TAIL`;
    const json = textOf([{ name: 'r', request: { method: 'POST', url: 'h', body: { mode: 'raw', raw } } }]);
    assert.ok(json.includes('url=https://(hidden)@h&token=(hidden)'), json);
    assert.doesNotMatch(json, /u:pa|ss@|abc|TAIL/);
  }
});
