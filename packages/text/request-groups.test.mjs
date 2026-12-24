// SPDX-License-Identifier: Apache-2.0
// What is hidden in an object or a list under a name, in a .http and a HAR file: the names that make one value a secret
// (secret-name.js) say so of a group too, but for those of WIDE. Synthetic values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INPUT_FORMATS } from '../cli/import-formats.js';
import { bodyPlaces } from './body-places.js';
import { put } from './places.js';
import { ALL_WORDS, GROUP_WORDS, WIDE, secretGroup, secretName, secretSetting } from './secret-name.js';
import { fromTerraform } from './terraform-import.js';

const [JSON_TYPE, FORM] = ['application/json', 'application/x-www-form-urlencoded'];
const read = (id, name, text) => INPUT_FORMATS.find((row) => row.id === id).read(text, { name }).doc;
const code = (doc) => doc.blocks.findLast((block) => block.type === 'code').value;
const http = (type, text) => code(read('http', 'a.http', `POST https://a.example.com/x\nContent-Type: ${type}\n\n${text}\n`));
const har = ({ url = 'https://a.example.com/x', headers = [], post, answer = {} }) =>
  read('har', 'a.har', JSON.stringify({ log: { entries: [{ time: 1, request: { method: 'POST', url, headers, ...(post ? { postData: post } : {}) }, response: { status: 200, headers, content: answer } }] } }));
const sent = (type, text) => code(har({ post: { mimeType: type, text } }));
const answered = (type, text) => code(har({ answer: { mimeType: type, text } }));
const hidden = (text) => put(text, bodyPlaces(text, { mark: '#' })).out;

// A name as each kind of file writes it.
const WRITTEN = [(a) => a.join('_'), (a) => a.join('-'), (a) => a.join('.'), (a) => a.join('_').toUpperCase(), (a) => a.map((w, i) => (i ? w[0].toUpperCase() + w.slice(1) : w)).join('')];
const NAMES = [
  ...[['password'], ['pwd'], ['pass'], ['passwd'], ['passphrase'], ['passcode'], ...['smtp', 'user', 'mail', 'ftp', 'admin', 'root', 'wifi', 'guest', 'test'].map((word) => [word, 'pass']), ['db', 'pwd'], ['pwd', 'by', 'env'], ['login', 'pin'], ['client', 'secret'], ['tokens'], ['credentials'], ['creds'], ['jwt'], ['psk'], ['totp', 'seed'], ['api', 'key'], ['signing', 'key'], ['ssh', 'key']].flatMap((words) => WRITTEN.map((write) => write(words))),
  'dbpass', 'smtppass', 'apikey', 'apiKeyId', 'passWord', 'seCret', 'PASSPHRASE', 'kennwort', 'contraseña',
  // Capitals in odd places, and two rules in one name
  'SECRETkey', 'TOKENkey', 'TOKENs_key', 'CLIENT_SECRETs_key', 'authTOKENs', 'eventPassWord', 'PWDkey', 'smtpPWDs', 'sessionJWTs', 'pAssphrase', 'boardingPassWord', 'session_tokenizer', 'APIkey', 'PRIVATEkeys', 'myACCESSkey',
];

test('all in an object or a list under a secret\'s name is hidden, however deep it stands', () => {
  for (const name of new Set(NAMES)) {
    const bodies = [{ value: 'x9' }, { prod: 'x9' }, { value: 471188 }, ['x9'], [{ a: 'x9' }], { a: { b: 'x9' } }, { a: [{ b: ['x9'] }] }].flatMap((one) => [{ [name]: one }, { a: { [name]: one } }, { name, value: one }]);
    for (const body of bodies) {
      const text = JSON.stringify(body);
      for (const [where, shown] of [['.http', http(JSON_TYPE, text)], ['sent', sent(JSON_TYPE, text)], ['answered', answered(JSON_TYPE, text)], ['.http form', http(FORM, text)], ['header', JSON.stringify(har({ headers: [{ name: 'X-Data', value: text }] }))]]) assert.doesNotMatch(shown, /x9|471188/, `${where} ${text}`);
      JSON.parse(http(JSON_TYPE, text));
    }
    for (const field of [`${name}[value]`, `user[${name}][value]`, `${name}[]`]) {
      const pair = `a=b&${encodeURIComponent(field)}=x9`;
      for (const shown of [http(FORM, pair), JSON.stringify(har({ url: `https://a.example.com/x?${pair}` })), JSON.stringify(har({ post: { mimeType: FORM, text: pair } })), JSON.stringify(read('http', 'a.http', `GET https://a.example.com/x?${pair}\n`))]) assert.doesNotMatch(shown, /x9/, pair);
    }
  }
});

test('a word that makes one value a secret does so for a group, but for the few that name more than a secret', () => {
  assert.deepEqual([...WIDE].sort(), ['auth', 'bearer', 'cookie', 'encrypted', 'key', 'private', 'session', 'sig', 'signature']);
  assert.ok(ALL_WORDS.length >= 28 && [...WIDE].every((word) => ALL_WORDS.includes(word)), ALL_WORDS.join(' '));
  for (const word of ALL_WORDS) {
    for (const name of [word, word.toUpperCase(), `db_${word}`, `db-${word}`, `db${word[0].toUpperCase()}${word.slice(1)}`]) {
      assert.ok(secretSetting(name, 'Zz9pw'), name);
      if (/^private$/i.test(name)) continue; // in a request, a flag
      // Its own value, whatever the word.
      assert.equal(hidden(JSON.stringify({ [name]: { value: 'Zz9pw' } })), JSON.stringify({ [name]: { value: '#' } }), name);
      if (word === 'private') continue; // db_private is a network, a folder, a flag
      assert.equal(hidden(JSON.stringify({ [name]: { a: 'Zz9pw' } })), JSON.stringify({ [name]: { a: WIDE.has(word) ? 'Zz9pw' : '#' } }), name);
      assert.equal(secretGroup(name), !WIDE.has(word), name);
    }
  }
  // And a group's name is always one of a value too.
  for (const name of NAMES) assert.ok(secretGroup(name) && secretName(name), name);
});

test('no word that makes a group an ordinary one takes away from what has always been hidden, however the name is written', () => {
  // The rule as it was before those words came: it stands here so that no change of them can change it.
  const was = /passw|secret|token|credential|(?:api|private|access)[_-]?key/i;
  const cap = (word) => word.slice(0, 1).toUpperCase() + word.slice(1);
  const odd = (word) => [word, cap(word), word.toUpperCase(), word.slice(0, 1) + cap(word.slice(1)), word.slice(0, -1) + word.at(-1).toUpperCase(), word.slice(0, 4) + cap(word.slice(4))];
  const { ticket, result, keyFor } = GROUP_WORDS;
  assert.ok(ticket.length > 20 && result.length > 10 && keyFor.length > 20);
  const beside = [...ticket, ...result, ...keyFor, ...WIDE, 'tokenizer', 'secretary', 'compass', 'passes', 'pass', 'public', 'x'];
  const secret = ['password', 'passwd', 'secret', 'token', 'tokens', 'credential', 'apikey', 'api_key', 'private-key', 'accessKey'];
  let n = 0;
  for (const a of beside) for (const b of secret) for (const one of odd(a)) for (const two of odd(b)) for (const sign of ['', '_', '-']) for (const name of [one + sign + two, two + sign + one, `${two}${sign}${one}s_by_env`]) {
    if (!was.test(name) || !secretName(name)) continue;
    n++;
    assert.ok(secretGroup(name), name);
  }
  assert.ok(n > 50_000, `${n}`);
});

// Nothing in these is hidden. In a HAR, all under a name with key, auth, session or password in it always was: those stand in .http alone.
const ORDINARY = [
  { pass: { count: 3, total: 120, percent: 92.5 }, fail: { count: 1 } },
  { pass_rate: { math: 91, art: 88 }, passCount: { a: 12 }, passes: [{ name: 'Day', price: 120 }] },
  { boarding_pass: { seat: '12A', gate: 'B4' }, skiPass: { area: 'Hemsedal', days: 3 }, first_pass: { loss: 0.31, note: 'ok so far' } },
  { map: { pins: [{ lat: 59.91, lon: 10.75, text: 'Oslo' }] }, pinned: ['Welcome', 'Rules'], shipping: { city: 'Oslo', method: 'post' }, spinner: { color: 'red' } },
  { passenger: { first: 'Ada', seat: '12A' }, passengers: [{ first: 'Ada' }], compass: { heading: 'north' }, bypass: { reason: 'maintenance' }, passed: ['login', 'cart'], passport: { country: 'NO' } },
  { passage: { ref: 'Chapter 3', body: 'It was late.' }, passion: { a: 'maps' }, trespass: { a: 'none' }, encompass: { a: 'all of it' }, passThrough: { a: 'b' }, bandpass: { low: '20 Hz' } },
  { signature: { by: 'Ada Berg', date: '2026-01-02' }, cookies: { banner: 'We use cookies', analytics: false }, private: { notes: 'Call back' } },
  { pwd: { type: 'string', required: true, label: 'Your word' } },
];
const IN_HTTP = [
  { password: { type: 'string', minLength: 8, description: 'At least eight signs' } },
  { session: { title: 'Intro to maps', room: 'B2' }, auth: { user: 'ada', scheme: 'basic' }, bearerAuth: { type: 'http', scheme: 'bearer' } },
  { mapAssetKey: { a: 'left' }, topAssistKeys: { a: 'left' } },
  { sort_key: { a: 'name' }, keyframes: { from: 'left', to: 'right' }, keyboard: { layout: 'no' }, keys: { up: 'Move up' }, authors: [{ first: 'Ada' }] },
];

test('an ordinary group stays as it is, also where its name looks like a secret\'s', () => {
  for (const body of [...ORDINARY, ...IN_HTTP]) {
    const text = JSON.stringify(body);
    assert.equal(http(JSON_TYPE, text), text);
    if (IN_HTTP.includes(body)) continue;
    assert.equal(sent(JSON_TYPE, text), text);
    assert.equal(answered(JSON_TYPE, text), text);
  }
});

test('what a pass counts is shown, but no number that may be a PIN, and nothing in a group above it', () => {
  assert.equal(hidden('{"pass":{"count":3,"n":999,"code":4711,"value":123,"id":"12"}}'), '{"pass":{"count":3,"n":999,"code":"#","value":"#","id":"#"}}');
  assert.equal(hidden('{"secrets":{"pass":{"n":12}},"smtp_pass":{"n":12}}'), '{"secrets":{"pass":{"n":"#"}},"smtp_pass":{"n":"#"}}');
});

test('a map or a list in Terraform goes by the same names', () => {
  const shown = (name, value) => JSON.stringify(fromTerraform(`variable "${name}" {\n  default = ${value}\n}\n`));
  for (const name of ['password_by_env', 'pwd_by_env', 'pass_by_env', 'jwt_by_env', 'api_key_by_env', 'authTOKENs_by_env', 'SECRETkey_by_env', 'eventPassWord_by_env']) for (const value of ['{ prod = "x9y8" }', '["x9y8"]']) assert.doesNotMatch(shown(name, value), /x9y8/, `${name} ${value}`);
  for (const name of ['pass_types', 'session_types', 'compass_env', 'pinned_env']) assert.match(shown(name, '["local"]'), /local/, name);
});
