// The secrets guard: every import format portable-doc registers is run over its fixture in fixtures/import-secrets/,
// where tokens, passwords, API keys, auth headers, cookies, DSN credentials and secret-named variables, parameters and
// fields are planted (planted.mjs) in each place the format can carry one. A planted value found in the import's doc
// or notices, as written or URL-encoded, is a leak; so is a key or token redact finds there (redactDoc, the one
// redaction path). A format is found from the registry (import-formats.js), so a new one is in this test the day its
// file lands: it brings a fixture, or a line in as-written.json saying it keeps text as written and hides nothing.
// A leak already known waits in KNOWN_LEAKS, naming the task that fixes it, held to still leak; the fix takes its line out.
// Not covered: DokuWiki pages, read by a branch of commands/import.js with no row in the registry (words only).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { redactDoc } from '../packages/cli/commands/redact.js';
import { INPUT_FORMATS } from '../packages/cli/import-formats.js';
import { PLANTED, plant } from './fixtures/import-secrets/planted.mjs';

const dir = fileURLToPath(new URL('./fixtures/import-secrets/', import.meta.url));
const AS_WRITTEN = JSON.parse(fs.readFileSync(path.join(dir, 'as-written.json'), 'utf8'));
const FIXTURES = fs.readdirSync(dir).filter((f) => !f.startsWith('.') && f !== 'planted.mjs' && f !== 'as-written.json').sort();

// The leaks known today, by fixture and then planted secret: the task or reason each waits on. Each is held to
// still leak: once its fix lands, the test fails until its line is taken out here (a stale entry would otherwise
// let the leak come back unnoticed), and from then on the planted secret must stay hidden.
const KNOWN_LEAKS = {
  'makefile.mk': { 'dsn-password': 'a DSN keeps its password; found by this guard, no task yet' },
  'makefile-just.just': { 'dsn-password': 'a DSN keeps its password; found by this guard, no task yet' },
  'dotenv.env.example': {
    jwt: 'a JWT under a name with no KEY, TOKEN or SECRET is kept; found by this guard, no task yet',
    cookie: 'a cookie value under a name with no KEY, TOKEN or SECRET is kept; found by this guard, no task yet',
    'dsn-password': 'a DSN keeps its password; found by this guard, no task yet',
  },
  'dockerfile.Dockerfile': { 'dsn-password': 'a DSN keeps its password; found by this guard, no task yet' },
  'postman.postman_collection.json': {
    'raw-body-password': 'a raw body with no language keeps its JSON password (task-9243dd2ec71568f1)',
    'response-password': 'a saved response labelled text keeps its JSON password (task-9243dd2ec71568f1)',
    'variable-url-password': "a variable's URL keeps its password (task-9243dd2ec71568f1)",
  },
  'csproj.csproj': { 'dsn-password': 'a connection string keeps its Password=; found by this guard, no task yet' },
  'gomod.mod': { password: 'a replace address keeps its user:password; found by this guard, no task yet' },
  'bruno.bru': { 'client-secret': 'a secret JSON body field is kept; found by this guard, no task yet' },
  'caddyfile.caddyfile': { 'dsn-password': 'a reverse_proxy address keeps its password; found by this guard, no task yet' },
  'insomnia.json': { 'dsn-password': 'an environment DSN keeps its password; found by this guard, no task yet' },
  'crontab.crontab': {
    'dsn-password': 'a DSN in the Environment table keeps its password; found by this guard, no task yet',
  },
  'nginx.nginx': {
    'api-key': 'an X-Api-Key header value is kept; found by this guard, no task yet',
    'dsn-password': 'a proxy_pass address keeps its password; found by this guard, no task yet',
  },
  'systemd.service': {
    cookie: 'a cookie value under a name with no KEY, TOKEN or SECRET is kept; found by this guard, no task yet',
    'query-token': 'an Exec line keeps a --token argument; found by this guard, no task yet',
  },
};

const ids = new Set(INPUT_FORMATS.map((row) => row.id));
/** The format id a fixture is for: the longest registered id its name starts with, then . or - (har.har, makefile-just.just, chat-export.json); else its name up to the first . */
const idOf = (file) => [...ids].filter((id) => file.startsWith(`${id}.`) || file.startsWith(`${id}-`)).sort((a, b) => b.length - a.length)[0] ?? file.split('.')[0];
// The planted secrets shaped as redact's patterns find them: a known leak of one of these also turns the redact check red.
const REDACT_SHAPED = new Set(['github-token', 'aws-key', 'api-key', 'jwt']);

test('every registered import format has a secrets fixture or says it keeps text as written, and nothing else is listed', () => {
  const fixed = new Set(FIXTURES.map(idOf));
  const missing = INPUT_FORMATS.filter((row) => !fixed.has(row.id) && !Object.hasOwn(AS_WRITTEN, row.id)).map((row) => row.id);
  const fix = (id) =>
    `Fix: the import format "${id}" has no secrets fixture. Add scripts/fixtures/import-secrets/${id}.<its ending> (or ${id}-<variant>.<its ending>) that writes @@name@@ (a name from scripts/fixtures/import-secrets/planted.mjs) in each place the format can carry a secret, and mark any leak it shows in KNOWN_LEAKS in scripts/import-secrets.test.mjs; or, when the format has no place for a secret and promises to hide nothing, add "${id}": "<why>" to scripts/fixtures/import-secrets/as-written.json.`;
  assert.deepEqual(missing, [], missing.map(fix).join('\n'));
  const both = [...fixed].filter((id) => Object.hasOwn(AS_WRITTEN, id));
  assert.deepEqual(both, [], 'Fix: a format with a secrets fixture is not as-written; take it out of as-written.json');
  const stale = [...fixed, ...Object.keys(AS_WRITTEN)].filter((id) => !ids.has(id));
  assert.deepEqual(stale, [], 'Fix: these name no registered import format; rename or remove them');
  const knownStale = Object.keys(KNOWN_LEAKS).filter((f) => !FIXTURES.includes(f));
  assert.deepEqual(knownStale, [], 'Fix: KNOWN_LEAKS names a fixture that is gone');
  for (const row of INPUT_FORMATS) if (fixed.has(row.id)) assert.ok(row.read, `Fix: ${row.id} is read by Node from a file or folder; its secrets fixture needs a reader here first`);
});

for (const file of FIXTURES) {
  const row = INPUT_FORMATS.find((r) => r.id === idOf(file));
  if (!row?.read) continue;
  const text = plant(fs.readFileSync(path.join(dir, file), 'utf8'));
  const planted = Object.entries(PLANTED).filter(([, value]) => text.includes(value));
  const known = KNOWN_LEAKS[file] ?? {};
  let result;
  const out = () => (result ??= row.read(text, { name: file }));

  test(`${file}: the import reads it and plants at least one secret`, () => {
    assert.ok(planted.length > 0, `Fix: ${file} plants no secret; write @@name@@ where the format carries one`);
    assert.equal(out().failure, undefined, `Fix: ${file} does not import: ${JSON.stringify(out().failure)}`);
  });

  for (const [name, value] of planted) {
    const why = known[name];
    test(why ? `${file}: the planted ${name} still leaks, as KNOWN_LEAKS says (${why})` : `${file}: the planted ${name} is not in the import`, () => {
      const written = JSON.stringify({ doc: out().doc, notices: out().notices });
      const forms = [value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)];
      const leaks = forms.some((form) => written.includes(form));
      if (why) assert.ok(leaks, `Fix: ${row.id} no longer leaks this ${name}; take KNOWN_LEAKS['${file}']['${name}'] out of scripts/import-secrets.test.mjs, so the guard holds the fix`);
      else assert.ok(!leaks, `Fix: ${row.id} must hide this ${name} where ${file} plants it (show it as (hidden)), as its help promises`);
    });
  }

  const shaped = Object.keys(known).filter((name) => REDACT_SHAPED.has(name));
  test(shaped.length ? `${file}: redact still finds the known leaks of ${shaped.join(', ')}` : `${file}: redact finds no key or token in the import`, () => {
    const secrets = redactDoc(out().doc).findings.filter((f) => f.kind === 'secret');
    if (shaped.length) assert.notDeepEqual(secrets, [], `Fix: redact finds no key or token in ${row.id}'s import now; take the KNOWN_LEAKS['${file}'] lines for ${shaped.join(', ')} out of scripts/import-secrets.test.mjs`);
    else assert.deepEqual(secrets, [], `Fix: ${row.id} writes a key or token redact finds at these paths; hide it as the format hides its others`);
  });
}

test('the fixtures name each planted secret they mean to, and the known leaks name planted ones', () => {
  for (const [file, leaks] of Object.entries(KNOWN_LEAKS)) for (const name of Object.keys(leaks)) assert.ok(Object.hasOwn(PLANTED, name), `Fix: KNOWN_LEAKS[${file}] names ${name}, which planted.mjs does not plant`);
  for (const file of FIXTURES) assert.doesNotThrow(() => plant(fs.readFileSync(path.join(dir, file), 'utf8')), `Fix: ${file} names a secret planted.mjs does not plant`);
});
