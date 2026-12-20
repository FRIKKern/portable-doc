// The secrets guard: every import format portable-doc registers is run over its fixture in fixtures/import-secrets/,
// where tokens, passwords, API keys, auth headers, cookies, DSN credentials and secret-named variables, parameters and
// fields are planted (planted.mjs) in each place the format can carry one. A planted value found in the import's doc
// or notices, as written or URL-encoded, is a leak; so is a key or token redact finds there (redactDoc, the one
// redaction path). A format is found from the registry (import-formats.js), so a new one is in this test the day its
// file lands: it brings a fixture (listed with every @@name@@ occurrence sorted in REQUIRED_FIXTURES), or a line in as-written.json saying it keeps text as written and hides nothing.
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

// Exact occurrence-level manifest of every fixture under fixtures/import-secrets/ and every sorted @@name@@
// occurrence planted in it (preserving duplicates for repeated markers), independent of KNOWN_LEAKS. Checked
// bidirectionally against disk so hiding a fixture, dropping a manifest entry, adding an unlisted fixture, or
// removing/corrupting even one occurrence of a repeated @@name@@ marker fails loudly instead of shrinking coverage.
const REQUIRED_FIXTURES = {
  'brewfile.brewfile': ['password', 'tap-password'],
  'bruno.bru': ['api-key', 'aws-key', 'basic-auth', 'client-secret', 'cookie', 'jwt', 'password', 'query-token', 'query-token'],
  'caddyfile.caddyfile': ['api-key', 'cookie', 'dsn-password', 'github-token', 'jwt'],
  'composer.json': ['api-key', 'bare-jwt', 'dsn-password', 'flag-password', 'github-token', 'jwt', 'npm-token', 'password', 'quoted-secret'],
  'crontab.crontab': ['api-key', 'dsn-password', 'github-token', 'password'],
  'csproj.csproj': ['api-key', 'dsn-password', 'github-token', 'password'],
  'dockerfile.Dockerfile': ['api-key', 'aws-key', 'client-secret', 'dsn-password', 'github-token', 'password', 'quoted-secret'],
  'dotenv.env.example': ['api-key', 'aws-key', 'basic-auth', 'client-secret', 'cookie', 'dsn-password', 'flag-password', 'github-token', 'jwt', 'npm-token', 'password', 'raw-body-password', 'response-password', 'session-id'],
  'firebase.json': ['api-key', 'client-secret', 'cookie', 'dsn-password', 'flag-password', 'github-token', 'jwt', 'query-token'],
  'gemfile.gemfile': ['github-token', 'password'],
  'gomod.mod': ['api-key', 'aws-key', 'client-secret', 'github-token', 'npm-token', 'password', 'plain-password', 'query-token', 'raw-body-password', 'response-password', 'session-id', 'tap-password'],
  'har.har': ['api-key', 'api-key', 'aws-key', 'basic-auth', 'client-secret', 'cookie', 'cookie', 'github-token', 'jwt', 'jwt', 'password', 'password', 'plain-password', 'query-token', 'query-token', 'session-id', 'session-id'],
  'http.http': ['api-key', 'aws-key', 'basic-auth', 'client-secret', 'cookie', 'jwt', 'password', 'query-token'],
  'insomnia.json': ['api-key', 'aws-key', 'client-secret', 'cookie', 'dsn-password', 'github-token', 'jwt', 'password', 'query-token'],
  'makefile-just.just': ['api-key', 'dsn-password', 'jwt', 'password'],
  'makefile.mk': ['aws-key', 'client-secret', 'cookie', 'dsn-password', 'github-token', 'jwt', 'password', 'session-id'],
  'nginx.nginx': ['api-key', 'cookie', 'dsn-password', 'github-token', 'jwt', 'password'],
  'packagejson.json': ['api-key', 'bare-jwt', 'dsn-password', 'flag-password', 'github-token', 'jwt', 'npm-token', 'password', 'quoted-secret'],
  'podfile.podfile': ['api-key', 'client-secret', 'github-token', 'password', 'quoted-secret', 'tap-password'],
  'pom.pom': ['api-key', 'dsn-password', 'github-token', 'password'],
  'postman.postman_collection.json': ['api-key', 'aws-key', 'basic-auth', 'client-secret', 'cookie', 'jwt', 'query-token', 'query-token', 'raw-body-password', 'response-password', 'variable-url-password'],
  'pyrequirements.in': ['api-key', 'dsn-password', 'github-token', 'password'],
  'redirects.redirects': ['api-key', 'cookie', 'password'],
  'renovate.json': ['api-key', 'dsn-password', 'github-token', 'jwt', 'npm-token', 'password', 'tap-password'],
  'systemd-exec.service': ['api-key', 'api-key', 'api-key', 'aws-key', 'aws-key', 'basic-auth', 'basic-auth', 'client-secret', 'client-secret', 'client-secret', 'client-secret', 'client-secret', 'client-secret', 'cookie', 'cookie', 'cookie', 'dsn-password', 'dsn-password', 'flag-password', 'flag-password', 'github-token', 'github-token', 'github-token', 'jwt', 'jwt', 'jwt', 'npm-token', 'npm-token', 'password', 'password', 'password', 'password', 'plain-password', 'plain-password', 'plain-password', 'query-token', 'query-token', 'query-token', 'quoted-secret', 'quoted-secret', 'quoted-secret', 'raw-body-password', 'raw-body-password', 'raw-body-password', 'raw-body-password', 'response-password', 'response-password', 'response-password', 'session-id', 'session-id', 'session-id', 'tap-password', 'tap-password', 'tap-password', 'tap-password', 'variable-url-password', 'variable-url-password', 'variable-url-password'],
  'systemd.service': ['api-key', 'cookie', 'dsn-password', 'flag-password', 'github-token', 'npm-token', 'password', 'query-token', 'quoted-secret', 'session-id', 'tap-password'],
  'turbo.json': ['api-key', 'aws-key', 'dsn-password', 'github-token', 'jwt', 'npm-token', 'password', 'query-token'],
  'vercel.json': ['api-key', 'aws-key', 'bare-jwt', 'client-secret', 'cookie', 'dsn-password', 'flag-password', 'github-token', 'jwt', 'npm-token', 'password', 'query-token', 'session-id'],
};

// The leaks known today, by fixture and then planted secret: the task or reason each waits on. Each is held to
// still leak: once its fix lands, the test fails until its line is taken out here (a stale entry would otherwise
// let the leak come back unnoticed), and from then on the planted secret must stay hidden.
const KNOWN_LEAKS = {
  'bruno.bru': { 'client-secret': 'a secret JSON body field is kept; found by this guard, no task yet' },
  'caddyfile.caddyfile': { 'dsn-password': 'a reverse_proxy address keeps its password; found by this guard, no task yet' },
  'insomnia.json': { 'dsn-password': 'an environment DSN keeps its password; found by this guard, no task yet' },
};

const ids = new Set(INPUT_FORMATS.map((row) => row.id));
/** The format id a fixture is for: the longest registered id its name starts with, then . or - (har.har, makefile-just.just, chat-export.json); else its name up to the first . */
const idOf = (file) => [...ids].filter((id) => file.startsWith(`${id}.`) || file.startsWith(`${id}-`)).sort((a, b) => b.length - a.length)[0] ?? file.split('.')[0];
// The planted secrets shaped as redact's patterns find them: a known leak of one of these also turns the redact check red.
const REDACT_SHAPED = new Set(['github-token', 'aws-key', 'api-key', 'jwt']);
// Boundary-strict placeholder scanner: valid tokens are @@name@@ (names in PLANTED), with a single trailing @ allowed
// only as a URL/DSN credential-to-host separator (validated via WHATWG URL parsing, or bare user:@@name@@@host DSN)
// anchored to the enclosing token, and a single leading @ only inside URL userinfo holding @
// (scheme://[user[:pass]]@@@name@@@host). Any residual @@ after stripping valid tokens (@@client@secret@@,
// @@@password@@, @@password@@@x, @@client_secret@@, stray @@) fails loudly.
const TOKEN_BOUNDARY_RE = /[\s"'`<>]/;
const LEADING_ASSIGNMENT_RE = /^(?:(?:--?)?[A-Za-z0-9_.-]+=){1,2}/;
const GOPROXY_ASSIGN_RE = /(?:^|=)GOPROXY=$/;
const BARE_DSN_PREFIX_RE = /^[A-Za-z0-9._-]+:$/;
const URL_PASS_SLASH_PREFIX_RE = /^[a-z][a-z0-9+.-]*:\/\/[^\s/"'`?#@:[\]]+:\d*[^\d\s/"'`?#@[\]][^\s/"'`?#@[\]]*\/$/i;
const PLACEHOLDER_TOKEN_RE = /(@*)(@@([a-z-]+)@@)(@*)/g;
function isValidUrlOrDsnPlaceholder(raw, full, lead, trail, offset) {
  if (trail !== '@' || (lead !== '' && lead !== '@')) return false;
  let tokStart = offset;
  while (tokStart > 0 && !TOKEN_BOUNDARY_RE.test(raw[tokStart - 1])) tokStart--;
  let tokEnd = offset + full.length;
  while (tokEnd < raw.length && !TOKEN_BOUNDARY_RE.test(raw[tokEnd])) tokEnd++;
  let wholeTok = raw.slice(tokStart, tokEnd);
  if (wholeTok.endsWith(';') && offset + full.length <= tokEnd - 1) wholeTok = wholeTok.slice(0, -1);
  const assignMatch = wholeTok.match(LEADING_ASSIGNMENT_RE);
  const prefix = wholeTok.slice(0, offset - tokStart);
  const after = wholeTok.slice(offset - tokStart + full.length);
  if (
    lead === '' &&
    !assignMatch &&
    (tokStart === 0 || /\s/.test(raw[tokStart - 1])) &&
    BARE_DSN_PREFIX_RE.test(prefix) &&
    /^[A-Za-z0-9]/.test(after)
  ) {
    return true;
  }
  const assignLen = assignMatch ? assignMatch[0].length : 0;
  let relOff = offset - tokStart - assignLen;
  if (relOff < 0) return false;
  const val = wholeTok.slice(assignLen);
  let segment = val;
  if (assignMatch && GOPROXY_ASSIGN_RE.test(assignMatch[0])) {
    let segStart = relOff;
    while (segStart > 0 && val[segStart - 1] !== ',' && val[segStart - 1] !== '|') segStart--;
    let segEnd = relOff + full.length;
    while (segEnd < val.length && val[segEnd] !== ',' && val[segEnd] !== '|') segEnd++;
    segment = val.slice(segStart, segEnd);
    relOff -= segStart;
  }
  if (/^jdbc:/i.test(segment) && relOff >= 5) {
    segment = segment.slice(5);
    relOff -= 5;
  }
  let segPrefix = segment.slice(0, relOff);
  const segSuffix = segment.slice(relOff + full.length);
  if (/[[\]]/.test(segPrefix)) return false;
  if (URL_PASS_SLASH_PREFIX_RE.test(segPrefix)) {
    segPrefix = `${segPrefix.slice(0, -1)}%2F`;
  }
  let marker = '__PD_MARKER__';
  while (segment.includes(marker)) marker = `${marker}_`;
  const want = `${lead === '@' ? '%40' : ''}${marker}`;
  let u;
  try {
    u = new URL(`${segPrefix}${want}@${segSuffix}`);
  } catch {
    return false;
  }
  return u.hostname !== '' && (u.password.endsWith(want) || (u.password === '' && u.username.endsWith(want)));
}
function scanPlaceholders(raw) {
  const markers = [];
  const residual = raw.replace(PLACEHOLDER_TOKEN_RE, (full, lead, _token, name, trail, offset) => {
    if ((lead !== '' || trail !== '') && !isValidUrlOrDsnPlaceholder(raw, full, lead, trail, offset)) return full;
    markers.push(name);
    return `${lead}X${trail}`;
  });
  markers.sort();
  const badNames = markers.filter((name) => !Object.hasOwn(PLANTED, name));
  const idx = residual.indexOf('@@');
  const malformed =
    idx === -1 ? null : residual.slice(Math.max(0, idx - 12), Math.min(residual.length, idx + 28)).replace(/\s+/g, ' ').trim();
  return { markers, badNames, malformed };
}

test('every registered import format has a secrets fixture or says it keeps text as written, and nothing else is listed', () => {
  const fixed = new Set(FIXTURES.map(idOf));
  const missing = INPUT_FORMATS.filter((row) => !fixed.has(row.id) && !Object.hasOwn(AS_WRITTEN, row.id)).map((row) => row.id);
  const fix = (id) =>
    `Fix: the import format "${id}" has no secrets fixture. Add scripts/fixtures/import-secrets/${id}.<its ending> (or ${id}-<variant>.<its ending>) that writes @@name@@ (a name from scripts/fixtures/import-secrets/planted.mjs) in each place the format can carry a secret, list it with its sorted marker names in REQUIRED_FIXTURES in scripts/import-secrets.test.mjs, and mark any leak it shows in KNOWN_LEAKS; or, when the format has no place for a secret and promises to hide nothing, add "${id}": "<why>" to scripts/fixtures/import-secrets/as-written.json.`;
  assert.deepEqual(missing, [], missing.map(fix).join('\n'));
  const both = [...fixed].filter((id) => Object.hasOwn(AS_WRITTEN, id));
  assert.deepEqual(both, [], 'Fix: a format with a secrets fixture is not as-written; take it out of as-written.json');
  const stale = [...fixed, ...Object.keys(AS_WRITTEN)].filter((id) => !ids.has(id));
  assert.deepEqual(stale, [], 'Fix: these name no registered import format; rename or remove them');
  const knownStale = Object.keys(KNOWN_LEAKS).filter((f) => !FIXTURES.includes(f));
  assert.deepEqual(knownStale, [], 'Fix: KNOWN_LEAKS names a fixture that is gone');
  const requiredFiles = Object.keys(REQUIRED_FIXTURES).sort();
  assert.ok(requiredFiles.length > 0, 'Fix: REQUIRED_FIXTURES must list every secrets fixture in scripts/fixtures/import-secrets/');
  assert.deepEqual(
    FIXTURES,
    requiredFiles,
    'Fix: scripts/fixtures/import-secrets/ and REQUIRED_FIXTURES must match exactly; restore any missing fixture or update REQUIRED_FIXTURES with its sorted @@name@@ markers',
  );
  for (const row of INPUT_FORMATS) if (fixed.has(row.id)) assert.ok(row.read, `Fix: ${row.id} is read by Node from a file or folder; its secrets fixture needs a reader here first`);
});

for (const file of FIXTURES) {
  const row = INPUT_FORMATS.find((r) => r.id === idOf(file));
  if (!row?.read) continue;
  const raw = fs.readFileSync(path.join(dir, file), 'utf8');
  const { markers: rawMarkers, badNames: badMarkers, malformed } = scanPlaceholders(raw);
  const text = plant(raw);
  const planted = Object.entries(PLANTED).filter(([, value]) => text.includes(value));
  const plantedNamesSorted = planted.map(([name]) => name).sort();
  const expectedMarkers = REQUIRED_FIXTURES[file] ?? [];
  const expectedUnique = [...new Set(expectedMarkers)].sort();
  const expectedCounts = new Map();
  for (const name of expectedMarkers) expectedCounts.set(name, (expectedCounts.get(name) ?? 0) + 1);
  const known = KNOWN_LEAKS[file] ?? {};
  let result;
  const out = () => (result ??= row.read(text, { name: file }));

  test(`${file}: the import reads it and plants every expected secret`, () => {
    assert.equal(
      malformed,
      null,
      `Fix: scripts/fixtures/import-secrets/${file} contains a malformed @@ placeholder near "${malformed}"; use @@name@@ with a name from scripts/fixtures/import-secrets/planted.mjs`,
    );
    assert.deepEqual(
      badMarkers,
      [],
      `Fix: scripts/fixtures/import-secrets/${file} contains unknown placeholder(s) (${badMarkers.map((n) => `@@${n}@@`).join(', ')}); use a name from scripts/fixtures/import-secrets/planted.mjs`,
    );
    assert.ok(expectedMarkers.length > 0, `Fix: REQUIRED_FIXTURES['${file}'] must list at least one expected @@name@@ marker`);
    assert.deepEqual(
      rawMarkers,
      expectedMarkers,
      `Fix: @@name@@ marker occurrences in scripts/fixtures/import-secrets/${file} differ from REQUIRED_FIXTURES['${file}']; restore any missing marker or update REQUIRED_FIXTURES['${file}']`,
    );
    assert.deepEqual(
      plantedNamesSorted,
      expectedUnique,
      `Fix: planted secrets in scripts/fixtures/import-secrets/${file} differ from REQUIRED_FIXTURES['${file}']; restore any missing marker or update REQUIRED_FIXTURES['${file}']`,
    );
    for (const [name, expectedCount] of expectedCounts) {
      const value = PLANTED[name];
      const actualCount = value ? text.split(value).length - 1 : 0;
      assert.ok(
        actualCount >= expectedCount,
        `Fix: scripts/fixtures/import-secrets/${file} planted ${actualCount} occurrence(s) of ${name}, expected at least ${expectedCount}; restore the missing @@${name}@@ marker or update REQUIRED_FIXTURES['${file}']`,
      );
    }
    assert.ok(planted.length > 0, `Fix: ${file} plants no secret; write @@name@@ where the format carries one`);
    assert.equal(out().failure, undefined, `Fix: ${file} does not import: ${JSON.stringify(out().failure)}`);
  });

  for (const [name, value] of planted) {
    const why = known[name];
    test(why ? `${file}: the planted ${name} still leaks, as KNOWN_LEAKS says (${why})` : `${file}: the planted ${name} is not in the import`, () => {
      const expectedCount = expectedCounts.get(name) ?? 1;
      const actualCount = text.split(value).length - 1;
      assert.ok(
        actualCount >= expectedCount,
        `Fix: scripts/fixtures/import-secrets/${file} planted ${actualCount} occurrence(s) of ${name}, expected at least ${expectedCount}; restore the missing @@${name}@@ marker or update REQUIRED_FIXTURES['${file}']`,
      );
      const written = JSON.stringify({ doc: out().doc, notices: out().notices });
      const forms = [value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)];
      const leaks = forms.some((form) => written.includes(form));
      if (why) {
        assert.ok(raw.includes(`@@${name}@@`), `Fix: KNOWN_LEAKS['${file}']['${name}'] expects @@${name}@@ in scripts/fixtures/import-secrets/${file}, but the marker is absent; restore @@${name}@@ or remove the KNOWN_LEAKS entry`);
        assert.ok(leaks, `Fix: ${row.id} no longer leaks this ${name}; take KNOWN_LEAKS['${file}']['${name}'] out of scripts/import-secrets.test.mjs, so the guard holds the fix`);
      } else {
        assert.ok(!leaks, `Fix: ${row.id} must hide this ${name} where ${file} plants it (show it as (hidden)), as its help promises`);
      }
    });
  }

  const plantedNames = new Set(plantedNamesSorted);
  const expectedOrKnown = [...new Set([...expectedUnique, ...Object.keys(known)])];
  for (const name of expectedOrKnown) {
    if (plantedNames.has(name)) continue;
    const why = known[name];
    test(why ? `${file}: the planted ${name} still leaks, as KNOWN_LEAKS says (${why})` : `${file}: the planted ${name} is not in the import`, () => {
      assert.fail(
        why
          ? `Fix: KNOWN_LEAKS['${file}']['${name}'] expects @@${name}@@ in scripts/fixtures/import-secrets/${file}, but the marker is absent; restore @@${name}@@ or remove the KNOWN_LEAKS entry`
          : `Fix: REQUIRED_FIXTURES['${file}'] expects @@${name}@@ in scripts/fixtures/import-secrets/${file}, but the marker is absent; restore @@${name}@@ or update REQUIRED_FIXTURES['${file}']`,
      );
    });
  }

  // Bruno keeps this known leak in a JSON code block. The JSON key now
  // triggers redaction. Pin the exact finding and the full redacted body.
  if (file === 'bruno.bru' && known['client-secret']) {
    test(`${file}: redact masks only the known client-secret in the JSON body`, () => {
      const original = out().doc;
      const body = original.blocks[7].value;
      const secret = PLANTED['client-secret'];
      assert.ok(body.includes(secret), 'expected the planted client-secret in the Bruno body');
      const { doc, findings } = redactDoc(original);
      assert.deepEqual(findings.filter((f) => f.kind === 'secret'), [
        { path: '/blocks/7/value', kind: 'secret', length: secret.length },
      ]);
      assert.ok(doc.blocks[7].value === body.replace(secret, '[redacted secret]'), 'only the planted JSON value should change');
    });
    continue;
  }

  const shaped = Object.keys(known).filter((name) => REDACT_SHAPED.has(name));
  test(shaped.length ? `${file}: redact still finds the known leaks of ${shaped.join(', ')}` : `${file}: redact finds no key or token in the import`, () => {
    const secrets = redactDoc(out().doc).findings.filter((f) => f.kind === 'secret');
    if (shaped.length) assert.notDeepEqual(secrets, [], `Fix: redact finds no key or token in ${row.id}'s import now; take the KNOWN_LEAKS['${file}'] lines for ${shaped.join(', ')} out of scripts/import-secrets.test.mjs`);
    else assert.deepEqual(secrets, [], `Fix: ${row.id} writes a key or token redact finds at these paths; hide it as the format hides its others`);
  });
}

test('the fixtures name each planted secret they mean to, and the known leaks name planted ones', () => {
  for (const [file, expectedMarkers] of Object.entries(REQUIRED_FIXTURES)) {
    assert.ok(FIXTURES.includes(file), `Fix: REQUIRED_FIXTURES['${file}'] names a fixture that is gone`);
    assert.ok(expectedMarkers.length > 0, `Fix: REQUIRED_FIXTURES['${file}'] must list at least one @@name@@ marker`);
    const raw = fs.readFileSync(path.join(dir, file), 'utf8');
    const { markers: rawMarkers, badNames: badMarkers, malformed } = scanPlaceholders(raw);
    assert.equal(
      malformed,
      null,
      `Fix: scripts/fixtures/import-secrets/${file} contains a malformed @@ placeholder near "${malformed}"; use @@name@@ with a name from scripts/fixtures/import-secrets/planted.mjs`,
    );
    assert.deepEqual(
      badMarkers,
      [],
      `Fix: scripts/fixtures/import-secrets/${file} contains unknown placeholder(s) (${badMarkers.map((n) => `@@${n}@@`).join(', ')}); use a name from scripts/fixtures/import-secrets/planted.mjs`,
    );
    for (const name of expectedMarkers) assert.ok(Object.hasOwn(PLANTED, name), `Fix: REQUIRED_FIXTURES['${file}'] names ${name}, which planted.mjs does not plant`);
    assert.deepEqual(
      rawMarkers,
      expectedMarkers,
      `Fix: @@name@@ marker occurrences in scripts/fixtures/import-secrets/${file} differ from REQUIRED_FIXTURES['${file}']; restore any missing marker or update REQUIRED_FIXTURES['${file}']`,
    );
  }
  for (const [file, leaks] of Object.entries(KNOWN_LEAKS)) {
    assert.ok(FIXTURES.includes(file), `Fix: KNOWN_LEAKS['${file}'] names a fixture that is gone`);
    const raw = fs.readFileSync(path.join(dir, file), 'utf8');
    for (const name of Object.keys(leaks)) {
      assert.ok(Object.hasOwn(PLANTED, name), `Fix: KNOWN_LEAKS[${file}] names ${name}, which planted.mjs does not plant`);
      assert.ok(
        raw.includes(`@@${name}@@`),
        `Fix: KNOWN_LEAKS['${file}']['${name}'] expects @@${name}@@ in scripts/fixtures/import-secrets/${file}, but the marker is absent; restore @@${name}@@ or remove the KNOWN_LEAKS entry`,
      );
    }
  }
  for (const file of FIXTURES) {
    const raw = fs.readFileSync(path.join(dir, file), 'utf8');
    const { badNames: badMarkers, malformed } = scanPlaceholders(raw);
    assert.equal(
      malformed,
      null,
      `Fix: scripts/fixtures/import-secrets/${file} contains a malformed @@ placeholder near "${malformed}"; use @@name@@ with a name from scripts/fixtures/import-secrets/planted.mjs`,
    );
    assert.deepEqual(
      badMarkers,
      [],
      `Fix: scripts/fixtures/import-secrets/${file} contains unknown placeholder(s) (${badMarkers.map((n) => `@@${n}@@`).join(', ')}); use a name from scripts/fixtures/import-secrets/planted.mjs`,
    );
    assert.doesNotThrow(() => plant(raw), `Fix: ${file} names a secret planted.mjs does not plant`);
  }
});

test('scanPlaceholders accepts URL/DSN credential separators and rejects malformed @@ placeholders', () => {
  for (const [sample, expected] of [
    ['https://u:@@password@@@[::1]/', ['password']],
    ['https://u:p@@@password@@@[::1]/', ['password']],
    ['https://u:@@@password@@@[::1]/', ['password']],
    ['https://:@@@password@@@[::1]/', ['password']],
    ['https://@@@password@@@[::1]/', ['password']],
    ['https://u:pa/@@@password@@@[::1]/', ['password']],
    ['postgres://app:pa/@@npm-token@@@db.example.com:5432/app', ['npm-token']],
    ['https://u:pa/@@session-id@@@mirror.example.com/x?token=@@cookie@@', ['cookie', 'session-id']],
    ['postgres://app:p@@@basic-auth@@@db.example.com:5432/app', ['basic-auth']],
    ['jdbc:postgresql://app:@@dsn-password@@@db.example.com:5432/app', ['dsn-password']],
    ['-Dspring.datasource.url=jdbc:postgresql://u:@@plain-password@@@h/db', ['plain-password']],
    ['Environment=DATABASE_URL=postgres://app:@@dsn-password@@@db.example.com:5432/app', ['dsn-password']],
    ['GOPROXY=https://u:@@password@@@p1,https://u:@@tap-password@@@p2|direct', ['password', 'tap-password']],
    ['Environment=GOPROXY=https://u:@@password@@@p1,https://u:@@tap-password@@@p2|direct', ['password', 'tap-password']],
    ['--dsn u:@@variable-url-password@@@tcp(h:3306)/db', ['variable-url-password']],
    ['deploy:@@plain-password@@@git.example.com', ['plain-password']],
    ['https://ghp_@@aws-key@@@github.com/org/mod', ['aws-key']],
  ]) {
    const res = scanPlaceholders(sample);
    assert.equal(res.malformed, null, `expected valid placeholder in ${sample}`);
    assert.deepEqual(res.badNames, []);
    assert.deepEqual(res.markers, expected);
  }
  for (const bad of [
    'https://[::1]:8080/@@password@@@x',
    'https://[::1]:8080/@@@password@@@x',
    'https://[::1]/@@password@@@x',
    'https://[::1]:@@password@@@x',
    'https://[::1]:p@@@password@@@x',
    'https://u:@@password@@@[:::]/',
    'https://u:p@@@password@@@[:::]/',
    'https://u:@@password@@@[::1]x/',
    'https://u:@@password@@@[::1]:99999/',
    'https://u:@@password@@@[bad',
    'https://u:@@password@@@[bad]/',
    'https://u:@@password@@@',
    'https://u:@@@password@@',
    'https://example.com:8080/@@@password@@@x',
    'https://example.com/,https://u:@@password@@@x',
    'https://example.com/,https://u:p@@@password@@@x',
    'https://example.com/|https://u:@@password@@@x',
    'https://example.com/https://u:@@password@@@x',
    'https://example.com/https://u:p@@@password@@@x',
    'https://example.com/?u=https://u:@@password@@@x',
    'https://example.com#https://u:@@password@@@x',
    'https://u:__PD_MARKER__@host/@@password@@@x',
    '@@@password@@@x',
    'u:@@@password@@@x',
    '"value": "https://example.com:8080/@@password@@@x"',
    '"value": "https://example.com:/@@password@@@x"',
    '"value": "https://example.com/@@password@@@x"',
    '"value": "https://example.com/path:p@@@password@@@x"',
    '"value": "https://example.com:8080/path@@password@@@x"',
    '"value": "@@password@@@x"',
    '"value": "@@@password@@"',
    '"value": "@@password@@@"',
    '"foo:@@password@@@x"',
    '"value": "@@client@secret@@"',
    '"value": "@@client_secret@@"',
  ]) {
    const res = scanPlaceholders(bad);
    assert.notEqual(res.malformed, null, `expected malformed rejection for ${bad}`);
  }
});
