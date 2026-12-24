// SPDX-License-Identifier: Apache-2.0
// What an import of requests hides (body-places.js): all its own steps have always hidden, and beside it what the rule the
// imports share finds in the text as it is written. A place is one value, so JSON stays JSON and what stands beside it stays.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HEADROOM, underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { INPUT_FORMATS } from '../cli/import-formats.js';
import { addressPlaces, bodyPlaces, textIn, told, written } from './body-places.js';
import { textPlaces } from './masked-doc.js';
import { put } from './places.js';
import { knownKeySpans } from './plain-keys.js';

const read = (id, name, text) => INPUT_FORMATS.find((row) => row.id === id).read(text, { name }).doc;
const code = (doc) => doc.blocks.findLast((block) => block.type === 'code').value;
const harFile = ({ url = 'https://a.example.com/x', headers = [], post, answer = {}, title = 'P', statusText = 'OK' }) =>
  JSON.stringify({ log: { pages: [{ id: 'p', title }], entries: [{ time: 1, request: { method: 'POST', url, headers, ...(post ? { postData: post } : {}) }, response: { status: 200, statusText, headers: [], content: answer } }] } });
const har = (parts) => read('har', 'a.har', harFile(parts));
// The body each import shows, by its type.
const BODY = {
  http: (type, text) => code(read('http', 'a.http', `POST https://a.example.com/x\nContent-Type: ${type}\n\n${text}\n`)),
  har: (type, text) => code(har({ answer: { mimeType: type, text } })),
};
const JSON_TYPE = 'application/json';
const hidden = (text) => put(text, bodyPlaces(text, { mark: '#' })).out.replaceAll('(hidden)', '#');

// [the body, what is shown of it, # for a mark]
const JSON_CASES = [
  // A name beside the value
  ['{"token":"x9","a":"b"}', '{"token":"#","a":"b"}'],
  ['{"to\\u006ben":"x9","a":"b"}', '{"to\\u006ben":"#","a":"b"}'],
  ['{"token"              :    "x9"}', '{"token"              :    "#"}'],
  ['{"pin_token": 471188, "a": 12}', '{"pin_token": "#", "a": 12}'],
  ['{"tokens":["x9","y8"],"list":["a"]}', '{"tokens":["#","#"],"list":["a"]}'],
  // Broken: what stands after a name is its value, and may be the next one's name too.
  ['{"pwd":"password":"x9","a":"b"}', '{"pwd":"#":"#","a":"b"}'],
  ['{"max_tokens":256,"token_ttl":3600,"token_type":"bearer","token":"{{token}}","author":"Ada","ok_token":true}', '{"max_tokens":256,"token_ttl":3600,"token_type":"bearer","token":"{{token}}","author":"Ada","ok_token":true}'],
  // A name above it
  ['{"token":{"value":"x9","id":"a1","type":"bearer","expires_in":3600,"created_at":"2025-01-01T10:00:00Z"},"user":"ada"}', '{"token":{"value":"#","id":"#","type":"bearer","expires_in":3600,"created_at":"2025-01-01T10:00:00Z"},"user":"ada"}'],
  ['{"password":{"type":"string","minLength":8,"maxLength":128,"example":"x9","default":"y8","description":"At least eight signs"}}', '{"password":{"type":"string","minLength":8,"maxLength":128,"example":"#","default":"#","description":"At least eight signs"}}'],
  ['{"secrets_by_env":{"prod":"x9","dev":["y8",471188,{"a":"z7"}]},"b":["c"]}', '{"secrets_by_env":{"prod":"#","dev":["#","#",{"a":"#"}]},"b":["c"]}'],
  ['{"sessions":[{"id":1,"title":"Intro to maps"}],"auth":{"user":"ada","scheme":"basic"}}', '{"sessions":[{"id":1,"title":"Intro to maps"}],"auth":{"user":"ada","scheme":"basic"}}'],
  ['{"credentials":{"id":{{user_2}},"nonce":{{$randomInt 5 200}},"b":"x9"},"a":1}', '{"credentials":{"id":{{user_2}},"nonce":{{$randomInt 5 200}},"b":"#"},"a":1}'],
  // A name next to it, in the same object alone
  ['[{"name":"db_password","value":"shop"},{"name":"db_name","value":"shop"},{"name":"page_token","value":1},{"name":"page","value":1}]', '[{"name":"db_password","value":"#"},{"name":"db_name","value":"shop"},{"name":"page_token","value":"#"},{"name":"page","value":1}]'],
  ['{"value":"x9","type":"secret","name":"db_password"}', '{"value":"#","type":"secret","name":"db_password"}'],
  ['{"name":"db_password","value":["x9",{"a":"y8"}],"b":{"value":"c"}}', '{"name":"db_password","value":["#",{"a":"#"}],"b":{"value":"c"}}'],
  ['{"name":"db_host","value":["x9",{"a":"y8"}]}', '{"name":"db_host","value":["x9",{"a":"y8"}]}'],
  // In a text: an address, a command, a name with its value, JSON in it
  ['{"next":"https:\\/\\/ada:x9@h.example.com\\/a?sig=y8&page=2"}', '{"next":"https:\\/\\/ada:#@h.example.com\\/a?sig=#&page=2"}'],
  ['{"next":"https://h.example.com/a?access_token\\u003dx9\\u0026page\\u003d2"}', '{"next":"https://h.example.com/a?access_token\\u003d#\\u0026page\\u003d2"}'],
  ['{"run":["mysql","-px9k","--token","y8"],"then":"mysql -pz7k shop"}', '{"run":["mysql","-p#","--token","#"],"then":"mysql -p# shop"}'],
  ['{"a":"Server=h;Pwd=$x9;Database=y","b":"${DB_PASS:-y8}"}', '{"a":"Server=h;Pwd=#;Database=y","b":"${DB_PASS:-#}"}'],
  ['{"log":"user=ada\\npassword=x9\\nport=80"}', '{"log":"user=ada\\npassword=#\\nport=80"}'],
  ['{"body":"{\\"token\\":{\\"value\\":\\"x9\\",\\"n\\":471188},\\"a\\":\\"b\\"}"}', '{"body":"{\\"token\\":{\\"value\\":\\"#\\",\\"n\\":\\"#\\"},\\"a\\":\\"b\\"}"}'],
  // One text ends before the next begins, whatever is left open in it.
  ['{"note":"password=\'x9","next":"token=y8","c":"Contact us"}', '{"note":"password=\'#","next":"token=#","c":"Contact us"}'],
  // A command in quotes of its own: the \\ before the quote is none of the value.
  ['{"command":["bash","-c","su app -c \\"deploy --token x9\\""],"n":2}', '{"command":["bash","-c","su app -c \\"deploy --token #\\""],"n":2}'],
  ['{"args":["-v"],"note":"use \\"curl -u ada:x9\\" or \\"mysql -py8\\""}', '{"args":["-v"],"note":"use \\"curl -u ada:#\\" or \\"mysql -p#\\""}'],
  ['{"command":["sh","-c","deploy --token x9\\nrestart shop"]}', '{"command":["sh","-c","deploy --token #\\nrestart shop"]}'],
  // A flag with nothing after it: the next text is no value of it.
  ['{"args":["--token=","--port=80"],"cmd":["--requirepass="],"image":"x"}', '{"args":["--token=","--port=80"],"cmd":["--requirepass="],"image":"x"}'],
  // {{id}} for a value, one line after another, and one text alone, are JSON too: a name takes its own value and no comma.
  ['{"id": {{id}}, "cookie": true, "rows": [1, 2, 3], "note":"set \\"password=x9\\" first"}', '{"id": {{id}}, "cookie": true, "rows": [1, 2, 3], "note":"set \\"password=#\\" first"}'],
  ['{"cookie":null}\n{"a":1,"cookie":"x9"}', '{"cookie":null}\n{"a":1,"cookie":"#"}'],
  ['"Cookie: a=x9"', '"Cookie: #"'],
  ['{"cookie": true, "rows": [1, 2,], "token": 471188, }', '{"cookie": true, "rows": [1, 2,], "token": "#", }'],
  ['{cookie: null, rows: [1, 2], TOKENS: [471188, null, 12], b: 1}', '{cookie: null, rows: [1, 2], TOKENS: ["#", null, "#"], b: 1}'],
  // Only the beginning is like JSON.
  ['[db]\nurl = postgres://ada:x9@h.example.com/a\nport = 80', '[db]\nurl = postgres://ada:#@h.example.com/a\nport = 80'],
  // The name of a field stays, whatever it says.
  ['{"a // password: b":"x9","mysql -pq":["c"]}', '{"a // password: b":"#","mysql -pq":["c"]}'],
  // Nearly JSON
  ["{'password': 'x9', token: 'y8', secret: {a: 'z7'}, b: 'c', }", "{'password': '#', token: '#', secret: {a: '#'}, b: 'c', }"],
  ['{"TOKENS":[007471188,1],"a":[1]}', '{"TOKENS":["#","#"],"a":[1]}'],
  ['{"token":"x9"}\n{"token":"y8","a":"b"}', '{"token":"#"}\n{"token":"#","a":"b"}'],
  // A group that is never closed: its first value.
  ['{"token":{"value":"x9","user":"ada","log":["a","b"]', '{"token":{"value":"#","user":"ada","log":["a","b"]'],
];

test('in JSON, each value a name, an address, a command or its shape tells is hidden, and nothing else', () => {
  for (const [body, want] of JSON_CASES) assert.equal(hidden(body), want, body);
});

test('an import of requests hides them too, beside what it has always hidden', () => {
  const secret = /(?<!\w)(?:x9k?|y8|z7k?|(?:007)?471188)(?!\w)/;
  const cases = JSON_CASES.filter(([, want]) => !secret.test(want));
  assert.equal(cases.length, JSON_CASES.length - 1);
  for (const [id, write] of Object.entries(BODY)) for (const type of [JSON_TYPE, 'text/plain', 'application/yaml']) for (const [body] of cases) assert.doesNotMatch(write(type, body), secret, `${id} ${type} ${body}`);
});

test('in a body of another kind, a name tells its own value and no more', () => {
  const cases = [
    ['application/yaml', 'a:\n  password: |\n    x9 one\n    y8\n  port: 80', 'a:\n  password: |\n    #\n    #\n  port: 80'],
    ['application/x-yaml', 'tokens: # prod\n- x9\n- "y8"\nb: 1', 'tokens: # prod\n- #\n- "#"\nb: 1'],
    ['text/yaml', 'tokens: &t [x9, "y8"]\nb: [c, d]', 'tokens: &t [#, "#"]\nb: [c, d]'],
    ['application/yaml', 'password: !!str |\n  x9\n"key": "y8"', 'password: !!str |\n  #\n"key": "#"'],
    ['application/yaml', 'password:\n  minLength: 12\n  type: string', 'password:\n  minLength: 12\n  type: string'],
    ['application/yaml', '"service": "shop"\n"key": "x9"\n"port": 8080', '"service": "shop"\n"key": "#"\n"port": 8080'],
    ['application/xml', '<login><password>x9</password><a password="y8" b="c"/><add key="DbPassword" value="z7"/></login>', '<login><password>#</password><a password="#" b="c"/><add key="DbPassword" value="#"/></login>'],
    ['application/graphql', 'mutation { login(password: "x9", user: "ada") { ok } }', 'mutation { login(password: "#", user: "ada") { ok } }'],
    ['application/x-www-form-urlencoded', 'user[password]=x9&p%61ssword=y8&a=b\nsig=z7&pwd=$x9', 'user[password]=#&p%61ssword=#&a=b\nsig=#&pwd=#'],
    ['application/x-www-form-urlencoded', '{"a":{"tokens":"password=x9"},"x":"b"}', '{"a":{"tokens":"#"},"x":"b"}'],
    ['application/x-www-form-urlencoded', '{"a":"pwd=x9","x":"b"}', '{"a":"pwd=#","x":"b"}'],
    ['application/x-www-form-urlencoded', '{"next":"/login?a=1&auth=x9","items":[1,2],"note":"p%61=1&p%61ssword=y8&b=c"}', '{"next":"/login?a=1&auth=#","items":[1,2],"note":"p%61=1&p%61ssword=#&b=c"}'],
    ['application/x-www-form-urlencoded', "{'next':'/login?a=1&sig=x9','items':[1,2], b: 'c'}", "{'next':'/login?a=1&sig=#','items':[1,2], b: 'c'}"],
    ['application/yaml', 'password: &a summer\npwd: !!str "z7"', 'password: &a #\npwd: !!str "#"'],
    // A : with no space after it is a part of the value, in a list or an object on one line too.
    ['application/yaml', '{user: ada, password: x9:y8, port: 80}', '{user: ada, password: "#", port: 80}'],
    ['application/yaml', '[{password: x9:y8:z7}, {at: 10:30}]', '[{password: "#"}, {at: 10:30}]'],
    ['application/yaml', 'password: !Secret # y\npwd: &abc\nb: 1', 'password: # y\npwd: #\nb: 1'],
    ['text/plain', 'Cookie: a=x9; b=y8\nAuthorization: Bearer z7\nHost: h', 'Cookie: #\nAuthorization: Bearer #\nHost: h'],
    ['text/plain', 'password: "x9\nUSER=Ada', 'password: "#\nUSER=Ada'],
    // Words
    ['text/plain', 'Tokens:\n- Access token, 15 min\npassword: see the docs', 'Tokens:\n- Access token, 15 min\npassword: see the docs'],
    ['text/plain', 'It\'s 5" tall, and "ok"', 'It\'s 5" tall, and "ok"'],
  ];
  for (const [type, body, want] of cases) assert.equal(BODY.http(type, body).replace(/\(hidden\)|hidden/g, '#'), want, `${type} ${body}`);
  // A HAR's forms are rows, and it names a body of a type it doesn't know.
  for (const [type, body, want] of cases) if (!/form|x-yaml/.test(type)) assert.equal(BODY.har(type, body).replaceAll('(hidden)', '#'), want, `HAR ${type} ${body}`);
  const key = `KEY=-----BEGIN ${'PRIVATE'} KEY-----\nabc9\n-----END ${'PRIVATE'} KEY-----\nb`;
  assert.equal(BODY.http('text/plain', key), 'KEY=(hidden)\nb');
  assert.doesNotMatch(BODY.http('multipart/form-data; boundary=b', '--b\nContent-Disposition: form-data; name="password"\n\nx9\n--b--'), /x9/);
});

// ---- Made-up requests

function maker(seed) {
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  const pick = (all) => all[Math.floor(next() * all.length)];
  let n = 0;
  const value = () => (next() < 0.2 ? String(20_000_000 + ++n) : `Zx${++n}q`);
  const name = () => pick(['token', 'db_password', 'pwd', 'key', 'apiKey', 'session', 'auth', 'secrets', 'name', 'value', 'id', 'type', 'user', 'keyword', 'x', 'max_tokens', 'cookie']);
  const text = () => pick([value(), `see ${value()}`, `su app -c "deploy --token ${value()}"`, `use "curl -u ada:${value()}"\nor "mysql -p${value()}"`, `/login?a=1&${name()}=${value()}`, `password=${value()}`, `https://ada:${value()}@h.example.com/a?token=${value()}&b=1`, `mysql -p${value()} shop`, '', 'true']);
  const json = (deep = 0) => {
    const kind = next();
    if (deep && kind < 0.08) return JSON.stringify(pick([['--token=', '--port=80', '--requirepass='], ['bash', '-c', text()], ['mysql', `-p${value()}`, '--token', value()], ['-v', text()]]));
    if (deep > 3 || (deep && kind < 0.5)) return pick([() => JSON.stringify(text()), () => JSON.stringify(value()), () => String(20_000_000 + ++n), () => 'true', () => JSON.stringify(json(deep + 1))])();
    const all = Array.from({ length: 1 + Math.floor(next() * 3) }, () => json(deep + 1));
    return kind < 0.65 ? `[${all.join(', ')}]` : `{${all.map((one) => `"${name()}": ${one}`).join(', ')}}`;
  };
  const near = () => pick([() => `{"cookie":null}\n${json()}`, () => `{"id": {{id}}, "cookie": ${pick(['true', 'null', `"${value()}"`])}, "rows": [1, 2, 3], "${name()}": ${json(1)}}`, () => JSON.stringify(text())])();
  const broken = () => {
    const whole = json();
    const at = Math.floor(next() * whole.length);
    return next() < 0.5 ? whole.slice(0, at) : whole.slice(0, at) + pick(['"', '}', ',', ':', '\\', "'", '\n']) + whole.slice(at);
  };
  const form = () => Array.from({ length: 1 + Math.floor(next() * 3) }, () => `${name()}=${encodeURIComponent(text())}`).join(pick(['&', '\n']));
  return { next, pick, json, near, broken, form };
}
// JSON as one value, with {{id}} for a value too, or line by line: what it holds, or undefined.
function parsed(text) {
  const one = (part) => {
    try {
      return JSON.parse(part);
    } catch {
      return undefined;
    }
  };
  const plain = text.replace(/\{\{[^{}"\n]*\}\}/g, '0');
  const lines = plain.trim().split('\n').map(one);
  return one(plain) ?? (lines.length > 1 && !lines.includes(undefined) ? lines : undefined);
}
const names = (node) => (Array.isArray(node) ? node.flatMap(names) : node && typeof node === 'object' ? Object.entries(node).flatMap(([key, one]) => [key, ...names(one)]) : []);

// What .http's own steps have always hidden, as they were when each wrote the text the next one read.
const OWN = /KEY|TOKEN|SECRET|PASSWORD/i;
const before = {
  json: (text) => {
    let hide = false;
    return text.replace(/"((?:[^"\\]|\\[\s\S]?)*)"?(\s*:)?|-?\d[\d.eE+-]*/g, (m, key, colon) => (colon ? ((hide = OWN.test(key)), m) : hide ? '"hidden"' : m));
  },
  form: (text) => text.split('\n').map((line) => line.split('&').map((part) => (part.includes('=') && OWN.test(part.slice(0, part.indexOf('='))) ? `${part.slice(0, part.indexOf('='))}=hidden` : part)).join('&')).join('\n'),
};

// What 2 MB may take, in ms of CPU on a machine at rest: underBudget lets half as much again pass, and more on a slow one.
const LIMIT = 2000;
// For an address with an encoded value in every field, 4.0 s: 1.8 s measured at most, 3.0 s where no value is like another.
const ADDRESS_LIMIT = 4000 / HEADROOM;

test('nothing .http has always hidden is shown, and JSON stays JSON with the same names', () => {
  const make = maker(20261224);
  let hid = 0;
  let whole = 0;
  for (let i = 0; i < 4000; i++) {
    const kind = make.pick(['json', 'near', 'broken', 'form']);
    const text = make[kind]().trim();
    if (!text) continue;
    // JSON is sent as a form too.
    const isForm = kind === 'form' || make.next() < 0.3;
    const old = isForm ? before.form(before.json(text)) : before.json(text);
    const now = BODY.http(isForm ? 'application/x-www-form-urlencoded' : JSON_TYPE, text);
    for (const [value] of text.matchAll(/Zx\d+q|(?<!\d)2000\d{4}(?!\d)/g)) {
      if (new RegExp(`(?<!\\d)${value}(?!\\d)`).test(old)) continue;
      hid++;
      assert.doesNotMatch(now, new RegExp(`(?<!\\d)${value}(?!\\d)`), `${value} in ${text}`);
    }
    // What .http's own steps leave as JSON is JSON still, with the same names.
    const left = kind === 'form' ? undefined : parsed(old);
    if (left === undefined) continue;
    whole++;
    assert.notEqual(parsed(now), undefined, `${text}\n${now}`);
    assert.deepEqual(names(parsed(now)), names(left), text);
  }
  assert.ok(hid > 1000 && whole > 1000, `${hid} ${whole}`);
});

test('a place that would break JSON is not written, and what the importer hid stays hidden', () => {
  const text = '{"a":["x9","b"],"note":"password=y8","token":"z7"}';
  const own = [{ start: text.indexOf('"z7"'), end: text.indexOf('"z7"') + 4, write: '"hidden"' }];
  // Over a quote and a comma, as no rule gives it.
  const bad = [{ start: 5, end: 10 }];
  assert.equal(written(told(text, own, bad)), '{"a":["x9","b"],"note":"password=(hidden)","token":"hidden"}');
  assert.equal(written(told(text, own, [])), '{"a":["x9","b"],"note":"password=y8","token":"hidden"}');
});

test('the time a list of numbers takes grows with the list, however long the name above it', () => {
  const list = (n) => `[${'1,'.repeat(n / 2)}1]`;
  const bodies = {
    token: (n) => `{"token":${list(n)}}`,
    'a long name': (n) => `{"${'aB'.repeat(250)}_token":${list(n)}}`,
    'a name as long as the list': (n) => `{"${'a'.repeat(n / 2)}_token":${list(n / 2)}}`,
    'one in a group': (n) => `{"token":{"${'a b'.repeat(n / 6)}":${list(n / 2)}}}`,
    'objects under one': (n) => `{"${'a'.repeat(n / 2)}_token":[${'{"a":1},'.repeat(n / 16)}1]}`,
    'addresses under one': (n) => `{"${'a'.repeat(n / 2)}auth":[${'"https://a.no",'.repeat(n / 30)}1]}`,
    'next to its name': (n) => `{"name":"${'a_'.repeat(90)}token","value":${list(n)}}`,
  };
  const cpu = (body) => {
    const from = process.cpuUsage();
    BODY.http(JSON_TYPE, body);
    const { user, system } = process.cpuUsage(from);
    return (user + system) / 1000;
  };
  for (const [what, body] of Object.entries(bodies)) {
    cpu(body(20_000));
    // Eight times the size takes 64 times as long where it is a square. Small ones first: a square at 2 MB takes hours.
    const [small, large] = [Math.min(cpu(body(25_000)), cpu(body(25_000))), cpu(body(200_000))];
    assert.ok(large < 30 * Math.max(small, 20), `${what}: ${small} ms, and ${large} ms for eight times as much`);
    underBudget(LIMIT, () => BODY.http(JSON_TYPE, body(2_000_000)));
  }
});

// The same of HAR's own step: a secret's name in a JSON body, with all of its value, an object or a list too.
const HAR_OWN = /KEY|TOKEN|SECRET|PASSWORD|SESSION|AUTH|^\s*(?:cookie|set-cookie)\s*$/i;
function harBefore(s) {
  const stringEnd = (q) => {
    for (let i = q + 1; i < s.length; i++) if (s[i] === '\\') i++;
    else if (s[i] === '"') return i + 1;
    return s.length;
  };
  const valueEnd = (v) => {
    if (s[v] === '"') return stringEnd(v);
    if (s[v] !== '{' && s[v] !== '[') return v + /^[^,}\]\s]*/.exec(s.slice(v))[0].length;
    let depth = 0;
    for (let i = v; i < s.length; i++) {
      if (s[i] === '"') i = stringEnd(i) - 1;
      else if (s[i] === '{' || s[i] === '[') depth++;
      else if ((s[i] === '}' || s[i] === ']') && --depth === 0) return i + 1;
    }
    return s.length;
  };
  let out = '';
  let i = 0;
  for (let q = s.indexOf('"'); q >= 0; q = s.indexOf('"', i)) {
    const end = stringEnd(q);
    const colon = /^\s*:\s*/.exec(s.slice(end));
    const from = colon && HAR_OWN.test(s.slice(q + 1, end - 1)) ? end + colon[0].length : -1;
    const to = from === -1 ? end : valueEnd(from);
    out += from === -1 ? s.slice(i, end) : s.slice(i, from) + (to > from ? '"(hidden)"' : '');
    i = to;
  }
  return out + s.slice(i);
}

test('nothing HAR has always hidden in a body is shown, and JSON stays JSON with the same names', () => {
  const make = maker(24122026);
  const word = (value) => new RegExp(`(?<!\\d)${value}(?!\\d)`);
  let hid = 0;
  let whole = 0;
  for (let i = 0; i < 4000; i++) {
    const text = make[make.pick(['json', 'near', 'broken'])]().trim();
    if (!text) continue;
    const [old, now] = [harBefore(text), BODY.har(JSON_TYPE, text)];
    for (const [value] of text.matchAll(/Zx\d+q|(?<!\d)2000\d{4}(?!\d)/g)) {
      if (word(value).test(old)) continue;
      hid++;
      assert.doesNotMatch(now, word(value), `${value} in ${text}`);
    }
    const left = parsed(old);
    if (left === undefined) continue;
    whole++;
    assert.notEqual(parsed(now), undefined, `${text}\n${now}`);
    assert.deepEqual(names(parsed(now)), names(left), text);
  }
  assert.ok(hid > 1000 && whole > 1000, `${hid} ${whole}`);
  // What is no JSON as it was written, but is with the value main hides: it stays so.
  for (const body of ['[{"a":1,"token":{{user_2}}},true,{}]', '{"tokens":[{"a":"b","n":{{n}}}],"list":["a"]}']) {
    assert.equal(BODY.har(JSON_TYPE, body), harBefore(body));
    JSON.parse(BODY.har(JSON_TYPE, body));
  }
});

const words = (node) => (typeof node === 'string' ? node : Array.isArray(node) ? node.map(words).join('') : words(node.value ?? node.children ?? node.content ?? ''));
const shownIn = (doc) => [doc.title, ...doc.blocks.map((b) => (b.type === 'table' ? b.rows.map((row) => row.map(words).join(' | ')).join('\n') : b.type === 'api-endpoint' ? b.path : words(b)))].join('\n');

test('a HAR hides them in an address, its path in a heading, a header, a form and a title too', () => {
  const words = (node) => (typeof node === 'string' ? node : Array.isArray(node) ? node.map(words).join('') : words(node.value ?? node.children ?? ''));
  const shown = (parts) => har(parts).blocks.map((b) => (b.type === 'table' ? b.rows.map((row) => row.map(words).join(' | ')).join('\n') : b.type === 'api-endpoint' ? b.path : words(b.content ?? b.value))).join('\n');
  const FORM = 'application/x-www-form-urlencoded';
  const header = (name, value) => ({ headers: [{ name, value }] });
  const form = (text) => ({ post: { mimeType: FORM, text } });
  const hook = `T0ABCDEFG1/B0ABCDEFG2/${'aZ3kQ9mB7x'.repeat(2)}abcd`;
  // [the file, what is shown, what is not]
  const cases = [
    [{ url: 'https://a.example.com/x?a.cookie=x9&page=2#id=1&pwd=y8' }, 'https://a.example.com/x?a.cookie=(hidden)&page=2#id=1&pwd=(hidden)'],
    [{ url: `https://hooks.${'slack.com/services/'}${hook}` }, 'POST (hidden)', hook],
    [{ url: 'https://ada:x9/y8@h.example.com/a' }, 'POST (hidden)@h.example.com/a'],
    [header('X-Pwd', 'x9'), 'X-Pwd | (hidden)'],
    [header(':path', '/a?pwd=x9&p%61ssword=y8&b=c#id_token=z7'), ':path | /a?pwd=(hidden)&p%61ssword=(hidden)&b=c#id_token=(hidden)'],
    [header('Link', '<https://h.example.com/a?page=2&token=x9>; rel="next"'), '<https://h.example.com/a?page=2&token=(hidden)>; rel="next"'],
    [header('X-Data', '{"pwd":"x9","a":"b"}'), '{"pwd":"(hidden)","a":"b"}'],
    [header('Accept', 'application/json, text/plain, */*'), 'Accept | application/json, text/plain, */*'],
    [form('user%5Bpwd%5D=x9&a=b%0Apwd%3Dy8'), 'user[pwd] | (hidden)\na | b pwd=(hidden)'],
    [{ post: { mimeType: 'multipart/form-data', params: [{ name: 'p%61ssword', value: 'x9' }, { name: 'a', value: 'b' }] } }, 'p%61ssword | (hidden)\na | b'],
    // JSON sent as a form, as curl -d does: its rows are read as one.
    [form('{"pwd":"x9","a":"b=c&d"}'), '{"pwd":"(hidden)","a":"b | c\nd"} | '],
    [form('{"password":{"value":"x9=a&b","other":"y8&c"},"a":"b"}'), '{"password":{"value":"(hidden) | (hidden)\n(hidden)","other":"(hidden) | \n(hidden)"},"a":"b"} | '],
    [form('{"token":{"value":"a","u":"https://ada:x9@h.example.com=b&c"}}'), '(hidden)'],
    // Its line breaks are shown as spaces, but tell where a field and a line of JSON begin.
    [form('a=1&host=b  \r\n user%5Bpwd%5D=x9 y8\nc=d'), 'host | b user[pwd]=(hidden) c=d'],
    [form('\n[{"a":1},\n{"n":2}]\n["mysql","-px9"]\n{"b":\n "c=d&e"}'), '[{"a":1}, {"n":2}] ["mysql","-p(hidden)"] {"b": "c | d\ne"} | '],
    [form('[{"a":1}]\n["mysql","--token","x9"]'), '[{"a":1}] ["mysql","--token","(hidden)"] | '],
    [form('"tokens": ["x9", 471188]'), '"tokens": ["(hidden)", "(hidden)"] | '],
    [{ title: 'password: x9', statusText: 'token=y8' }, 'password: (hidden)'],
  ];
  for (const [parts, want, gone] of cases) {
    const text = shown(parts);
    assert.ok(text.includes(want), `${want} is not in\n${text}`);
    assert.doesNotMatch(text, /(?<!\w)(?:x9|y8|z7)(?!\w)/, JSON.stringify(parts));
    if (gone) assert.ok(!text.includes(gone.slice(-10)), text);
  }
});

test('a HAR hides a value that is encoded, once or more, with a secret in what it says; one with none in it stays', () => {
  const [enc, FORM] = [encodeURIComponent, 'application/x-www-form-urlencoded'];
  const query = (value) => ({ url: `https://id.example.com/authorize?to=${value}&page=2` });
  const header = (value) => ({ headers: [{ name: 'Location', value }] });
  const back = 'https://shop.example.com/cb?session_token=x9';
  const secret = [
    [query(enc(back)), 'authorize?to=(hidden)&page=2'],
    [query(enc('{"password":"x9"}')), 'authorize?to=(hidden)&page=2'],
    [query(enc('https://ada:x9@h.example.com')), 'authorize?to=(hidden)&page=2'],
    [query(enc(enc(enc(back)))), 'authorize?to=(hidden)&page=2'],
    [query(enc(`https://a.example.com/x?to=${enc(back)}`)), 'authorize?to=(hidden)&page=2'],
    // With a ? of its own, not encoded.
    [query(`${enc('https://shop.example.com/cb')}?${enc('session_token=x9')}`), 'authorize?to=(hidden)&page=2'],
    // Not all of it can be read.
    [query(`${enc(back)}%zz%FF%E2%28`), 'authorize?to=(hidden)&page=2'],
    [query(`%FF${enc('/cb?a.cookie=x9')}`), 'authorize?to=(hidden)&page=2'],
    [header(`/login?next=${enc('/cb?pwd=x9')}&b=c`), 'Location | /login?next=(hidden)&b=c'],
    [header(`https://a.example.com/login?next=${enc('/cb?pwd=x9')}#a=b`), 'Location | https://a.example.com/login?next=(hidden)#a=b'],
    [{ post: { mimeType: FORM, text: `a=b&next=${enc(enc(back))}` } }, 'a | b\nnext | (hidden)'],
    [{ post: { mimeType: FORM, params: [{ name: 'next', value: enc(back) }, { name: 'a', value: 'b' }] } }, 'next | (hidden)\na | b'],
  ];
  const words = (node) => (typeof node === 'string' ? node : Array.isArray(node) ? node.map(words).join('') : words(node.value ?? node.children ?? ''));
  const shown = (parts) => har(parts).blocks.map((b) => (b.type === 'table' ? b.rows.map((row) => row.map(words).join(' | ')).join('\n') : b.type === 'api-endpoint' ? b.path : words(b.content ?? b.value))).join('\n');
  for (const [parts, want] of secret) {
    const text = shown(parts);
    assert.ok(text.includes(want), `${want} is not in\n${text}`);
    assert.ok(!text.includes('x9'), text);
  }
  for (const value of [enc('https://shop.example.com/list?page=2'), enc(enc('https://shop.example.com/list?page=2&sort=a')), enc('{"page":2,"sort":"a"}'), '100%25%20off', '50%', '%zz%FF', 'a%20b+c', enc('max_tokens=20')]) {
    assert.ok(shown(query(value)).includes(`authorize?to=${value}&page=2`), value);
    assert.ok(shown(header(`/a?to=${value}`)).includes(`/a?to=${value}`), value);
  }
});

test('in HTML and XML, the value of a field is hidden wherever its name stands in the tag, and an ordinary page stays as it is', () => {
  const cases = [
    ['<input name="password" type="password" value="x9">', '<input name="password" type="password" value="#">'],
    ['<input name="api_key" id="a" class="b c" value="x9" readonly>', '<input name="api_key" id="a" class="b c" value="#" readonly>'],
    ["<input value='x9' type=hidden name='client_secret'>", "<input value='#' type=hidden name='client_secret'>"],
    ['<input type="hidden" id="token" value=x9 />', '<input type="hidden" id="token" value=# />'],
    ['<INPUT\n  NAME="__RequestVerificationToken"\n  TYPE="hidden"\n  VALUE="x9"\n/>', '<INPUT\n  NAME="__RequestVerificationToken"\n  TYPE="hidden"\n  VALUE="#"\n/>'],
    ['<input type="password" name="a" value="x9">', '<input type="password" name="a" value="#">'],
    ['<meta name="csrf-token" content="x9"><meta content="y8" name="api-key"/>', '<meta name="csrf-token" content="#"><meta content="#" name="api-key"/>'],
    ['<property name="password" type="s" value="x9"/><property name="port" type="s" value="80"/>', '<property name="password" type="s" value="#"/><property name="port" type="s" value="80"/>'],
    ['<add key="DbPassword" lockItem="true" value="x9"/>', '<add key="DbPassword" lockItem="true" value="#"/>'],
    ['<input name="password" title="a > b" value="x9">', '<input name="password" title="a > b" value="#">'],
    ['<button class="a" name="token" value="x9">Delete it</button>', '<button class="a" name="token" value="#">Delete it</button>'],
    // The text of an element with such a name
    ['<textarea name="client_secret" rows="2">x9\ny8</textarea>', '<textarea name="client_secret" rows="2">#</textarea>'],
    ['<entry key="token">x9</entry><entry name="port">80</entry>', '<entry key="token">#</entry><entry name="port">80</entry>'],
    ['<property name="password"> x9 </property><string name="api_key">y8</string>', '<property name="password"> # </property><string name="api_key">#</string>'],
    // Never closed: to the end of the line or the tag.
    ['<input name="password" type="text" value="x9\n<p>a</p>', '<input name="password" type="text" value="#\n<p>a</p>'],
    ['<input name="password" type="text" value="x9', '<input name="password" type="text" value="#'],
  ];
  for (const id of ['http', 'har']) for (const type of ['text/html', 'application/xml']) for (const [body, want] of cases) assert.equal(BODY[id](type, body).replace(/\(hidden\)|hidden(?=["'\s\n<]|$)/g, (m, at, all) => (/type=["']?$/i.test(all.slice(0, at)) ? m : '#')), want, `${id} ${type} ${body}`);
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="keywords" content="shoes, maps"><meta name="author" content="Ada Berg">
<meta property="og:title" content="Shop"><meta name="theme-color" content="#ffffff"><link rel="stylesheet" href="/a.css?v=3"><title>Sign in</title></head>
<body><h2 id="authentication">Sign in</h2><a name="tokens">About tokens</a><a id="password-help" href="/help">Forgot it?</a><form action="/login" method="post">
<input id="user" name="user" value="ada"><input id="password" name="password" type="password" value="" placeholder="At least eight signs" autocomplete="current-password">
<input type="checkbox" name="show_password" value="1"><input type="radio" name="auth" value="google"><input type="submit" name="reset_password" value="Send a new one"><button name="login_token" value="mail">Send a link</button>
<select name="session"><option value="morning">Morning</option></select><progress id="p" value="3" max="9"></progress></form><script>if (a<b && c>d) { x = "<b>" }</script></body></html>`;
  assert.equal(BODY.har('text/html', page), page);
  assert.equal(BODY.http('text/html', page), page);
});

test('an encoded value is hidden where a ? of its own or a quote in the name parts it from its field', () => {
  const addresses = [
    ['https://app.example.com/#next=/cb?token%3Dx9y8z7w6', 'https://app.example.com/#next='],
    ['https://a.example.com/#redirect_uri=https://g.example.com/cb?token%3Dx9y8z7w6&state=1', 'https://a.example.com/#redirect_uri='],
    ['https://a.example.com/#/login;next=/cb?token%3Dx9y8z7w6', 'https://a.example.com/#/login;next='],
    ["https://a.example.com/x?q='a'&'next=https%3A%2F%2Fh%2Fcb%3Ftoken%3Dx9y8z7w6'", "https://a.example.com/x?q='a'&'next="],
    ["https://a.example.com/Items('a',next=https%3A%2F%2Fh%2Fcb%3Ftoken%3Dx9y8z7w6)?b=1", "https://a.example.com/Items('a',next="],
  ];
  const shown = addresses.flatMap(([url, before]) =>
    [har({ url }), har({ headers: [{ name: 'Location', value: url }] }), read('http', 'a.http', `GET ${url}\n`)].flatMap((doc) => {
      const text = JSON.stringify(doc);
      // What stands before it stays, and so does a form of the same with nothing secret in it.
      assert.ok(text.includes(before.split(/[?#(;]/)[0]), text);
      return /x9y8z7w6/.test(text) ? [url] : [];
    }),
  );
  assert.deepEqual([...new Set(shown)], []);
  const plain = 'https://app.example.com/#next=/cb?page%3D2';
  assert.ok(JSON.stringify(har({ url: plain })).includes(plain));
});

test('the same value under two names in an address goes by each name, in any order and in the next address too', () => {
  const [code, back] = ['a%20b7c8d9', encodeURIComponent('/cb?token=x9y8z7w6')];
  const shown = (url) => put(url, addressPlaces(url)).out;
  for (let i = 0; i < 2; i++) {
    // Nothing secret in the value: hidden under the name that tells, and only there.
    assert.equal(shown(`https://h/x?page=${code}&pwd=${code}&page=${code}`), `https://h/x?page=${code}&pwd=(hidden)&page=${code}`);
    assert.equal(shown(`https://h/x?pwd=${code}&page=${code}`), `https://h/x?pwd=(hidden)&page=${code}`);
    assert.equal(shown(`https://h/x?page=${code}`), `https://h/x?page=${code}`);
    // A secret in it: hidden under both.
    assert.equal(shown(`https://h/x?page=${back}&pwd=${back}&page=${code}`), `https://h/x?page=(hidden)&pwd=(hidden)&page=${code}`);
  }
});

test('one tag with any number of names and values is read in time, and only the first of each counts', () => {
  const cpu = (body) => {
    const from = process.cpuUsage();
    BODY.http('text/html', body);
    const { user, system } = process.cpuUsage(from);
    return (user + system) / 1000;
  };
  for (const pair of ['name=pw value=no ', 'value=x name=token content=y id=pwd key=pin_token type=password ', 'type=password ', 'value=a ']) {
    const tag = (n) => `<input name=token ${pair.repeat(n / pair.length)}>`;
    cpu(tag(5000));
    // Small ones first: a square at 2 MB takes hours.
    const [small, large] = [Math.min(cpu(tag(7500)), cpu(tag(7500))), cpu(tag(60_000))];
    assert.ok(large < 30 * Math.max(small, 5), `${pair}: ${small} ms, and ${large} ms for eight times as much`);
    // As long as a whole file, in a page and in a text of JSON: read to its end, and no stack runs out.
    underBudget(LIMIT, () => BODY.http('text/html', tag(2_000_000)));
    underBudget(LIMIT, () => BODY.har(JSON_TYPE, JSON.stringify({ a: tag(1_900_000) })));
  }
  assert.equal(BODY.har('text/html', '<input name="token" name="page" value="x9" id="a" id="b">'), '<input name="token" name="page" value="(hidden)" id="a" id="b">');
  assert.equal(BODY.har('text/html', '<input name="page" name="token" type="text" value="2">'), '<input name="page" name="token" type="text" value="2">');
});

test('a tag with a hundred and sixty thousand names is read, in a page and in a text of JSON', () => {
  const tag = `<x ${'name="token" '.repeat(160_000)}value="x9">`;
  assert.ok(BODY.http('text/html', tag).endsWith(' value="hidden">'));
  assert.ok(BODY.http(JSON_TYPE, JSON.stringify({ a: tag })).endsWith(' value=\\"(hidden)\\">"}'));
});

test('a first field that is encoded is hidden wherever it stands, and a tag in a field', () => {
  const enc = encodeURIComponent;
  const [back, page] = [enc('https://b.example.com/cb?access_token=x9'), enc('https://b.example.com/list?page=2')];
  const tag = '<input name="password" type="password" value="x9">';
  const FORM = 'application/x-www-form-urlencoded';
  const post = (mimeType, more) => shownIn(har({ post: { mimeType, ...more } }));
  // [what is shown, for the address it is given; what must be in it, # for the mark]
  const cases = [
    [(to) => post('text/plain;charset=UTF-8', { text: `next=${to}&a=b` }), 'next=#&a=b'],
    [(to) => post('', { text: `next=${to}` }), 'next=#'],
    [(to) => BODY.har(JSON_TYPE, JSON.stringify({ body: `next=${to}&a=b` })), '{"body":"next=#&a=b"}'],
    [(to) => shownIn(har({ headers: [{ name: 'X-State', value: `a=b; next=${to}` }] })), 'a=b; next=#'],
    [(to) => BODY.har('text/html', `<script>go("next=${to}")</script>`), 'go("next=#")'],
    [(to) => BODY.har('text/html', `<script>go('next=${to}', 1)</script>`), "go('next=#', 1)"],
    [(to) => BODY.http('text/plain', `next=${to}&a=b`), 'next=#&a=b'],
    [(to) => BODY.http('text/plain', `see this: next=${to}\na=b`), 'see this: next=#\na=b'],
  ];
  for (const [show, want] of cases) {
    const text = show(back).replace(/\(hidden\)|hidden/g, '#');
    assert.ok(text.includes(want), `${want} is not in\n${text}`);
    assert.ok(show(page).includes(want.replace('#', page)), show(page));
  }
  for (const text of [
    post(FORM, { text: `html=${enc(tag)}&a=b` }),
    post('multipart/form-data', { params: [{ name: 'html', value: tag }, { name: 'a', value: 'b' }] }),
    shownIn(har({ url: `https://a.example.com/x?html=${enc(tag)}&a=b` })),
    BODY.http(FORM, `html=${enc(tag)}&a=b`),
  ]) {
    assert.doesNotMatch(text, /x9/);
    assert.match(text, /hidden/);
  }
  const plain = '<input name="user" type="text" value="ada">';
  assert.ok(post('multipart/form-data', { params: [{ name: 'html', value: plain }] }).includes(`html | ${plain}`));
  assert.equal(BODY.http(FORM, `html=${enc(plain)}&a=b`), `html=${enc(plain)}&a=b`);
});

test('an encoded value and a tag inside a text are read the same, and JSON stays JSON', () => {
  const enc = encodeURIComponent;
  const back = enc('https://shop.example.com/cb?session_token=x9');
  const json = [
    [{ next: `https://id.example.com/authorize?redirect_uri=${back}&page=2`, n: 1 }, { next: 'https://id.example.com/authorize?redirect_uri=#&page=2', n: 1 }],
    [{ next: `/authorize?page=2#to=${enc(enc(back))}` }, { next: '/authorize?page=2#to=#' }],
    [{ url: back, data: enc('{"password":"x9"}'), to: enc('https://ada:x9@h.example.com') }, { url: '#', data: '#', to: '#' }],
    [{ url: 'https://ada:x9@h.example.com/a%20b' }, { url: 'https://ada:#@h.example.com/a%20b' }],
    [{ say: `Go to https://id.example.com/a?to=${back} and "wait"\n` }, { say: 'Go to https://id.example.com/a?to=# and "wait"\n' }],
    [{ html: '<input name="password" type="password" value="x9">\n<p class="a">Hello</p>', n: [1] }, { html: '<input name="password" type="password" value="#">\n<p class="a">Hello</p>', n: [1] }],
    [{ html: "<meta name='csrf-token' id='a' content='x9'><entry key=\"token\">y8</entry>" }, { html: "<meta name='csrf-token' id='a' content='#'><entry key=\"token\">#</entry>" }],
    [{ body: JSON.stringify({ html: '<input name="api_key" id="a" value="x9">', next: `/a?to=${back}` }) }, { body: JSON.stringify({ html: '<input name="api_key" id="a" value="#">', next: '/a?to=#' }) }],
  ];
  for (const id of ['http', 'har']) for (const type of [JSON_TYPE, 'text/plain']) for (const [body, want] of json) {
    for (const write of [JSON.stringify, (one) => JSON.stringify(one, null, 2), (one) => JSON.stringify(one).replaceAll('/', '\\/').replaceAll('&', '\\u0026').replaceAll('<', '\\u003c')]) {
      assert.deepEqual(JSON.parse(BODY[id](type, write(body)).replace(/\(hidden\)/g, '#')), want, `${id} ${type} ${write(body)}`);
    }
  }
  for (const id of ['http', 'har']) {
    for (const body of [
      JSON.stringify({ next: `https://id.example.com/authorize?redirect_uri=${enc('https://shop.example.com/list?page=2')}`, off: '50%', a: 'a%20b', b: '100%25', c: '%zz%FF' }),
      JSON.stringify({ html: '<input id="password" name="password" type="password" value=""><b class="key">A < B</b><a id="tokens" href="/a%20b">x</a>' }),
    ]) assert.equal(BODY[id](JSON_TYPE, body), body);
    // In a text that is no JSON too, and in a page's links.
    assert.equal(BODY[id]('text/plain', `see https://h.example.com/a?to=${back}&page=2 first`).replace('(hidden)', '#'), 'see https://h.example.com/a?to=#&page=2 first');
    assert.equal(BODY[id]('text/html', `<a href="/a?b=c&amp;to=${back}">x</a>`).replace('(hidden)', '#'), '<a href="/a?b=c&amp;to=#">x</a>');
  }
});

test('in the part of a body a HAR shows, a secret is hidden by what stands after the cut too', () => {
  const long = (n) => 'p '.repeat(n / 2);
  const shown = (text) => BODY.har(JSON_TYPE, text);
  assert.ok(shown(`{"value":"x9","a":"${long(6000)}","name":"db_password"}`).startsWith('{"value":"(hidden)","a":"p p'));
  // An object under a secret's name with no end near: main hides what it knows, and all in this one goes.
  const group = shown(`{"a":"${long(3900)}","pwd":"y8","credentials":{"id":"x9","z":"${long(90_000)}`);
  assert.doesNotMatch(group, /x9|y8/);
  const Kq = 'Kq7Vx2Rn9Lm4Tz8Wb3Pd6Hs';
  let cut = 0;
  for (const form of [(x) => `https://ada:${x}@h.example.com/x`, (x) => `DB_PASS=${x} x`, (x) => `mysql -p${x} x`, (x) => `{"pwd":"${x}"}`, (x) => `{"value":"${x}","key":"DB_PWD"}`]) {
    for (let at = 4096 - 60; at <= 4097; at++) {
      const all = BODY.har('text/plain', `${'a'.repeat(at)} ${form(Kq)}`);
      assert.ok(!all.includes(Kq.slice(0, 2)), `${at} ${form('…')}: ${all.slice(-80)}`);
      if (all.length < at + 60) cut++;
    }
  }
  assert.ok(cut > 200, `${cut}`);
});

test('a text passed over for having nothing that tells has nothing in it', () => {
  const make = maker(5);
  const parts = ['token', 'pass', 'x9y8', '-', '=', ':', '@', '//', '?', ' ', '"', 'AKIA', 'eyJ', '.', '$', '{', '}', '(', 'a', 'B7', '12345678', 'user', '/p', 'fetch', 'name', 'value', '<', '>', 'aZ3kQ9mB7x', 'sk', 'SG', 'sk-', 'AIza', 'glrt-', ':AA', '1-1-1-1-1-1-1-1-'];
  for (let i = 0; i < 60_000; i++) {
    let text = '';
    for (let n = 1 + make.next() * 9; n > 0; n--) text += make.pick(parts);
    assert.deepEqual(textIn(text), textPlaces(text), text);
    if (!textIn(text).length) assert.deepEqual(knownKeySpans(text), [], text);
  }
});

test('two million characters of the worst kinds of body are read in time', () => {
  const pieces = ['{"token":{', '"token":["a",', '{"key":"db_password","value":"a"},', '"a=b",', '["a",', '[', '{"a":1},', '\\"token\\":', "'", "\\'", '"password":"', '"password: ', '- x\n', 'tokens:\n- a1\n', 'password: |\n', 'tokens: [a,', '{{', '"a"   ', 'https://a:b@h ', 'a=b&', 'token=a&'];
  for (const piece of pieces) for (const [open, type] of [['', 'application/yaml'], ['{"a":', JSON_TYPE], ['a=b\n', 'application/x-www-form-urlencoded']]) underBudget(LIMIT, () => BODY.http(type, open + piece.repeat(2_000_000 / piece.length)));
  // Many short texts, each of them nearly JSON or an address, in JSON that is whole.
  const tags = ['<', '<a ', '<a b="', "<a b='c\" ", '<a name="token" ', '<input name="token" type="b" value="a">', '<input name="token" value="a', '<b key="token">', '<b key=token>a', 'a="b" ', 'a = ', '<a\n', '="', '/ '];
  for (const tag of tags) for (const open of ['', '<input name="token" ', '<b key="token">']) underBudget(LIMIT, () => BODY.http('text/html', open + tag.repeat(2_000_000 / tag.length)));
  // The same in the texts of JSON: one long, and many short.
  for (const one of ['?a=%25252Fa ', '?a=%7B%22a%22%3A1%7D&', '%FF%zz', '%20', '<input name=\\"token\\" type=\\"b\\" value=\\"a\\">', '<b key=token>a', '<a b=']) {
    underBudget(LIMIT, () => BODY.http(JSON_TYPE, `{"a":"${one.repeat(2_000_000 / one.length)} "}`));
    underBudget(LIMIT, () => BODY.http(JSON_TYPE, `["a"${`,"${one}"`.repeat(2_000_000 / (one.length + 3))}]`));
  }
  const short = ['"[/?pw=a]"', '"[1/?pw=a]"', '"[//a:b@c]"', '"[\\"pw=a\\"1]"', '"{\\"pw\\":a}"', '"--token="', '1'];
  for (const one of short) for (const type of [JSON_TYPE, 'application/x-www-form-urlencoded']) underBudget(LIMIT, () => BODY.http(type, `{"b":{{a}},"token":[${`${one},`.repeat(2_000_000 / (one.length + 1))}1]}`));
  // In YAML, many values beside or below one long name: it is read once for them all.
  const name = `token${'Aa'.repeat(37)}`;
  const list = `${name}: [${'1,'.repeat(2000)}1]\n`;
  for (const body of [list.repeat(2_000_000 / list.length), `${name}:\n${'- 1\n'.repeat(500_000)}`]) underBudget(LIMIT, () => BODY.http('application/yaml', body));
});

test('two million characters of a HAR in many small parts are read in time', () => {
  const many = (piece, to) => har(to(Array.from({ length: 2_000_000 / (JSON.stringify(piece).length + 1) }, () => piece)));
  const pair = (name, value) => many({ name, value }, (headers) => ({ headers }));
  underBudget(LIMIT, () => pair('a', '-p x@'));
  underBudget(LIMIT, () => pair('token', 'https://a:b@h?c=d'));
  // Encoded values, short ones and one long.
  for (const value of ['%25252Fa', '%2F%3Fpage%3D2', '%7B%22a%22%3A1%7D', '%FF%zz', '%FF', '%']) {
    underBudget(LIMIT, () => har({ url: `https://h/?${`a=${value}&`.repeat(2_000_000 / (value.length + 3))}` }));
    underBudget(LIMIT, () => har({ url: `https://h/?a=${value.repeat(2_000_000 / value.length)}` }));
    underBudget(LIMIT, () => many({ name: 'a', value }, (params) => ({ post: { mimeType: 'application/x-www-form-urlencoded', params } })));
  }
  for (const piece of ['&a=%2520-p%zz', '&b=%2526-p=', '&a=%252520-p%']) for (const [id, file] of [['har', (url) => harFile({ url })], ['http', (url) => `GET ${url}\n`]]) {
    const text = file(`https://h/x?${piece.repeat(1_990_000 / piece.length)}`);
    underBudget(ADDRESS_LIMIT, () => read(id, `a.${id}`, text));
  }
  underBudget(LIMIT, () => many({ name: '{"token":{', value: 'a' }, (params) => ({ post: { mimeType: 'application/x-www-form-urlencoded', params } })));
});
