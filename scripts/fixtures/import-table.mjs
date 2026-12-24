// SPDX-License-Identifier: Apache-2.0
// One set of made-up secrets and one set of ordinary values, and for every import of a settings file how that format
// writes them. import-table.test.mjs runs each on each. A new import needs a line in IMPORTS (or, for a format that
// keeps people's own words, in import-secrets/as-written.json), or the test fails.
//
// Each secret is unique (`Sommer` and a number, no shape of its own), so a find names its case. Key shapes are built from
// parts at run time, so none stands in the repository.

let made = 0;
/** A made-up password no other case has. */
const pw = () => `Sommer${String(++made).padStart(4, '0')}`;
/** `n` characters that look random, the same each time. */
const chars = (n, set = 'aZ3kQ9mB7xR2vT8pL5wN1cY6dF4gH0jS') => Array.from({ length: n }, (_, i) => set[(i * 7 + made * 5 + n) % set.length]).join('');
const j = (...parts) => (made++, parts.join(''));

// A case: { id, name (words), value, secrets: the texts that must not be shown } or, for an ordinary one, { id, name, value, shown }.
const named = (words) => {
  const x = pw();
  return { id: words, name: words.split(' '), value: x, secrets: [x] };
};
/** `keeps`: what stands beside the secret and must still be shown. */
const holding = (id, make, n = 1, keeps = undefined) => {
  const secrets = Array.from({ length: n }, pw);
  return { id, value: make(...secrets), secrets, keeps };
};
const shape = (id, value) => ({ id, value, secrets: [value] });
/** A whole file of one format: `secrets` in it are hidden, and `keeps` stay. */
const file = (id, make, keeps = [], n = 1) => {
  const secrets = Array.from({ length: n }, pw);
  return { id, text: make(...secrets), secrets, keeps };
};
const plain = (value, id = value) => ({ id, value, shown: value });
const plainName = (words, value) => ({ id: `${words}=${value}`, name: words.split(' '), value, shown: value });

/** What a secret is called: each name with a password of its own. */
export const SECRET_NAMES = [
  'db pass', 'smtp pass', 'db pwd', 'mysql passwd', 'ssh passphrase', 'admin pw', 'db password', 'db password prod', 'db passwords', 'google credentials',
  'github pat', 'client secret', 'app secrets', 'secret key base', 'api token', 'api tokens', 'access token', 'auth token', 'api key', 'encryption key', 'ssh key',
  'account key', 'private key', 'stripe key', 'jwt secret', 'session secret', 'session cookie', 'basic auth', 'password', 'passwd', 'token', 'secret', 'credentials', 'pgpass', 'appsid',
].map(named);

/** And in a form, a request or its answer. In a settings file PWD is a folder. */
export const FIELD_NAMES = ['pwd', 'pass', 'passwd', 'authorization', 'cookie'].map(named);

/** A secret inside a value with an ordinary name. */
export const SECRET_VALUES = [
  holding('postgres://', (x) => `postgres://ada:${x}@db.example.com/shop`, 1, ['(hidden)@db.example.com/shop']),
  holding('https://', (x) => `https://ada:${x}@api.example.com/x`, 1, ['(hidden)@api.example.com/x']),
  holding('https:// token', (x) => `https://${x}abcd99@api.example.com/x`, 1, ['(hidden)@api.example.com/x']),
  holding('jdbc user part', (x) => `jdbc:postgresql://ada:${x}@db.example.com/shop`, 1, ['(hidden)@db.example.com/shop']),
  holding('jdbc field', (x) => `jdbc:mysql://localhost/shop?user=root&password=${x}`, 1, ['jdbc:mysql://localhost/shop?user=root&password=']),
  holding('user:password@tcp()', (x) => `app:${x}@tcp(127.0.0.1:3306)/shop`, 1, ['(hidden)@tcp(127.0.0.1:3306)/shop']),
  holding('Oracle', (x) => `jdbc:oracle:thin:scott/${x}@db.example.com:1521:shop`),
  holding('two logins', (x, y) => `amqp://a:${x}@h1.example.com,amqp://b:${y}@h2.example.com`, 2, ['(hidden)@h1.example.com', '(hidden)@h2.example.com']),
  ...['@', '#', '?', '/', "'", '"', '<', '>', '`', '\\'].map((sign) => holding(`login with ${sign}`, (x, y) => `https://ada:${x}${sign}${y}@api.example.com/x`, 2, ['(hidden)@api.example.com/x'])),
  holding('Password=;', (x) => `Server=db;User Id=sa;Password=${x};Encrypt=true`, 1, ['Server=db', 'User Id=sa', 'Encrypt=true']),
  holding('Password= odd signs;', (x, y, z) => `Server=db;User Id=sa;Password=${x}#${y} w&${z};Encrypt=true`, 3, ['Server=db', 'User Id=sa', 'Encrypt=true']),
  holding('AccountKey=', (x) => `AccountName=shop;AccountKey=${x}==;EndpointSuffix=core.windows.net`, 1, ['AccountName=shop', 'EndpointSuffix=core.windows.net']),
  holding('SharedAccessKey=', (x) => `Endpoint=sb://shop.example.com/;SharedAccessKeyName=Root;SharedAccessKey=${x}=`),
  holding('?api_key=', (x) => `https://api.example.com/x?api_key=${x}&page=2`, 1, ['https://api.example.com/x?api_key=', '&page=2']),
  holding('?pass=', (x) => `https://api.example.com/x?page=2&pass=${x}`),
  holding('a default', (x) => `\${DB_PASS:-${x}}`, 1, ['DB_PASS']),
  holding('a default after =', (x) => `\${API_TOKEN:=${x}}`, 1, ['API_TOKEN']),
  holding('a default in an address', (x) => `postgres://\${DB_USER:-ada}:\${DB_PASS-${x}}@db.example.com/shop`, 1, ['db.example.com/shop']),
];

/** What has the shape of one service's key. */
export const SECRET_SHAPES = [
  shape('Slack webhook', j('https://hooks.', 'slack.com/services/', 'T0', chars(8, 'ABCDEFGH12'), '/B0', chars(8, 'ABCDEFGH34'), '/', chars(24))),
  shape('Slack app token', j('xa', 'pp-1-A0', chars(9, 'ABCDEFGH12'), '-1234567890123-', chars(64, 'abcdef0123456789'))),
  shape('Slack bot token', j('xo', 'xb-123456789012-1234567890123-', chars(24))),
  shape('Discord webhook', j('https://discord', '.com/api/webhooks/123456789012345678/', chars(68))),
  shape('SendGrid', j('S', 'G.', chars(22), '.', chars(43))),
  shape('Telegram bot', j('123456789', ':AA', chars(33))),
  shape('Hugging Face', j('h', 'f_', chars(34))),
  shape('Shopify', j('shp', 'at_', chars(32, 'abcdef0123456789'))),
  shape('Stripe webhook', j('wh', 'sec_', chars(32))),
  shape('Google client secret', j('GOC', 'SPX-', chars(28))),
  shape('Google API key', j('AI', 'za', chars(35))),
  shape('PyPI', j('py', 'pi-AgEIcHlwaS5vcmc', chars(60))),
  shape('DigitalOcean', j('do', 'p_v1_', chars(64, 'abcdef0123456789'))),
  shape('GitLab', j('gl', 'pat-', chars(20))),
  shape('GitLab runner', j('gl', 'rt-', chars(20))),
  shape('GitHub', j('gh', 'p_', chars(36))),
  shape('AWS', j('AK', 'IA', chars(16, 'ABCDEFGHIJKLMNOP2345'))),
];

/** A secret in a command. */
export const SECRET_COMMANDS = [
  holding('mysqldump -p', (x) => `mysqldump -u root -p${x} shop`),
  holding("mysql -p'…'", (x) => `mysql -u root -p'${x}' shop`),
  holding('mysql -p"…"', (x) => `mysql -u root -p"${x}" shop`),
  holding('NAME=${NAME:-value}', (x) => `DB_PASS=\${DB_PASS:-${x}} run`),
  holding('mysqladmin -p', (x) => `mysqladmin ping -uroot -p${x}`),
  holding('--password=', (x) => `backup --password=${x}`),
  holding('--password word', (x) => `backup --password ${x}`),
  holding('--db.password=', (x) => `java -jar app.jar --spring.datasource.password=${x}`),
  holding('-Ddb.password=', (x) => `java -Ddb.password=${x} -jar app.jar`),
  holding('docker login -p', (x) => `docker login -u ada -p ${x} registry.example.com`),
  holding('a word as the password', (x) => `backup --password hunter${x.slice(6)} shop`),
  holding('curl -u', (x) => `curl -u admin:${x} https://api.example.com/x`),
  holding('Bearer', (x) => `curl -H "Authorization: Bearer ${x}" https://api.example.com/x`),
  holding('header', (x) => `curl -H "X-Api-Key: ${x}" https://api.example.com/x`),
  holding('redis-cli -a', (x) => `redis-cli -a ${x} ping`),
  holding('--requirepass', (x) => `redis-server --requirepass ${x}`),
  holding('NAME=value', (x) => `DB_PASS=${x} node server.js`),
  holding('PGPASSWORD=', (x) => `PGPASSWORD=${x} pg_dump shop`),
  holding('docker -e', (x) => `docker run -e POSTGRES_PASSWORD=${x} postgres`),
  holding('address', (x) => `pg_dump postgres://ada:${x}@db.example.com/shop`),
];

/** A secret in a note or a comment. */
export const SECRET_NOTES = [
  holding('NAME=value', (x) => `DB_PASSWORD=${x}`),
  holding('NAME="value"', (x) => `DB_PASSWORD="${x}"`),
  holding("NAME='value'", (x) => `DB_PASSWORD='${x}'`),
  holding('NAME = value', (x) => `DB_PASSWORD = ${x}`),
  holding('a list', (x, y) => `DB_PASSWORDS = ["${x}", "${y}"]`, 2),
  holding('NAME_KEY=value', (x) => `STRIPE_KEY=${x}`),
  holding('SMTP_PASS=value', (x) => `SMTP_PASS=${x}`),
  holding('password: value', (x) => `The default password: ${x}`),
  holding('address', (x) => `As in postgres://ada:${x}@db.example.com/x here`),
  holding('https address', (x) => `See https://ada:${x}@h.example.com/x here`, 1, ['h.example.com/x']),
  holding('https address in < >', (x) => `See <https://ada:${x}@h.example.com/x> here`, 1, ['h.example.com/x']),
  holding('API key: value', (x) => `The API key: ${x}`),
  holding('password:value', (x) => `password:${x}`),
  holding('**Password:** value', (x) => `**Password:** ${x}`),
  holding('**Password**: value', (x) => `**Password**: ${x}`),
  holding('`password`: `value`', (x) => `\`password\`: \`${x}\``),
  holding('<password>value</password>', (x) => `<password>${x}</password>`),
  holding('command', (x) => `Run mysqldump -u root -p${x} shop first`),
  holding('a word and a period', (x) => `The token: ${x}.`),
  holding('flag', (x) => `Run backup --password=${x} first`),
];

/** Settings a reader needs, whose names hold a word that is also in a secret's name. */
export const PLAIN_NAMES = [
  ['color', 'blue7'],
  ['keycloak url', 'http://localhost:8081'], ['keycloak version', '26.0.7'], ['keyword', 'shoes7'], ['keyboard', 'qwerty7'], ['author', 'Ann7'],
  ['public key token', 'b77a5c561934e089'], ['max tokens', '2048'], ['key dir', './keys'], ['key file', '/etc/ssl/site.key'],
  ['token ttl', '3607'], ['token url', 'https://auth.example.com/token'], ['session driver', 'database'], ['session timeout', '31'], ['password min length', '12'],
  ['compass', 'north7'], ['monkey', 'george7'], ['passenger count', '417'], ['secretary', 'Bo7'], ['pattern', 'a7b'], ['auth provider', 'google'],
].map(([words, value]) => plainName(words, value));

/** Values that are long, or hold signs a secret also has, and are none. */
export const PLAIN_VALUES = [
  plain('blue8'),
  plain('/var/lib/postgresql/16/main'), plain('/var/log/myapp/worker1/output'), plain('my-company-uploads-2024'), plain('my-company-assets-prod-2024'),
  plain('claude-3-5-sonnet-20241022'), plain('3f2b8c1e-9d4a-4e6f-8a7b-1c2d3e4f5a6b', 'a UUID'), plain('myorg/backend-service-v2'), plain('2026-12-23T10:00:00Z'),
  plain('http://localhost:8080/realms/shop'), plain('https://example.com/u/@me'), plain('https://example.com:8443/users/@me'), plain('ops@example.com'),
  plain('sk-learn-extra-tools-for-python'), plain('arn:aws:s3:::my-company-logs-2024'),
];

export const PLAIN_COMMANDS = [
  'node server8.js', 'mkdir -p /srv/data1', 'ssh -p 2222 me@host.example.com', 'docker run -p 8080:80 web', 'node server.js --port 8080', 'sort-package-json --sort-keys', 'curl https://api.example.com/x',
  'KEY_DIR=./keys node a.js', 'TOKEN_TTL=3607 node a.js', 'NEXTAUTH_URL=http://localhost:3000 next dev', 'SESSION_DRIVER=array node --test', 'COOKIE_DOMAIN=localhost next dev', 'cp -p a.txt b.txt',
].map((value) => plain(value));

export const PLAIN_NOTES = [
  'The port8 to listen on', 'The password is read from the vault', 'password: required', 'Set KEY_DIR=./keys first', 'See https://example.com/docs/auth?page=2', 'Run npm run token:refresh first', 'Run rake db:password:reset', 'The API key: see the wiki', 'Ask ops@example.com for access',
  'The token lives for an hour', 'Use the --token option to log in', 'One key: value pair on each line', 'Use ssh -p 2222 to log in',
].map((value) => plain(value));

const words = {
  upper: (w) => w.join('_').toUpperCase(),
  snake: (w) => w.join('_'),
  dot: (w) => w.join('.'),
  camel: (w) => w.map((x, i) => (i ? x[0].toUpperCase() + x.slice(1) : x)).join(''),
  pascal: (w) => w.map((x) => x[0].toUpperCase() + x.slice(1)).join(''),
  header: (w) => `X-${w.map((x) => x[0].toUpperCase() + x.slice(1)).join('-')}`,
};
const json = JSON.stringify;
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const bare = (v) => /^[\w./:@%+,=?&-]+$/.test(v);
const quoted = (v) => (bare(v) ? v : `"${v.replace(/[\\"]/g, '\\$&')}"`);
const hash = (v) => v.replace(/#/g, '\\#');
const has = (...signs) => (c) => signs.some((sign) => c.value.includes(sign));
const notHttps = (c) => !/^https?:\/\/\S+$/.test(c.value);

const har = ({ headers = [], url = 'https://api.example.com/x', postData, answer = '', title = 'P' }) =>
  json({ log: { version: '1.2', creator: { name: 'c', version: '1' }, pages: [{ id: 'p', title }], entries: [{ startedDateTime: '2026-01-01T00:00:00Z', time: 1, request: { method: 'POST', url, headers, ...(postData ? { postData } : {}) }, response: { status: 200, statusText: 'OK', headers: [], content: { size: 0, mimeType: 'text/yaml', text: answer } } }] } });
const http = (headers, body = '') => `POST https://api.example.com/x\n${headers}\n\n${body}\n`;
const pom = (inside) => `<project><modelVersion>4.0.0</modelVersion><groupId>g</groupId><artifactId>a</artifactId><version>1</version>${inside}</project>`;
const csproj = (inside) => `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>${inside}</PropertyGroup></Project>`;
const pkg = (more) => json({ name: 'shop', version: '1.0.0', scripts: { a: 'b' }, ...more });
const composer = (more) => json({ name: 'acme/shop', require: { php: '^8.2' }, ...more });
const vercel = (more) => json({ $schema: 'https://openapi.vercel.sh/vercel.json', ...more });
const vercelHeader = (key, value) => vercel({ headers: [{ source: '/', headers: [{ key, value }] }] });
const firebase = (more, functions) => json({ hosting: { public: 'dist', ...more }, ...(functions ? { functions } : {}) });
const caddy = (line) => `example.com {\n  ${line}\n}\n`;
const nginx = (line) => `server {\n  listen 80;\n  ${line}\n}\n`;
const tf = (name, value) => `variable "${name}" {\n  default = ${value}\n}\n`;
const tfText = (v) => json(v).replace(/\$\{/g, '$$${');
const ruby = (v) => `'${v.replace(/[\\']/g, '\\$&')}'`;
const xmlName = (w) => words.dot(w);

/**
 * How each settings import's format writes a setting (a name and a value), a value under an ordinary name, a command and
 * a note: each a whole file, from the words of the name and the value. `address` names the places that are a field of an
 * address: they go by the rule of every address too (url-mask-readers.js), which hides ?max_tokens=2048. `skip` says which
 * values the format can't write there, `floor` whose list of names it goes by (secret-floor.js; its own id's, if not said), `before` the ordinary values its
 * own older steps hide, `whole` which values it hides whole, `leavesOut` the places where an address is shown without its
 * login and no word of it, `own` the names under which an import of requests hides all, harmless or not, `fields` that its
 * settings are fields of a request, and `more` are files with what only this format has. A format with no such place says
 * why in `lacks`. `name` is the file's name. The imports that have rules of their own (hidesByOwnRules) are not here.
 */
export const IMPORTS = {
  dotenv: {
    more: [
      file('a private key over lines', (x) => `KEY_TEXT=-----BEGIN ${'PRIVATE'} KEY-----\nMIIabc${x}\n${x}Last==\n-----END ${'PRIVATE'} KEY-----\nPORT=80\n`, ['PORT', '80']),
file('a list of addresses, each with a login', (x, y) => `CACHE=redis://default:${x}@a.example.com:6379,redis://default:${y}@b.example.com:6379\n`, ['a.example.com:6379', 'b.example.com:6379'], 2),
      file('an address that is a secret itself', (x, y, z) => `A=https://hooks.example.com/in/q7Hd${x}Kx9vT2mWz5\nB=https://files.example.com/a.pdf?se=1&sig=${y}\nC=https://app.example.com/cb?code=${z}\nD=https://example.com/blog/how-to-write-a-good-page-in-2024\n`, ['https://example.com/blog/how-to-write-a-good-page-in-2024'], 3),
      file('long paths under names that end as one', (x) => `DATA_DIR=/var/lib/postgresql/16/main\nLOG_FILE=/var/log/myapp/worker1/output\nWORK_DIR=q7Hd${x}Kx9vT2mWz5bNc\n`, ['/var/lib/postgresql/16/main', '/var/log/myapp/worker1/output']),
      file('a long key under any name', (x) => `THING=q7Hd${x}Kx9vT2mWz5bNc\nPORT=80\n`, ['THING', '80']),
    ],
    // A long value with a digit in it is shown only under a name that says what it is (more, above).
    skip: (c) => c.shown && c.value.length >= 20 && /\d/.test(c.value) && /^[\w/+=-]+$/.test(c.value),
    name: 'a.env.example',
    setting: { variable: (n, v) => `${words.upper(n)}=${quoted(v)}\n` },
    value: { variable: (v) => `APP_THING=${quoted(v)}\n` },
    command: { variable: (v) => `APP_THING=${quoted(v)}\n` },
    note: { above: (v) => `# ${v}\nPORT=80\n`, after: (v) => `PORT=80 # ${v}\n` },
  },
  systemd: {
    floor: 'shell',
    before: ['https://example.com:8443/users/@me', 'NEXTAUTH_URL=http://localhost:3000 next dev', 'SESSION_DRIVER=array node --test', 'COOKIE_DOMAIN=localhost next dev'],
    name: 'a.service',
    whole: ['AccountKey='], // pairs with ; between them are a cookie to it
    more: [file('the names of variables it passes on', () => '[Service]\nPassEnvironment=API_TOKEN DB_HOST\n', ['API_TOKEN DB_HOST'], 0)],
    setting: { environment: (n, v) => `[Service]\nEnvironment="${words.upper(n)}=${v}"\n` },
    value: { environment: (v) => `[Service]\nEnvironment="APP_THING=${v.replace(/[\\"]/g, '\\$&')}"\n` },
    command: { ExecStart: (v) => `[Service]\nExecStart=/usr/bin/env ${v}\n` },
    note: { above: (v) => `[Service]\n# ${v}\nType=simple\n`, description: (v) => `[Unit]\nDescription=${v}\n` },
  },
  makefile: {
    name: 'a.mk',
    setting: { variable: (n, v) => `${words.upper(n)} := ${v}\n` },
    value: { variable: (v) => `APP_THING := ${hash(v)}\n` },
    command: { variable: (v) => `APP_THING := ${hash(v)}\n` },
    note: { above: (v) => `# ${v}\nPORT := 80\n`, target: (v) => `build: a ## ${v}\n` },
  },
  'makefile-just': {
    floor: 'makefile',
    name: 'a.just',
    setting: { variable: (n, v) => `${words.snake(n)} := "${v}"\n`, parameter: (n, v) => `run ${words.snake(n)}="${v}":\n  a\n` },
    value: { variable: (v) => `app_thing := "${v}"\n` },
    skip: has('"', '\\', '`'),
    command: { variable: (v) => `app_thing := '${v}'\n` },
    note: { above: (v) => `# ${v}\nport := "80"\n` },
  },
  csproj: {
    more: [
      file('signtool /p', (x) => csproj(`<PostBuildEvent>signtool sign /f a.pfx /p ${x} app.exe</PostBuildEvent>`), ['signtool sign /f a.pfx', 'app.exe']),
      file('an import and its condition', (x) => `<Project><Import Project="https://ada:${x}@h.example.com/a.props" Condition="'$(A)' == 'DbPassword=${x}'" /></Project>`, ['h.example.com/a.props']),
    ],
    name: 'a.csproj',
    setting: { property: (n, v) => csproj(`<${words.pascal(n)}>${xml(v)}</${words.pascal(n)}>`) },
    value: { property: (v) => csproj(`<AppThing>${xml(v)}</AppThing>`) },
    command: { property: (v) => csproj(`<PreBuildEvent>${xml(v)}</PreBuildEvent>`) },
    note: { description: (v) => csproj(`<Description>${xml(v)}</Description>`) },
  },
  pom: {
    name: 'a.pom',
    setting: { property: (n, v) => pom(`<properties><${xmlName(n)}>${xml(v)}</${xmlName(n)}></properties>`) },
    value: { property: (v) => pom(`<properties><app.thing>${xml(v)}</app.thing></properties>`) },
    command: { property: (v) => pom(`<properties><argLine>${xml(v)}</argLine></properties>`) },
    note: { description: (v) => pom(`<description>${xml(v)}</description>`) },
  },
  dockerfile: {
    more: [
      file('ENV and ARG in each way they are written', (a, b, c, d, e) => `ARG DB_PASS=${a}\nFROM a\nENV DB_PASS ${b}\nENV PGPASS ${c}\nENV BASIC_AUTH ada:${d}\nENV PORT=80 SMTP_PASS=${e}\n`, ['DB_PASS', 'PGPASS', 'BASIC_AUTH', 'SMTP_PASS', '80'], 5),
    ],
    name: 'a.Dockerfile',
    setting: { ENV: (n, v) => `FROM a\nENV ${words.upper(n)}=${quoted(v)}\n`, 'ENV old': (n, v) => `FROM a\nENV ${words.upper(n)} ${v}\n`, ARG: (n, v) => `ARG ${words.upper(n)}=${quoted(v)}\nFROM a\n`, LABEL: (n, v) => `FROM a\nLABEL ${words.dot(n)}=${quoted(v)}\n` },
    value: { ENV: (v) => `FROM a\nENV APP_THING=${quoted(v)}\n` },
    command: { CMD: (v) => `FROM a\nCMD ${v}\n`, HEALTHCHECK: (v) => `FROM a\nHEALTHCHECK CMD ${v}\n`, 'CMD list': (v) => `FROM a\nCMD [${v.match(/"[^"]*"|\S+/g).map((w) => json(w.replace(/"/g, ''))).join(',')}]\n` },
    split: ['CMD list'],
    note: { above: (v) => `FROM a\n# ${v}\nENV PORT=80\n` },
  },
  crontab: {
    name: 'a.crontab',
    more: [
      file('curl -u in a job', (x) => `*/5 * * * * curl -u ada:${x} https://api.example.com/x\n`, ['curl -u ada:(hidden) https://api.example.com/x']),
      file('curl -s -u in quotes, its answer thrown away', (x) => `0 * * * * curl -s -u "ada:${x}" https://api.example.com/x > /dev/null 2>&1\n`, ['https://api.example.com/x > /dev/null 2>&1']),
      file('curl --user in a system file', (x) => `# m h dom mon dow user command\n0 1 * * * root curl --user ada:${x} https://api.example.com/x\n`, ['https://api.example.com/x']),
      file('curl -u after another command', (x) => `@daily cd /srv && /usr/bin/curl -fsS -uada:${x} -X POST https://api.example.com/x\n`, ['cd /srv && /usr/bin/curl -fsS', '-X POST https://api.example.com/x']),
    ],
    setting: { variable: (n, v) => `${words.upper(n)}=${v}\n` },
    value: { variable: (v) => `APP_THING=${v}\n` },
    command: { job: (v) => `0 3 * * * ${v}\n` },
    note: { above: (v) => `# ${v}\n0 3 * * * /bin/a\n` },
  },
  packagejson: {
    name: 'package.json',
    lacks: { setting: 'its scripts set variables (command)' },
    value: { description: (v) => pkg({ description: v }), script: (v) => pkg({ scripts: { a: `open '${v}'` } }) },
    skip: has("'"),
    command: { script: (v) => pkg({ scripts: { a: v } }) },
    note: { description: (v) => pkg({ description: v }) },
  },
  composer: {
    name: 'composer.json',
    lacks: { setting: 'its scripts set variables (command)' },
    value: { description: (v) => composer({ description: v }), script: (v) => composer({ scripts: { a: `open '${v}'` } }) },
    skip: has("'"),
    command: { script: (v) => composer({ scripts: { a: v } }) },
    note: { description: (v) => composer({ description: v }), about: (v) => composer({ scripts: { a: 'b' }, 'scripts-descriptions': { a: v } }) },
  },
  http: {
    own: /KEY|TOKEN|SECRET|PASSWORD|^(?:authorization|proxy-authorization|cookie)$/i,
    address: ['query'],
    more: [
      file('a form in parts', (x) => `POST https://api.example.com/x\nContent-Type: multipart/form-data; boundary=b\n\n--b\nContent-Disposition: form-data; name="user"\n\nada\n--b\nContent-Disposition: form-data; name="password"\n\n${x}\n--b--\n`, ['ada', 'name="password"']),
    ],
    fields: true,
    name: 'a.http',
    setting: {
      variable: (n, v) => `@${words.camel(n)} = ${v}\n\nGET https://api.example.com/x\n`,
      header: (n, v) => http(`${words.header(n)}: ${v}`),
      json: (n, v) => http('Content-Type: application/json', json({ [words.snake(n)]: v })),
      form: (n, v) => http('Content-Type: application/x-www-form-urlencoded', `log=ada&${words.snake(n)}=${v}`),
      query: (n, v) => `GET https://api.example.com/x?a=1&${words.snake(n)}=${v}\n`,
      yaml: (n, v) => http('Content-Type: application/yaml', `user: ada\n${words.snake(n)}: ${v}\nport: 80`),
      xml: (n, v) => http('Content-Type: application/xml', `<login><${words.camel(n)}>${xml(v)}</${words.camel(n)}></login>`),
      graphql: (n, v) => http('Content-Type: application/graphql', `mutation { login(${words.camel(n)}: ${json(v)}) { ok } }`),
    },
    value: { variable: (v) => `@thing = ${v}\n\nGET https://api.example.com/x\n`, header: (v) => http(`X-Thing: ${v}`) },
    lacks: { command: 'it sends requests and runs nothing' },
    note: { above: (v) => `### A\n# ${v}\nGET https://api.example.com/x\n` },
  },
  har: {
    own: /KEY|TOKEN|SECRET|PASSWORD|SESSION|AUTH|^\s*(?:cookie|set-cookie)\s*$/i,
    address: ['query', 'path'],
    more: [
      file('a form that is JSON', (x, y) => har({ postData: { mimeType: 'application/x-www-form-urlencoded', text: `{"login":{"user":"ada","pwd":"${x}=a&b"},"tokens":{"a":"${y}"}}` } }), ['ada'], 2),
      file('a webhook, its path in the heading too', (x) => har({ url: `https://hooks.${'slack.com/services/'}T0ABCDEFG1/B0ABCDEFG2/${x}aZ3kQ9mB7xaZ3kQ9` }), ['POST (hidden)']),
    ],
    fields: true,
    name: 'a.har',
    setting: {
      header: (n, v) => har({ headers: [{ name: words.header(n), value: v }] }),
      path: (n, v) => har({ headers: [{ name: ':path', value: `/x?a=1&${words.snake(n)}=${v}` }] }),
      form: (n, v) => har({ postData: { mimeType: 'application/x-www-form-urlencoded', text: `log=ada&${words.snake(n)}=${encodeURIComponent(v)}` } }),
      field: (n, v) => har({ postData: { mimeType: 'multipart/form-data', params: [{ name: words.snake(n), value: v }] } }),
      json: (n, v) => har({ postData: { mimeType: 'application/json', text: json({ user: 'ada', [words.camel(n)]: v }) } }),
      query: (n, v) => har({ url: `https://api.example.com/x?a=1&${words.snake(n)}=${v}` }),
      yaml: (n, v) => har({ answer: `user: ada\n${words.snake(n)}: ${v}\nport: 80` }),
    },
    value: { header: (v) => har({ headers: [{ name: 'X-Thing', value: v }] }), form: (v) => har({ postData: { mimeType: 'application/x-www-form-urlencoded', text: `thing=${encodeURIComponent(v)}` } }) },
    lacks: { command: 'it records requests and runs nothing' },
    note: { title: (v) => har({ title: v }) },
  },
  caddyfile: {
    more: [
      file('a user', (x) => caddy(`basic_auth {\n    ada ${x}\n  }`), ['ada']),
      file('a DNS token', (x) => caddy(`tls {\n    dns cloudflare ${x}\n  }`), ['cloudflare']),
      file('a placeholder', () => caddy('reverse_proxy localhost:80 {\n    transport http\n  }\n  header X-Api-Key {env.API_KEY}'), ['{env.API_KEY}'], 0),
    ],
    name: 'a.caddyfile',
    setting: {
      env: (n, v) => caddy(`php_fastcgi localhost:9000 {\n    env ${words.upper(n)} "${v}"\n  }`),
      header: (n, v) => caddy(`header ${words.header(n)} "${v}"`),
      'header block': (n, v) => caddy(`header {\n    ${words.header(n)} "${v}"\n  }`),
      matcher: (n, v) => caddy(`@a header ${words.header(n)} "${v}"\n  respond @a 200`),
      query: (n, v) => caddy(`@a query ${words.snake(n)}=${v}\n  respond @a 200`),
      snippet: (n, v) => `(up) {\n  header_up ${words.header(n)} "${v}"\n}\n`,
    },
    value: { header: (v) => caddy(`header X-Thing "${v.replace(/"/g, '\\"')}"`), respond: (v) => caddy(`respond "${v.replace(/"/g, '\\"')}"`) },
    lacks: { command: 'it answers requests and runs nothing' },
    note: { above: (v) => caddy(`# ${v}\n  file_server`) },
  },
  nginx: {
    floor: 'nginx header',
    more: [
      file('a key file and a password file', (x) => nginx(`ssl_certificate_key /etc/${x}.key;\n  auth_basic_user_file /etc/${x};`), ['ssl_certificate_key']),
      file('variables for a host and a port', () => nginx('location / {\n    proxy_pass http://$host:$port/a;\n    proxy_cache_key $scheme$host;\n  }'), ['http://$host:$port/a'], 0),
    ],
    name: 'a.nginx',
    setting: { header: (n, v) => nginx(`location / {\n    proxy_set_header ${words.header(n)} "${v}";\n  }`), 'server header': (n, v) => nginx(`add_header ${words.header(n)} "${v}";`) },
    value: { header: (v) => nginx(`add_header X-Thing "${v.replace(/[\\"]/g, '\\$&')}";`), return: (v) => nginx(`return 200 "${v.replace(/[\\"]/g, '\\$&')}";`) },
    lacks: { command: 'it answers requests and runs nothing' },
    note: { above: (v) => `# ${v}\n${nginx('root /srv;')}` },
  },
  terraform: {
    more: [
      file('private subnets', () => 'variable "private_subnets" {\n  default = ["10.0.1.0/24"]\n}\n', ['10.0.1.0/24'], 0),
      { id: 'a number that is sensitive', text: 'variable "code" {\n  default = 73921846\n  sensitive = true\n}\nvariable "port" {\n  default = 5432\n}\n', secrets: ['73921846'], keeps: ['5432'] },
      file('a script', (x) => `variable "init" {\n  default = <<EOT\n#!/bin/sh\nexport DB_PASSWORD=${x}\nrun --port 80\nEOT\n}\n`, ['run --port 80']),
    ],
    name: 'a.tf',
    setting: {
      variable: (n, v) => tf(words.snake(n), tfText(v)),
      field: (n, v) => tf('app', `{ ${words.snake(n)} = ${tfText(v)} }`),
      'name and value': (n, v) => tf('app', `[{ name = "${words.upper(n)}", value = ${tfText(v)} }]`),
    },
    value: { variable: (v) => tf('app_thing', tfText(v)) },
    command: { variable: (v) => tf('app_thing', tfText(v)) },
    note: { description: (v) => `variable "port" {\n  description = ${tfText(v)}\n}\n` },
  },
  gemfile: {
    more: [
      file('an address in a block', (x) => `if ENV['CI']\n  gem 'a', git: 'https://ada:${x}@git.example.com/a.git'\nend\n`, ['https://git.example.com/a.git']),
      file('ENV set and read with a value in its place', (x, y, z) => `ENV['TOKEN'] ||= "${x}"\nA = ENV.fetch('TOKEN', '${y}')\nB = ENV['TOKEN'] || '${z}'\nC = ENV.fetch('PORT', '8080')\n`, ['8080'], 3),
    ],
    leavesOut: ['constant', 'system'],
    name: 'a.gemfile',
    setting: { constant: (n, v) => `${words.upper(n)} = ${ruby(v)}\n`, ENV: (n, v) => `ENV["${words.upper(n)}"] = ${ruby(v)}\n`, option: (n, v) => `gem 'a', ${words.snake(n)}: ${ruby(v)}\n` },
    value: { constant: (v) => `THING = ${ruby(v)}\n` },
    command: { system: (v) => `system ${ruby(v)}\n` },
    note: { above: (v) => `# ${v}\ngem 'a'\n`, after: (v) => `gem 'a' # ${v}\n` },
  },
  brewfile: {
    more: [
      file('an address in a block', (x) => `if ENV['CI']\n  gem 'a', git: 'https://ada:${x}@git.example.com/a.git'\nend\n`, ['https://git.example.com/a.git']),
      file('ENV set and read with a value in its place', (x, y, z) => `ENV['TOKEN'] ||= "${x}"\nA = ENV.fetch('TOKEN', '${y}')\nB = ENV['TOKEN'] || '${z}'\nC = ENV.fetch('PORT', '8080')\n`, ['8080'], 3),
    ],
    leavesOut: ['constant', 'system'],
    name: 'a.brewfile',
    setting: { constant: (n, v) => `${words.upper(n)} = ${ruby(v)}\n`, ENV: (n, v) => `ENV["${words.upper(n)}"] = ${ruby(v)}\n`, option: (n, v) => `brew 'a', ${words.snake(n)}: ${ruby(v)}\n` },
    value: { constant: (v) => `THING = ${ruby(v)}\n` },
    command: { system: (v) => `system ${ruby(v)}\n` },
    note: { above: (v) => `# ${v}\nbrew 'a'\n`, after: (v) => `brew 'a' # ${v}\n` },
  },
  podfile: {
    more: [
      file('ENV set and read with a value in its place', (x, y, z) => `ENV['TOKEN'] ||= "${x}"\nA = ENV.fetch('TOKEN', '${y}')\nB = ENV['TOKEN'] || '${z}'\nC = ENV.fetch('PORT', '8080')\n`, ['8080'], 3),
    ],
    before: ['KEY_DIR=./keys node a.js', 'TOKEN_TTL=3607 node a.js'],
    name: 'a.podfile',
    setting: { constant: (n, v) => `${words.upper(n)} = ${ruby(v)}\n`, ENV: (n, v) => `ENV["${words.upper(n)}"] = ${ruby(v)}\n`, option: (n, v) => `target 'A' do\n  pod 'a', :${words.snake(n)} => ${ruby(v)}\nend\n` },
    value: { constant: (v) => `THING = ${ruby(v)}\n` },
    command: { system: (v) => `system ${ruby(v)}\n` },
    note: { above: (v) => `target 'A' do\n  # ${v}\n  pod 'a'\nend\n` },
  },
  pyrequirements: {
    name: 'a.in',
    lacks: { setting: 'it names packages, not settings', command: 'it runs nothing' },
    value: { address: (v) => `pkg @ ${v}\n` },
    skip: notHttps,
    note: { after: (v) => `flask==1.0 # ${v}\n`, above: (v) => `# Web\n# ${v}\nflask==1.0\n` },
  },
  redirects: {
    name: 'a.redirects',
    setting: { query: (n, v) => `/a ${words.snake(n)}=${v} /b 301\n`, cookie: (n, v) => `/a /b 301 Cookie=${words.snake(n)}=${v}\n` },
    hides: ['cookie'],
    value: { destination: (v) => `/a ${v} 301\n` },
    skip: notHttps,
    lacks: { command: 'it answers requests and runs nothing' },
    note: { above: (v) => `# ${v}\n/a /b 301\n` },
  },
  renovate: {
    floor: 'renovate host',
    name: 'renovate.json',
    setting: { 'host rule': (n, v) => json({ extends: ['config:recommended'], hostRules: [{ matchHost: 'example.com', [words.camel(n)]: v }] }) },
    value: { 'package rule': (v) => json({ extends: ['config:recommended'], packageRules: [{ matchPackageNames: ['a'], groupName: v }] }) },
    lacks: { command: 'its commands are not shown' },
    note: { description: (v) => json({ extends: ['config:recommended'], packageRules: [{ matchPackageNames: ['a'], labels: [v] }] }) },
  },
  turbo: {
    name: 'turbo.json',
    more: [file('the names of variables it passes on', () => json({ globalPassThroughEnv: ['API_TOKEN', 'DB_HOST'], tasks: { build: { outputs: ['dist'] } } }), ['API_TOKEN, DB_HOST'], 0)],
    lacks: { setting: 'a variable is shown by its name alone', command: 'it shows no command', note: 'its comments are not shown' },
    value: { dependency: (v) => json({ globalDependencies: [v], tasks: { build: { outputs: ['dist'] } } }) },
  },
  vercel: {
    name: 'vercel.json',
    setting: { header: (n, v) => vercelHeader(words.header(n), v), condition: (n, v) => vercel({ redirects: [{ source: '/a', destination: '/b', has: [{ type: 'query', key: words.snake(n), value: v }] }] }) },
    value: { header: (v) => vercelHeader('X-Thing', v) },
    command: { build: (v) => vercel({ buildCommand: v }) },
    lacks: { note: 'the format has no comments' },
  },
  firebase: {
    name: 'firebase.json',
    setting: { header: (n, v) => firebase({ headers: [{ source: '/', headers: [{ key: words.header(n), value: v }] }] }) },
    value: { header: (v) => firebase({ headers: [{ source: '/', headers: [{ key: 'X-Thing', value: v }] }] }) },
    command: { predeploy: (v) => firebase({}, { source: 'f', predeploy: [v] }) },
    lacks: { note: 'its comments are not shown' },
  },
  gomod: {
    before: ['password: required', 'See https://example.com/docs/auth?page=2', 'Run npm run token:refresh first', 'Run rake db:password:reset', 'The API key: see the wiki', 'One key: value pair on each line'],
    name: 'a.mod',
    lacks: { setting: 'it names modules, not settings', value: 'a module is a path and a version', command: 'it runs nothing' },
    note: { after: (v) => `module example.com/a\n\nrequire example.com/b v1.0.0 // ${v}\n` },
  },
  editorconfig: {
    name: 'a.editorconfig',
    more: [file('a naming rule for private fields', () => '[*.cs]\ndotnet_naming_symbols.private_fields.applicable_kinds = field7\n', ['field7'], 0)],
    setting: { property: (n, v) => `[*]\n${words.snake(n)} = ${v}\n` },
    value: { property: (v) => `[*]\napp_thing = ${v}\n` },
    lacks: { command: 'it runs nothing' },
    note: { above: (v) => `# ${v}\n[*]\nindent_size = 2\n` },
  },
  codeowners: {
    name: 'a.codeowners',
    lacks: { setting: 'it names files and people, not settings', value: 'a line is a path and its owners', command: 'it runs nothing' },
    note: { above: (v) => `# ${v}\n/docs @acme/writers\n`, after: (v) => `/docs @acme/writers # ${v}\n` },
  },
  securitytxt: {
    name: 'a.securitytxt',
    setting: { field: (n, v) => `Contact: mailto:a@example.com\n${words.pascal(n)}: ${v}\n` },
    value: { field: (v) => `Contact: mailto:a@example.com\nThing: ${v}\n` },
    lacks: { command: 'it runs nothing', note: 'its comments are not shown' },
  },
  sitemap: {
    name: 'a.sitemap',
    lacks: { setting: 'it lists addresses, not settings', command: 'it runs nothing', note: 'its comments are not shown' },
    value: { address: (v) => `<?xml version="1.0"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${xml(v)}</loc></url></urlset>\n` },
    skip: notHttps,
  },
  tsconfig: {
    name: 'tsconfig.json',
    setting: { option: (n, v) => json({ compilerOptions: { [words.camel(n)]: v }, include: ['src'] }) },
    value: { option: (v) => json({ compilerOptions: { appThing: v }, include: ['src'] }) },
    lacks: { command: 'it runs nothing' },
    note: { above: (v) => `{\n  "compilerOptions": {\n    // ${v}\n    "strict": true\n  }\n}\n` },
  },
  eslintrc: {
    name: '.eslintrc.json',
    setting: { 'rule option': (n, v) => json({ root: true, rules: { 'no-console': ['warn', { [words.camel(n)]: v }] } }) },
    value: { 'rule option': (v) => json({ root: true, rules: { 'no-console': ['warn', { appThing: v }] } }) },
    lacks: { command: 'it runs nothing', note: 'its comments are not shown' },
  },
  prettierrc: {
    name: '.prettierrc.json',
    setting: { option: (n, v) => json({ semi: false, [words.camel(n)]: v }) },
    value: { option: (v) => json({ semi: false, appThing: v }) },
    lacks: { command: 'it runs nothing', note: 'its comments are not shown' },
  },
};

export const PLACES = ['setting', 'value', 'command', 'note'];
/** What is written in each place: the secrets, and the ordinary values. */
export const CASES = {
  setting: { secret: SECRET_NAMES, plain: PLAIN_NAMES },
  value: { secret: [...SECRET_VALUES, ...SECRET_SHAPES], plain: PLAIN_VALUES },
  command: { secret: SECRET_COMMANDS, plain: PLAIN_COMMANDS },
  note: { secret: [...SECRET_NOTES, ...SECRET_SHAPES], plain: PLAIN_NOTES },
};
