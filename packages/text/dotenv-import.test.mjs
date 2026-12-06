// SPDX-License-Identifier: Apache-2.0
// fromDotenv reads a .env.example (dotenv-import.js): sections to headings, variables to tables of name, example
// value, required and description, secret-looking values hidden with one notice; a real .env refused; { } < > kept
// as text; and hostile files cut by the import's one work meter under 1 s.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { fileRow, formatOf } from '../cli/import-formats.js';
import { HIDDEN, NO_VARIABLES, REFUSED, SKIPPED, SYNTAX, fromDotenv } from './dotenv-import.js';
import { format } from './formats/dotenv.js';

// A heading as `# text`, a table as its rows with code as `code`, a paragraph as its words.
const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : n.value)).join('');
const short = (b) => (b.type === 'heading' ? `${'#'.repeat(b.level)} ${words(b.content)}` : b.type === 'table' ? [b.head, ...b.rows].map((r) => r.map(words).join(' | ')) : words(b.content));
const HEAD = 'Name | Example | Required | Description';
const read = (text, name = '.env.example') => {
  const { doc, notices } = fromDotenv(text, undefined, { name });
  assert.ok(validate(doc).ok);
  return { title: doc.title, blocks: doc.blocks.map(short), notices: notices.map((n) => [n.code, n.line]) };
};

test('a .env.example imports to a table per section, with secret-looking values hidden and one notice', () => {
  const { title, blocks, notices } = read(`# App settings
APP_NAME=Harbour
### Server ###
# The port to listen on.
# Any free port.
export PORT=8080 # in production 80
HOST='0.0.0.0'

################
### Database
# Where the database is (required).
DATABASE_URL="postgres://localhost/app?x=\\"y\\""
DB_POOL=
GREETING="Hello,
world"
### Payments
STRIPE_SECRET_KEY=sk_test_123
WEBHOOK_SIGNING=0123456789abcdef0123456789abcdef01234567
this line is no variable
`);
  assert.equal(title, '.env.example');
  assert.deepEqual(blocks, [
    '# Variables',
    [HEAD, '`APP_NAME` | `Harbour` | no | App settings'],
    '# Server',
    [HEAD, '`PORT` | `8080` | no | The port to listen on. Any free port. in production 80', '`HOST` | `0.0.0.0` | no | '],
    '# Database',
    [HEAD, '`DATABASE_URL` | `postgres://localhost/app?x="y"` | yes | Where the database is (required).', '`DB_POOL` |  | yes | ', '`GREETING` | `Hello,\\nworld` | no | '],
    '# Payments',
    [HEAD, '`STRIPE_SECRET_KEY` | (hidden) | no | ', '`WEBHOOK_SIGNING` | (hidden) | no | '],
  ]);
  assert.deepEqual(notices, [[HIDDEN, 1], [SKIPPED, 19]]);
  // .env.example, .env.sample and .env.template are read by --from dotenv; a name.env by its ending.
  assert.equal(fileRow('dotenv'), formatOf('config/app.env', format.sample));
  assert.equal(fileRow('dotenv').id, 'dotenv');
  const sample = format.read(format.sample, { name: '.env.sample' });
  assert.ok(validate(sample.doc).ok);
  assert.deepEqual(sample.doc.blocks.map(short).filter((b) => typeof b === 'string'), ['# Server', '# Payments']);
  assert.deepEqual(read('# only a note\n').notices, [[NO_VARIABLES, 1]]);
  assert.deepEqual(read("A='open\nB=2\n").notices, [[SYNTAX, 1]]);
});

test('a JWT or a cookie or session value is hidden whatever its name; plain and dotted values are kept', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl';
  const { blocks, notices } = read(`DATA_BLOB=${jwt}
PREFS=session=abc123
SID=abc
NEXTAUTH_URL=http://localhost:3000
UPSTREAM='Set-Cookie: id=a3fWa; Path=/; HttpOnly'
PAIRS=theme=dark; lang=en
APP_NAME=Harbour
VERSION=1.2
AUTHOR=Ada
LAYOUT=a=b
`);
  assert.deepEqual(blocks, [
    '# Variables',
    [
      HEAD,
      '`DATA_BLOB` | (hidden) | no | ',
      '`PREFS` | (hidden) | no | ',
      '`SID` | (hidden) | no | ',
      '`NEXTAUTH_URL` | (hidden) | no | ',
      '`UPSTREAM` | (hidden) | no | ',
      '`PAIRS` | (hidden) | no | ',
      '`APP_NAME` | `Harbour` | no | ',
      '`VERSION` | `1.2` | no | ',
      '`AUTHOR` | `Ada` | no | ',
      '`LAYOUT` | `a=b` | no | ',
    ],
  ]);
  assert.deepEqual(notices, [[HIDDEN, 1]]);
  const { notices: raw } = fromDotenv(`DATA_BLOB=${jwt}\nPREFS=session=abc123\n`, undefined, { name: '.env.example' });
  assert.match(raw[0].fix, /^2 values that look secret .*JWT.* are shown as \(hidden\)/);
  assert.doesNotMatch(JSON.stringify(raw), /abc123|eyJ/);
});

test('a real .env file is refused with a notice and nothing else', () => {
  for (const name of ['.env', 'app/.env', '.env.local', '.env.production']) {
    const { doc, notices } = fromDotenv('STRIPE_SECRET_KEY=sk_live_real\n', undefined, { name });
    assert.deepEqual(doc, { blocks: [] }, name);
    assert.deepEqual(notices.map((n) => n.code), [REFUSED], name);
    assert.doesNotMatch(JSON.stringify(notices), /sk_live_real/, name);
  }
  for (const name of ['.env.example', '.env.sample', '.env.template', 'app.env']) assert.equal(read('A=1\n', name).notices.length, 0, name);
});

test('{ } < > in names, values and comments stay text', () => {
  const { doc } = fromDotenv('### <b>{x}</b>\n# Use <script>alert(1)</script> {{ here }}\nHTML=<i>{v}</i>\n', undefined, { name: '.env.example' });
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.map(short), ['# <b>{x}</b>', [HEAD, '`HTML` | `<i>{v}</i>` | no | Use <script>alert(1)</script> {{ here }}']]);
  for (const b of doc.blocks) for (const n of JSON.stringify(b).match(/"type":"\w+"/g)) assert.ok(['"type":"text"', '"type":"code"', `"type":"${b.type}"`].includes(n), n);
});

test('100,000 variables, a 5 MB quoted value with no closing quote and 50,000 comment lines end with the budget notice, each under 1 s', () => {
  const CASES = {
    variables: `### Many\n${Array.from({ length: 100_000 }, (_, i) => `VAR_${i}=value${i}`).join('\n')}`,
    unclosed: `### Open\nA=1\nB="${'x'.repeat(5_000_000)}`,
    comments: `### Notes\nA=1\n${'# a comment line\n'.repeat(50_000)}B=2\n`,
  };
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromDotenv(text, { budget: 200_000 }, { name: '.env.example' }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this file was not read: the import's work budget ran out.", name);
    assert.ok(doc.blocks.some((b) => b.type === 'table'), `${name}: what was read before the cut is kept`);
  }
  // Under the default budget the 5 MB quote ends with a syntax notice, the comments as one description.
  assert.deepEqual(underBudget(1000, () => fromDotenv(CASES.unclosed)).notices.map((n) => n.code), [SYNTAX]);
  assert.deepEqual(underBudget(1000, () => fromDotenv(CASES.comments)).notices, []);
});
