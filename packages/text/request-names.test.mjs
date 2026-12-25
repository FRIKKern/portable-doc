// SPDX-License-Identifier: Apache-2.0
// The names that are a secret's in a request alone (secret-name.js, requestKind): code, otp, pin, SAMLResponse. What is hidden
// under them in a .http and a HAR file, what is shown, and the ordinary words with a secret's word in them. Made-up values only.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { isJson } from './body-places.js';
import { fromHar } from './har-import.js';
import { fromHttp } from './http-import.js';
import { format } from './formats/http.js';
import { requestKind } from './secret-name.js';

const JSON_TYPE = 'application/json';
const FORM = 'application/x-www-form-urlencoded';
const har = (request, content = {}) =>
  JSON.stringify(fromHar(JSON.stringify({ log: { entries: [{ request: { method: 'POST', url: 'https://h.example.com/a', headers: [], ...request }, response: { status: 200, headers: [], content } }] } })).doc);
const http = (text) => JSON.stringify(fromHttp(text).doc);
const sent = (type, text) => http(`POST https://h.example.com/a\nContent-Type: ${type}\n\n${text}\n`);
const answered = (type, text) => har({}, { mimeType: type, text });
const code = (doc) => JSON.parse(doc).blocks.at(-1).value;
const shows = (doc, value) => doc.includes(value) || doc.includes(JSON.stringify(value).slice(1, -1)) || doc.includes(encodeURIComponent(value));

/** Each place a request carries the field `name` in, and what each import makes of it. */
function everywhere(name, value) {
  const pair = `x=1&${encodeURIComponent(name)}=${encodeURIComponent(value)}`;
  const json = JSON.stringify({ a: 1, [name]: value });
  const url = `https://h.example.com/a?${pair}`;
  return {
    '.http query': http(`GET ${url}\n`),
    '.http form': sent(FORM, pair),
    '.http JSON': sent(JSON_TYPE, json),
    'HAR query': har({ url }),
    'HAR form': har({ postData: { mimeType: FORM, text: pair } }),
    'HAR JSON sent': har({ postData: { mimeType: JSON_TYPE, text: json } }),
    'HAR JSON answered': answered(JSON_TYPE, json),
    ...(/^[\w-]+$/.test(name) ? { '.http header': http(`GET https://h.example.com/a\nX-${name}: ${value}\n`), 'HAR header': har({ headers: [{ name: `X-${name}`, value }] }) } : {}),
  };
}

const LONG = 'Kq7made4up1Zx';
const SIGN_IN = [
  ['code', `4/0${LONG}`], ['code', '482913'], ['code', 'Kq7/made+4up1Zx=='], ['user[code]', LONG], ['otp', '482913'], ['otp_value', '482913'], ['user[otp]', '482913'], ['pin', '4829'], ['new_pin', '4829'], ['one_time_pin', '4829'],
  ['mfa_code', '482913'], ['smsCode', '482913'], ['verification_code', '482913'], ['recovery_code', 'kq7m-4up1'], ['device_code', LONG], ['oobCode', LONG], ['code_verifier', LONG], ['SAMLResponse', 'PHNhbWxwOk1hZGVVcA'], ['RelayState', LONG], ['client_assertion', LONG],
  ['csrf', LONG], ['xsrf', LONG], ['ticket', `ST-18-${LONG}`], ['seed_phrase', 'apple river stone cloud'], ['cvc', '482'], ['cardNumber', '4000001234567899'], ['ssn', '000-12-3456'],
  ['engangskode', '482913'], ['pinkode', '4829'], ['smsKode', '482913'], ['bekreftelseskode', '482913'], ['fodselsnummer', '00000012345'], ['fødselsnummer', '00000012345'],
  ...['adgangskode', 'kodeord', 'clave', 'senha', 'parola', 'parool', 'salasana', 'haslo', 'hasło', 'heslo', 'пароль', '密码'].map((name) => [name, LONG]),
  ['kode', '482913'], ['codigo', '482913'], ['código', '482913'], ['einmalcode', '482913'], ['phone_code', '482913'], ['two_factor_code', '482913'], ['pin_number', '4829'], ['SAMLRequest', 'PHNhbWxwOk1hZGVVcA'], ['assertion', LONG], ['personnr', '12345'], ['fnr', '00000012345'],
];

test('a recorded sign-in shows none of its codes', () => {
  for (const [name, value] of SIGN_IN) for (const [where, doc] of Object.entries(everywhere(name, value))) assert.ok(!shows(doc, value), `${where} ${name}`);
  assert.equal(code(sent(JSON_TYPE, '{"otp":482913,"login":{"code":"482913"},"backup_codes":["kq7m","zx9w"],"card":{"number":"4000 0012 3456 7899","brand":"visa"}}')), '{"otp":"hidden","login":{"code":"hidden"},"backup_codes":["hidden","hidden"],"card":{"number":"hidden","brand":"visa"}}');
  // A variable of a .http file, and the address in a comment.
  const doc = http(`@otp = 482913\n# See https://h.example.com/cb?code=${LONG}\nGET https://h.example.com/a\n`);
  assert.ok(!shows(doc, '482913') && !shows(doc, LONG));
});

/** Each place a .http file may write `{{name}}` in, as it is written: with quotes and without. */
function writtenIn(name, value) {
  const body = (type, text) => sent(type, text);
  return {
    query: http(`GET {{host}}/a?x=1&${name}=${value}\n`),
    path: http(`GET {{host}}/a;${name}=${value}?page=2\n`),
    'address in a note': http(`# See https://h.example.com/a?${name}=${value}\nGET https://h.example.com/a\n`),
    form: body(FORM, `x=1&${name}=${value}`),
    JSON: body(JSON_TYPE, `{"a":1,"${name}":"${value}"}`),
    'JSON with no quotes': body(JSON_TYPE, `{"a":1,"${name}":${value}}`),
    'JSON lines': body(JSON_TYPE, `{"${name}":"${value}"}\n{"${name}":"${value}"}`),
    page: body('text/html', `<input name="${name}" value="${value}">`),
    ...Object.fromEntries(['', '"', "'"].flatMap((quote) => [[`variable ${quote}`, http(`@${name} = ${quote}${value}${quote}\nGET https://h.example.com/a\n`)], [`header ${quote}`, http(`GET https://h.example.com/a\nX-${name}: ${quote}${value}${quote}\n`)]])),
  };
}

test('a variable that says no more than the key beside it is kept as written', () => {
  const kept = [
    ['code', '{{code}}'], ['code', '{{ code }}'], ['code', '{{smsCode}}'], ['code', '{{code2}}'], ['otp', '{{otp}}'], ['mfa_code', '{{2fa_code}}'], ['pin', '{{pin}}'], ['csrf', '{{csrf}}'], ['kode', '{{kode}}'], ['ticket', '{{ticketId}}'], ['cardNumber', '{{card.number}}'],
    ['code', '{{login.response.body.code}}'], ['code', '{{login.response.body.$.data[0].grant}}'], ['otp', '{{$dotenv OTP}}'], ['otp', '{{$randomInt 100000 999999}}'],
  ];
  for (const [name, value] of kept) for (const [where, doc] of Object.entries(writtenIn(name, value))) assert.ok(shows(doc, value), `${where} ${name} ${value}`);
});

test('a variable that may be the secret itself is hidden, and so is one with more beside it', () => {
  const hidden = ['{{Sommer9}}', '{{ Sommer9 }}', '{{hemmelig}}', '{{hemmelig_code}}', '{{482913}}', '{{otp482913}}', '{{otp_4_8_2_9}}', '{{code Sommer9}}', '{{Sommer9.response.body.code}}', '{{login.response.body.Kq7made4}}', '{{login.response.body.Sommer9}}', '{{$randomInt 482913 482914}}', '{{code}}4829', '{{code}}{{Sommer9}}'];
  for (const name of ['code', 'otp', 'pin', 'ticket']) for (const value of hidden) for (const [where, doc] of Object.entries(writtenIn(name, value))) assert.ok(!shows(doc, value), `${where} ${name} ${value}`);
  for (const value of ['{{ Sommer9 }}', '{{code}} Kq7made4']) assert.equal(code(sent(JSON_TYPE, JSON.stringify({ code: value }))), '{"code":"hidden"}');
  assert.equal(code(sent(JSON_TYPE, '{"pin":{{Sommer9}},"otp":{{prefix}}4829,"code":{{code}},"a":{{b}}}')), '{"pin":"hidden","otp":"hidden","code":{{code}},"a":{{b}}}');
});

test('a code in the path of an address is hidden, and a comparison in a script is no code', () => {
  assert.match(http(`GET https://h.example.com/cb;code=${LONG}?page=2\n`), /cb;code=\(hidden\)\?page=2/);
  const page = '<script>if (a&&code=="Enter" || b&&code==="Tab") go();</script>';
  assert.equal(code(sent('text/html', page)), page);
});

test('a password in an address is hidden whole in a form, with a bare & in it or not', () => {
  for (const name of ['RelayState', 'code', 'otp', 'pin', 'ticket', 'csrf', 'SAMLResponse', 'assertion', 'clave']) {
    for (const address of ['https://kari:Vinter7&Sol9mAne@h.example.com/x', 'postgres://kari:Vinter7&Sol9mAne@h.example.com/x', 'kari:Vinter7&Sol9mAne@h.example.com', '%22https://kari:Vinter7&Sol9mAne@h.example.com/x']) {
      for (const parted of ['&', '\n', '\n&']) assert.doesNotMatch(sent(FORM, ['a=1', `${name}=${address}`, 'y=2'].join(parted)), /Vinter7|Sol9mAne/, `${name} ${address}`);
    }
  }
});

test('a variable with no quotes takes no place from a value beside it in JSON that is broken', () => {
  assert.equal(code(sent(JSON_TYPE, '{"credentials":{"pin":{{kariPin}},"svar":"Vinter7"')), '{"credentials":{"pin":"hidden","svar":"hidden"');
  assert.equal(code(sent(JSON_TYPE, '{"credentials":{"pin":{{kariPin}},"svar":"Vinter7","b":"bread"')), '{"credentials":{"pin":"hidden","svar":"hidden","b":"bread"');
  for (const after of ['%26cookie:', ':{{kariPort}}', 'cookie:']) assert.doesNotMatch(sent(JSON_TYPE, `{"credentials":{"pin":{{kariPin}}${after},"svar":"Vinter7"`), /Vinter7/, after);
  assert.doesNotMatch(sent(JSON_TYPE, '{"otp":{{x}}%26cookie:["Vinter7"]}'), /Vinter7/);
  // Where the names of the fields are addresses, in a note.
  const note = http('# {"https://kari:Vinter7&Sol9mAne@h.example.com/x":1,"pin":{{x?code=Kq7made4}}}\nGET https://h.example.com/a\n');
  assert.doesNotMatch(note, /Vinter7|Sol9mAne/);
});

/** `json` in each kind of body that does not begin as JSON does. */
const besideText = (json) => ({
  'a part': sent('multipart/form-data; boundary=B', `--B\nContent-Disposition: form-data; name="p"\nContent-Type: application/json\n\n${json}\n--B--`),
  'a field of a form': sent(FORM, `payload=${json}`),
  'a comment first': sent(JSON_TYPE, `// a\n${json}`),
  'a script': sent('text/javascript', `send(${json})`),
  text: sent('text/plain', `Sent: ${json}`),
  XML: sent('application/xml', `<a>${json}</a>`),
  YAML: sent('application/yaml', `a: ${json}`),
  GraphQL: sent('application/graphql', `query a ${json}`),
});

test('a number right after a variable is hidden in the group of a secret, also in a body that does not begin as JSON', () => {
  assert.match(code(besideText('{"credentials":{"user":"kari","pin":{{prefix}}482913}}')['a part']), /\{"credentials":\{"user":"kari","pin":\{\{prefix\}\}"hidden"\}\}/);
  for (const group of ['credentials', 'token', 'secret', 'password', 'apiKey', 'access_token', 'user_secrets']) {
    for (const name of ['pin', 'otp', 'code', 'ticket', 'cvc', 'cardNumber', 'ssn', 'kode', 'csrf']) {
      for (const value of ['{{prefix}}482913', '{{code}}482913', '{{x}}-482913', '[{{a}}482913]', '[{{a}}482913,{{b}}482913]']) {
        for (const [where, doc] of Object.entries(besideText(`{"${group}":{"user":"kari","${name}":${value}}}`))) assert.ok(!shows(doc, '482913'), `${where} ${group} ${name} ${value}`);
      }
    }
  }
});

test('a name after a variable is a name with a space before its : too', () => {
  for (const space of ['', ' ', '  ', '\n']) assert.doesNotMatch(sent(JSON_TYPE, `{"clave":{{x}}pw${space}:{6242523`), /6242523/, JSON.stringify(space));
});

test('a variable that is a part of a value with no quotes shows nothing beside it, and JSON stays JSON', () => {
  const address = 'https://kari:Vinter7Sol9@h.example.com/x';
  const beside = ['passord', 'passwd', 'pwd', 'pass', 'passphrase', 'credentials', 'jwt', 'bearer', 'signature', 'homepage'];
  const values = ['48{{siste_to}}', '4829{{x}}', '48{{x}}29', '-{{x}}', '[1,48{{x}}]', '4829{{x}}{{y}}', '48.5{{x}}', '1e{{x}}'];
  // Under a new name, under a password's own, and in a group.
  const parts = values.flatMap((value) => [...['pin', 'otp', 'code', 'ticket', 'kode', 'cvc'].map((name) => `"${name}":${value}`), `"passwd":${value}`, `"credentials":{"a":${value}}`]);
  for (const part of [...parts, '"credentials":{"a":{{x}}.4829}', '"credentials":{"size":48{{x}}4829}']) {
    for (const name of beside) {
      const body = `{"${name}":"${name === 'homepage' ? address : 'Vinter7Sol9'}",${part}}`;
      for (const doc of [sent(JSON_TYPE, body), answered(JSON_TYPE, body), har({ postData: { mimeType: JSON_TYPE, text: body } }), http(`@x = ${body}\nGET https://h.example.com/a\n`)]) assert.ok(!shows(doc, 'Vinter7Sol9'), body);
      for (const doc of [sent(JSON_TYPE, body), answered(JSON_TYPE, body)]) assert.ok(isJson(code(doc)), code(doc));
    }
  }
  // In JSON lines, and where only the import's own first step makes JSON of the body.
  for (const body of ['{"pin":48{{x}}}\n{"passord":"Vinter7Sol9"}', '{"password":[{{x}}48],"passord":"Vinter7Sol9","pin":48{{x}}}']) for (const doc of [sent(JSON_TYPE, body), answered(JSON_TYPE, body)]) assert.ok(!shows(doc, 'Vinter7Sol9'), body);
  assert.equal(code(sent(JSON_TYPE, '{"passord":"Vinter7Sol9","pin":48{{x}},"code":{{code}},"a":4{{b}}}')), '{"passord":"hidden","pin":"hidden","code":{{code}},"a":4{{b}}}');
});

test('a stray quote or backslash in a body takes no bracket, comma or name beside what is hidden', () => {
  const list = '["--token=","--port=80","--requirepass="]';
  // [the body, what is shown]. It is no JSON as it is written, but is with the value the import's own step hides.
  const cases = [
    [`{"token": 'true}`, '{"token": "(hidden)"}'],
    [`{"name": {"session": 'true, "cookie": 471188}, "db_password": true, "id": 12}`, '{"name": {"session": "(hidden)", "cookie": "(hidden)"}, "db_password": "(hidden)", "id": 12}'],
    [`{"key": [["x9"], ["--token=","--port=80"\\,"--requirepass="]], "apiKey": true}`, '{"key": "(hidden)", "apiKey": "(hidden)"}'],
    [`{"session": [471188], "id": {"value": {"secrets": true\\, "x": ${list}}, "key": true}}`, `{"session": "(hidden)", "id": {"value": {"secrets": "(hidden)", "x": ${list}}, "key": "(hidden)"}}`],
  ];
  for (const [body, want] of cases) assert.equal(code(answered(JSON_TYPE, body)), want);
  const login = 'https://ada:Vinter7@h.example.com/a?token=471188&b=1';
  const form = `[{"session": {"user": ["/login?a=1&apiKey=x9", true, "12"], ""id": ["bash","-c","${login}"]}}, {"pwd": {"secrets": 471188, "ok": true}}, ["bash","-c","${login}"]]`;
  assert.equal(code(sent(FORM, form)), '[{"session": {"user": ["/login?a=1&apiKey=hidden&b=1"]}}, {"pwd": {"secrets": "(hidden)", "ok": true}}, ["bash","-c","https://ada:(hidden)@h.example.com/a?token=(hidden)&b=1"]]');
});

test('the help says that some variables are hidden, and not that every one is', () => {
  // One with a secret's word in it goes by the older rule, which shows it: it names a secret.
  assert.ok(shows(sent(JSON_TYPE, '{"pin":"{{user_token}}"}'), '{{user_token}}'));
  assert.match(format.help, /Some \{\{variables\}\} there are hidden too, but not every one/);
});

test('a + in a code of a form or a query is no space of a program', () => {
  const pair = 'x=1&code=Kq7/made+4up1Zx==';
  for (const doc of [sent(FORM, pair), http(`GET https://h.example.com/a?${pair}\n`), har({ url: `https://h.example.com/a?${pair}` }), har({ postData: { mimeType: FORM, text: pair } })]) assert.doesNotMatch(doc, /4up1Zx/);
});

test('an address inside JSON hides its code', () => {
  const body = `{"next":"https://h.example.com/cb?code=${LONG}&page=2"}`;
  for (const doc of [sent(JSON_TYPE, body), answered(JSON_TYPE, body)]) assert.equal(code(doc), '{"next":"https://h.example.com/cb?code=(hidden)&page=2"}');
});

test('a field of a form in a page hides its code', () => {
  const page = (mark, plain = mark) => `<form><input type="hidden" name="SAMLResponse" value="${mark}"><input value=${plain} name=otp><input name="q" value="bread"></form>`;
  assert.equal(code(sent('text/html', page(LONG))), page('hidden'));
  assert.equal(code(answered('text/html', page(LONG))), page('(hidden)'));
});

test('a code that is a status, a currency or a word for an error is shown, and one to sign in with is not', () => {
  const shown = [['code', '404'], ['code', 'NO'], ['code', 'NOK'], ['code', 'nb-NO'], ['code', 'nb_NO'], ['code', 'eur'], ['code', 'B2'], ['code', 'not_found'], ['pin_number', '13'], ['phone_code', '47'], ['phone_code', '+47'], ['ticket', 'SUP-1042'], ['ticket', '1042'], ['country_code', 'NO1'], ['zip_code', '0482'], ['otp_length', '6'], ['ticket_status', 'open'], ['pinned', 'yes please'], ['decode', 'base64'], ['barcode', '7038010000'], ['code_challenge_method', 'S256']];
  for (const [name, value] of shown) for (const [where, doc] of Object.entries(everywhere(name, value))) assert.ok(shows(doc, value), `${where} ${name} ${value}`);
  for (const body of ['{"code":"let x = go(1);"}', '{"code":"import os"}', '{"code":"npm install"}', '{"code":"SELECT * FROM users"}', '{"code":"print(\\"hi\\")"}', '{"assertion":"The page opens"}', '{"ticket":"Broken oven"}', '{"ticket":{"id":1042,"title":"Broken oven"}}', '{"card":{"number":7}}']) assert.equal(code(sent(JSON_TYPE, body)), body);
  // Beside a message, or in an error, an answer's code says what went wrong.
  for (const one of ['UNAUTHENTICATED', 'ENOENT', 'NotFound', 'E1001', 'P2002', '1001', 'success', '-32601', '23505', '42P01', 'auth/user-not-found']) {
    for (const body of [`{"code":"${one}","message":"No"}`, `{"error":{"code":"${one}"}}`, `{"errors":[{"message":"No","extensions":{"code":"${one}"}}]}`]) assert.equal(code(answered(JSON_TYPE, body)), body);
    assert.ok(!shows(sent(JSON_TYPE, `{"code":"${one}","message":"No"}`), one), one);
  }
  for (const value of ['import Kq7made4', 'print("Kq7made4")', 'apple river stone']) assert.ok(!shows(sent(JSON_TYPE, JSON.stringify({ code: value })), value), value);
  for (const body of ['{"code":"482913","message":"Your code"}', '{"code":"48213","message":"Your code"}', '{"code":"auth/Kq7made4","message":"No"}', `{"message":"Hi","code":"${LONG}"}`, '{"message":"Hi","otp":"4829"}', '{"message":"Hi","session.code":"NotFound"}', '{"message":"Hi","a":{"code":"UNAUTHENTICATED"}}']) assert.match(code(answered(JSON_TYPE, body)), /"\(hidden\)"/, body);
});

const ORDINARY = ['passage', 'compassion', 'encompass', 'surpass', 'trespass', 'obsession', 'coauthor', 'passasjer', 'passer', 'tilpasset', 'kompass', 'passage_title', 'session_title', 'sessionName'];
test('an ordinary word is shown where its value is a sentence, and hidden where it may be a secret', () => {
  for (const name of ORDINARY) {
    const read = (value) => shows(sent(JSON_TYPE, JSON.stringify({ [name]: value })), value);
    assert.ok(read('bread for Kari, and more'), name);
    for (const value of [LONG, 'hemmelig', '4829', '48 29 13 07', 'apple 482913', `bread ${LONG}`, 'kq7m 4up1']) assert.ok(!read(value), `${name} ${value}`);
  }
});

test('in a query and a form a sentence under an ordinary word is hidden whole, with a plain space in it or not', () => {
  for (const name of [...ORDINARY, 'passage_of_the_text', 'session_name', 'authentic']) {
    for (const value of ['kindness first', 'kindness first and more', 'kindness+first', 'kindness%20first']) {
      const pair = `x=1&${name}=${value}&b=2`;
      for (const doc of [sent(FORM, pair), http(`GET https://h.example.com/a?${pair}\n`), har({ url: `https://h.example.com/a?${pair}` })]) assert.doesNotMatch(doc, /kindness|first|more/, `${name} ${value}`);
    }
  }
});

test('outside JSON a sentence under an ordinary word is hidden whole', () => {
  for (const name of [...ORDINARY, 'session_name', 'authentic']) {
    const value = 'kindness first';
    const docs = {
      '.http header': http(`GET https://h.example.com/a\n${name.replaceAll('_', '-')}: ${value}\n`),
      'HAR header': har({ headers: [{ name: name.replaceAll('_', '-'), value }] }),
      '.http variable': http(`@${name} = ${value}\nGET https://h.example.com/a\n`),
      'HAR form': har({ postData: { mimeType: FORM, params: [{ name, value }] } }),
    };
    for (const type of ['text/html', 'application/xml', 'text/plain']) {
      for (const tag of [`<string name="${name}">${value}</string>`, `<meta name="${name}" content="${value}">`, `<entry key="${name}">${value}</entry>`]) {
        docs[`${type} ${tag}`] = sent(type, tag);
        docs[`HAR ${type} ${tag}`] = answered(type, tag);
      }
    }
    for (const [where, doc] of Object.entries(docs)) assert.ok(!shows(doc, value), `${where} ${name}`);
  }
  assert.equal(code(sent('application/xml', '<entry key="passage">kindness first</entry>')), '<entry key="passage">hidden</entry>');
});

test('no name with another word beside an ordinary one is milder', () => {
  const more = ['pin', 'token', 'key', 'id', 'number', 'code', 'hash', 'user', 'db_pass', 'jwt', 'user_pin'];
  for (const name of ORDINARY) for (const word of more) for (const made of [`${word}_${name}`, `${name}_${word}`, `my_${word}_${name}`, `${word}_${name}_title`]) assert.ok(!shows(sent(JSON_TYPE, JSON.stringify({ [made]: 'apple river stone cloud' })), 'apple river'), made);
});

test('in a note, a word stays judged as it was', () => {
  for (const [note, value] of [['passage: apple 482913', '482913'], ['Cookies: 4829 is the door', '4829'], ['Season pass: 48291 kr', '48291']]) assert.ok(!shows(http(`# ${note}\nGET https://h.example.com/a\n`), value), note);
});

test('a hundred and sixty thousand characters under these names are read in time', () => {
  for (const piece of ['a ', '= ', 'a', 'A_', 'a_', 'Ab ', '1 ', 'E-', 'code', '?code=', '&code=a', ';code=', '{{', '{{a}}', 'a.', 'import ']) {
    const long = piece.repeat(160_000 / piece.length);
    for (const name of ['code', 'ticket', 'pin', 'passage', 'number']) underBudget(400, () => [sent(JSON_TYPE, `{"message":"a","${name}":"${long}"}`), sent(FORM, `${name}=${long}`), http(`GET https://h.example.com/?${name}=${long}\n`)]);
    underBudget(100, () => requestKind(long));
  }
  // Variables one after the other, up to a : or in a program, with a number before them or not.
  for (const piece of ['{{x}}:', '48{{x}}', '{{ x }}(']) {
    for (const name of ['pin', 'code']) for (const [type, end] of [[JSON_TYPE, ':'], [JSON_TYPE, ']}'], [FORM, ':']]) underBudget(400, () => sent(type, `{"${name}":[${piece.repeat(320_000 / piece.length)}${end}`));
  }
  underBudget(400, () => sent(JSON_TYPE, '{"session":{"pin":{{x}},'.repeat(7000)));
  underBudget(800, () => sent(JSON_TYPE, `{${'"code":"E1001","message":"a",'.repeat(6000)}"a":1}`));
});
