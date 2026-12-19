// go.mod import: a URL password holding @ is hidden whole, up to the last @ before the host's first /.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromGoMod } from './gomod-import.js';

const doc = (text) => JSON.stringify(fromGoMod(text).doc);

test('a password with an @ in it is hidden whole, so the host shows, not the rest of the password', () => {
  const json = doc('module m\n\nreplace a => https://alice:s3c@ret@git.example.com/m v1.0.0\n');
  assert.ok(!json.includes('ret@git'), json);
  assert.match(json, /https:\/\/\(hidden\)@git\.example\.com\/m/);
});

test('a password with an @ in it and no path after the host is hidden whole', () => {
  const json = doc('module m\nexclude x https://u:p1@p2@h\n');
  assert.ok(!json.includes('p2'), json);
  assert.match(json, /https:\/\/\(hidden\)@h/);
});

test('an @ in the path still stays in the path', () => {
  const json = doc('module m\ntool https://TOKEN@h/x@y\nreplace a => https://u:p@q@host/repo@v1.2.0 v1\n');
  assert.match(json, /https:\/\/\(hidden\)@h\/x@y/);
  assert.match(json, /https:\/\/\(hidden\)@host\/repo@v1\.2\.0/);
  assert.ok(!json.includes('TOKEN') && !json.includes('q@host'), json);
});

test('an @ in a query or a fragment with no path before it stays there, so the host shows', () => {
  const token = doc('module m\nexclude x https://u:p@h?token=abc@SYNTHETIC\n');
  assert.match(token, /https:\/\/\(hidden\)@h\?token=/);
  assert.ok(!token.includes('abc'), token);
  assert.match(doc('module m\nexclude x https://u:p@h?a=b@c\n'), /https:\/\/\(hidden\)@h\?a=b@c/);
  assert.match(doc('module m\nexclude x https://u:p@h#frag@x\n'), /https:\/\/\(hidden\)@h#frag@x/);
});
