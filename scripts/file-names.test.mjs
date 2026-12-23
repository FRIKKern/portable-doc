// Files open by the names they have. NAMES and the lists below come from the file trees of open projects of many kinds
// (some 34 of them, names only, a project's own name taken out); a few that projects do not commit, such as id_rsa and
// crontab, are the names their own tools give. What stands in the files is made up. Each is opened as the playground's
// Open file and folder open it, and as portable-doc import reads it, and what is asked is which import took it: what an
// import makes of a file has its own tests. A settings format with no name here fails, so a new one gets its names
// (packages/cli/file-names.js) the day its file lands.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { run as cli } from '../packages/cli/commands/import.js';
import { run as append } from '../packages/cli/commands/append.js';
import { run as convert } from '../packages/cli/commands/convert.js';
import { FILE_NAMES, MAYBE_NAMES, givesSecret, looksLikeSettings, plainName, readName, withoutNumber } from '../packages/cli/file-names.js';
import { INPUT_FORMATS, formatOf, whyNotRead } from '../packages/cli/import-formats.js';
import { secondDoc } from './playground/compare.js';
import { readFolder } from './playground/folder.js';
import { WAYS_IN } from './playground/ways-in.js';
import { plant } from './fixtures/import-secrets/planted.mjs';

const dir = fileURLToPath(new URL('./fixtures/import-secrets/', import.meta.url));
const AS_WRITTEN = JSON.parse(fs.readFileSync(path.join(dir, 'as-written.json'), 'utf8'));
const FIXTURES = fs.readdirSync(dir).sort();
const SETTINGS = INPUT_FORMATS.filter((row) => row.read && !Object.hasOwn(AS_WRITTEN, row.id));

const NAMES = {
  brewfile: ['Brewfile', '.Brewfile'],
  bruno: ['users/get-user.bru', 'users/folder.bru'],
  caddyfile: ['Caddyfile', 'Caddyfile.dev', 'caddy/Caddyfile'],
  codeowners: ['CODEOWNERS', '.github/CODEOWNERS'],
  composer: ['composer.json'],
  crontab: ['crontab', 'cron.d/backup', 'root.crontab', 'crontab.bak'],
  csproj: ['Web.API.csproj', 'src/Tests.csproj'],
  dockerfile: ['Dockerfile', 'dockerfile', 'Dockerfile.dev', 'Dockerfile.bun', 'Dockerfile.java', 'Dockerfile_windows', 'Dockerfile-alpine.template', 'Dockerfile.go', 'Dockerfile.py', 'Dockerfile.js', 'Dockerfile copy', 'Dockerfile (1)', 'api-Dockerfile', 'web_Dockerfile', 'prod.Dockerfile', 'proxy.dockerfile', 'tests.Containerfile', 'Containerfile'],
  dotenv: ['.env.example', '.env.local.example', '.env.production.sample', '.env.template', '.env.development.sample', 'db.env', 'app.env', '.env.web.example', 'env.example', '.env.example.bak', '.env.example copy', '.dev.vars.example', 'prod.env.bak'],
  editorconfig: ['.editorconfig'],
  eslintrc: ['.eslintrc', '.eslintrc.json'],
  firebase: ['firebase.json'],
  gemfile: ['Gemfile', 'Gemfile.next', 'docs/Gemfile'],
  gomod: ['go.mod'],
  har: ['page.har'],
  http: ['requests.http', 'Web.API.http', 'users.rest'],
  insomnia: ['insomnia-v4.json'],
  makefile: ['Makefile', 'makefile', 'GNUmakefile', 'Makefile.common', 'makefile.msvc', 'docs.mk', 'justfile', 'Justfile'],
  nginx: ['nginx.conf', 'nginx/default.conf', 'nginx.sample.conf', 'nginx.conf.template', 'docker/nginx.conf', 'nginx_login_only.conf', 'conf.d/site.conf', 'sites-available/default', 'web-nginx.conf.tpl', 'nginx.conf.erb', 'nginx.conf.2', 'site.conf', 'sites-available/example.org', 'sites-enabled/www.example.org', 'sites-available/example.org.bak', 'example.org'],
  packagejson: ['package.json', 'apps/web/package.json'],
  podfile: ['Podfile', 'ios/Podfile', 'Podfile-next'],
  pom: ['pom.xml', 'backend/pom.xml'],
  postman: ['api.postman_collection.json'],
  prettierrc: ['.prettierrc', '.prettierrc.json'],
  pyrequirements: ['requirements.txt', 'requirements_test.txt', 'requirements.example.txt', 'requirements/mysql.txt', 'mysql.txt', 'constraints.txt', 'requirements.in', 'requirements-dev.txt'],
  redirects: ['_redirects', 'public/_redirects'],
  renovate: ['renovate.json', '.github/renovate.json', 'renovate.json5', '.renovaterc'],
  securitytxt: ['security.txt', '.well-known/security.txt'],
  sitemap: ['sitemap.xml', 'sitemap_index.xml'],
  systemd: ['server.service', 'worker@.service', 'server.socket'],
  terraform: ['main.tf', 'variables.tf', 'main.tf.example'],
  tsconfig: ['tsconfig.json', 'tsconfig.build.json', 'tsconfig.app.json'],
  turbo: ['turbo.json'],
  vercel: ['vercel.json'],
};
// .env files that are no example: the dotenv import takes them, and says why it reads none of it.
const REAL_ENV = ['.env', '.env.local', '.env.production', '.env.development', '.env.development.local', '.env.test', '.env.staging', '.env.preview', '.env copy', '.env (1)', '.env - Copy', '.env~', '.env ', '.env.1', '.env.local.bak', '.env-prod', 'env', 'env.local', '.dev.vars', '.dev.vars.production'];
// Settings files, key files, code and data no format reads, and copies and templates of them.
const UNREAD = [
  'docker-compose.yml', 'compose.yaml', '.gitlab-ci.yml', 'values.yaml', 'config.toml', 'pyproject.toml', 'application.properties', 'gradle.properties', 'build.gradle', 'setup.cfg', 'php.ini', 'my.cnf', '.npmrc', 'npmrc', '.yarnrc', '.netrc', '.pypirc', '.htpasswd', '.htaccess', '.envrc',
  'terraform.tfvars', 'prod.auto.tfvars', 'terraform.tfstate', 'appsettings.json', 'appsettings.Development.json', 'credentials.json', 'service-account.json', 'secrets.json', 'tomcat-users.xml', 'settings-docker.xml', 'web.config', 'server.key', 'cert.pem', 'id_rsa', 'id_ed25519', '.aws/credentials', 'credentials.txt', 'secrets', 'redis.conf', 'hosts', 'Jenkinsfile',
  'database.yml.example', 'config.yaml.sample', 'parameters.yml.dist', 'docker-compose.yml.bak', 'docker-compose.yml~', 'docker-compose.yml.', 'compose.yaml ', 'settings.yaml copy', 'settings.yaml (1)', 'app.yml.j2', 'values.yaml.gotmpl', 'config.yml.example.bak', '.npmrc.example', '.npmrc.bak', '.envrc.example', 'id_rsa.old', 'site.conf.example', 'Makefile.txt', 'main.tf.txt', 'config.yml.txt', '.htaccess.txt', 'htaccess.txt', 'web.config.txt', 'docker-compose.yml.1', 'redis.conf.2', 'config.yml.20240101', 'config.yml.2024-01-01.bak', '.pgpass.1',
  'apikey', 'postgres-passwd', 'db_password_file', 'secret_key_base', 'shadow', 'msmtprc', 'rootkey.csv', 'accessKeys.csv', 'new_user_credentials.csv', 'Passwords.csv',
  'main.go', 'config.js', 'settings.py', 'photo.png', 'gemfile.rb', 'podfile.ts', 'makefile.go', 'codeowners.js',
];
// Ordinary texts and documents, some with a name near a settings file's. They open as what their ending says, or as Markdown.
const TEXTS = ['README', 'LICENSE', 'NOTICE', 'CHANGELOG', 'OWNERS', 'notes', 'notes.txt', 'notes.txt.bak', 'notes.2024', 'minutes.2024-03-01', '1. Introduction', 'St. Olav', 'v1.2 notes', 'README.en', 'README.Debian', 'INSTALL.unix', 'notes.txt.1', 'analysis.Rmd', 'a.mkdown', 'LICENSE.MIT', 'COPYING.LESSER', 'post.markdoc', 'dockerfiles.md', 'Dockerfile.md', 'gemfile.md', 'requirements.md', 'makefile-cheat-sheet.md', 'nginx-ingress.md', 'env.mdx', 'secrets.md', '.env.md'];
// Documents whose names begin as a settings file's: the ending wins.
const DOCS = { asciidoc: ['Dockerfile.adoc'], bibtex: ['makefile.bib'], html: ['nginx.conf.html'], man: ['crontab.1', 'crontab.5', 'nginx.conf.5', 'resolv.conf.5'], markdown: ['.env.example.md'], notebook: ['Dockerfile-lesson.ipynb', 'makefile.ipynb'], opml: ['dockerfile.opml'], org: ['Makefile.org'], rst: ['Dockerfile.rst'], rtf: ['podfile.rtf'], textile: ['makefile.textile', 'passwords.textile'], typst: ['makefile.typ'], wikitext: ['crontab.wiki', 'Secrets.wiki'] };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-file-names-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const put = (name, text) => {
  const file = path.join(fs.mkdtempSync(path.join(tmp, 'f-')), name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
/** One file as portable-doc import reads it: { code, out, err }. */
async function imported(name, text) {
  const said = { out: '', err: '' };
  const code = await cli([put(name, text)], { stdout: (t) => (said.out += t), stderr: (t) => (said.err += t) });
  return { code, ...said };
}
const inFolder = (name, text) => ({ name: path.basename(name), size: text.length, webkitRelativePath: `picked/${name}`, text: async () => text });
// As the page opens a file: by its own name, with no folder.
const opened = (name, text) => WAYS_IN.file(new File([text], path.basename(name)));
/** The made-up text for a format. A justfile and a Makefile are one format, with a text each. */
const sample = (id, name = '') => plant(fs.readFileSync(path.join(dir, (/just/i.test(name) && FIXTURES.find((f) => f.endsWith('.just'))) || FIXTURES.find((f) => f.startsWith(`${id}.`)) || FIXTURES.find((f) => f.startsWith(`${id}-`))), 'utf8'));
/** What the format's own import makes of a text, as a doc's blocks: the same three ways in must give. */
const blocksOf = (json) => JSON.parse(json).blocks;

test('every settings format has names files really have', () => {
  assert.deepEqual(Object.keys(NAMES).sort(), SETTINGS.map((row) => row.id).sort(), 'Fix: give the format its usual file names in packages/cli/file-names.js, and list real ones in NAMES here');
  for (const [id, names] of Object.entries(NAMES)) assert.ok(names.length > 0, id);
});

for (const [id, names] of Object.entries(NAMES)) {
  test(`${id} files open by their usual names, in the page, in a folder and from the command line`, async () => {
    for (const name of names) {
      const text = sample(id, name);
      const row = formatOf(name, text);
      assert.equal(row?.id, id, name);
      // The page has no folder: a name that rests on one is opened there by its text.
      const page = await opened(name, text);
      assert.equal(page.error, undefined, name);
      const folder = await readFolder([inFolder(name, text)]);
      assert.equal(folder.docs.length, 1, `${name} in a folder: ${folder.message}`);
      const command = await imported(name, text);
      assert.equal(command.code, 0, `${name}: ${command.err}`);
      // The format took it: each way in gives the blocks its own read gives.
      const read = JSON.parse(JSON.stringify(row.read(text, { name: readName(path.basename(name)) }).doc.blocks));
      for (const [where, out] of [['the page', page.text], ['a folder', folder.docs[0].text], ['the command line', command.out]]) assert.ok(isDeepStrictEqual(blocksOf(out), read), `${name} in ${where} is not read as ${id}`);
    }
  });
}

test('upper and lower case are one', () => {
  for (const [id, names] of Object.entries(NAMES)) for (const name of names) for (const other of [name.toLowerCase(), name.toUpperCase()]) assert.equal(formatOf(other, sample(id, name))?.id, id, other);
});

test('a usual name is enough, whatever a format would think of the text', () => {
  for (const [id, names] of Object.entries({ brewfile: ['Brewfile'], caddyfile: ['Caddyfile'], codeowners: ['CODEOWNERS'], composer: ['composer.json'], crontab: ['crontab'], dockerfile: ['Dockerfile', 'Containerfile'], dotenv: ['.env.example', '.dev.vars'], editorconfig: ['.editorconfig'], firebase: ['firebase.json'], gemfile: ['Gemfile'], gomod: ['go.mod'], makefile: ['Makefile', 'GNUmakefile', 'justfile'], nginx: ['nginx.conf'], packagejson: ['package.json'], podfile: ['Podfile'], pom: ['pom.xml'], prettierrc: ['.prettierrc', '.prettierrc.json'], redirects: ['_redirects'], renovate: ['renovate.json', 'renovate.json5', '.renovaterc'], tsconfig: ['tsconfig.json'], turbo: ['turbo.json'], vercel: ['vercel.json'] })) {
    for (const name of names) assert.equal(formatOf(name, '{ "harbour": 1 }')?.id, id, name);
  }
  // A requirements file with no versions in it is known by its name; the same text in another .txt is a text.
  for (const name of ['requirements.txt', 'requirements-dev.txt', 'requirements/web.txt', 'constraints.txt']) assert.equal(formatOf(name, 'harbour\n')?.id, 'pyrequirements', name);
  assert.equal(formatOf('notes.txt', 'harbour\n')?.id, 'text');
  for (const id of [...Object.keys(FILE_NAMES), ...MAYBE_NAMES.map((one) => one.id)]) assert.ok(NAMES[id], `Fix: list real names of ${id} in NAMES here`);
});

test('what says that a file is a copy or a template comes off its name first, one after the other', () => {
  for (const [name, plain] of [['a/Config.yml.example.bak', 'a/config.yml'], ['.env.local', '.env'], ['Dockerfile copy 2', 'dockerfile'], ['x.toml (1)', 'x.toml'], ['x.yml~', 'x.yml'], ['x.yml. ', 'x.yml'], ['notes', 'notes'], ['.bak', '.bak'], ['example', 'example'], ['a/.local', 'a/.local'], ['x.yml.1', 'x.yml.1']]) assert.equal(plainName(name), plain, name);
  // Whatever holds for a name holds for its copies.
  const ends = ['.example', '.sample', '.dist', '.template', '.bak', '.old', '.orig', '.j2', '.erb', '~', ' copy', ' (1)', '.example.bak', '.dist.old~'];
  for (const [id, names] of Object.entries(NAMES)) for (const name of names) for (const end of ends) assert.equal(formatOf(name + end, sample(id, name))?.id, id, name + end);
  for (const name of ['compose.yml', '.npmrc', 'id_rsa', 'app.properties', 'tomcat-users.xml', 'main.go']) for (const end of ends) assert.ok(whyNotRead(name + end, 'harbour'), name + end);
});

test('a number or a date at the end is a copy too, where a name with an ending is left, and a manual page keeps its own', () => {
  for (const [name, plain] of [['a/x.yml.1', 'a/x.yml'], ['x.yml.20240101', 'x.yml'], ['x.yml-2024-01-01', 'x.yml'], ['.npmrc.2', '.npmrc'], ['x.yml.1.bak.2', 'x.yml'], ['notes.2024', 'notes.2024'], ['v1.2.3', 'v1.2.3'], ['notes-2', 'notes-2']]) assert.equal(withoutNumber(name), plain, name);
  const page = '.TH HARBOUR 5\n.SH NAME\nharbour \\- the tide\n';
  assert.equal(formatOf('nginx.conf.5', page)?.id, 'man');
  assert.equal(formatOf('main.tf.1', sample('terraform'))?.id, 'terraform');
  assert.equal(formatOf('nginx.conf.5', sample('nginx'))?.id, 'nginx');
});

test('a reader is given the name without what says it is a copy, and keeps what says it is an example', () => {
  for (const [name, given] of [['.env copy', '.env'], ['a/.env (1)', 'a/.env'], ['.env~', '.env'], ['.env.example copy', '.env.example'], ['env', '.env'], ['.dev.vars', '.env'], ['.dev.vars.staging', '.env.staging'], ['.dev.vars.example', '.dev.vars.example'], ['.env-sample', '.env-sample'], ['Dockerfile.prod', 'Dockerfile.prod'], ['Dockerfile copy', 'Dockerfile'], ['notes.md', 'notes.md']]) assert.equal(readName(name), given, name);
});

test('an ending a document format reads wins over a name that begins as a settings file', () => {
  for (const [id, names] of Object.entries(DOCS)) for (const name of names) {
    const text = id === 'man' ? '.TH HARBOUR 5\n.SH NAME\nharbour \\- the tide\n' : 'The tide.\n';
    assert.equal(formatOf(name, text)?.id, id, name);
    assert.equal(whyNotRead(name, text), undefined, name);
  }
  // For every such ending of the table, not only these.
  const settings = new Set([...Object.keys(FILE_NAMES), ...MAYBE_NAMES.map((one) => one.id)]);
  let seen = 0;
  for (const row of INPUT_FORMATS.filter((one) => !one.folder && !one.root && !settings.has(one.id))) for (const end of row.ends) for (const start of ['Dockerfile', 'makefile', 'crontab', 'Gemfile', 'nginx.conf', '.env']) {
    seen++;
    const got = formatOf(`${start}.${end}`, 'The tide.\n');
    assert.ok(got && !settings.has(got.id), `${start}.${end} is read as ${got?.id}`);
  }
  assert.ok(seen > 100, `${seen}`);
});

test('a name that rests on its folder is asked for its text', async () => {
  // A line that would not tell by itself: the folder does, over the ending too.
  for (const name of ['nginx/gzip.conf', 'sites-available/example.org']) {
    assert.equal(formatOf(name, 'gzip on;\n')?.id, 'nginx', name);
    assert.equal((await imported(name, 'gzip on;\n')).code, 0, name);
    assert.equal((await readFolder([inFolder(name, 'gzip on;\n')])).docs.length, 1, name);
  }
  assert.ok((await opened('gzip.conf', 'gzip on;\n')).error);
  // Another server's file with an address for a name is no Org file.
  assert.ok((await opened('example.org', '<VirtualHost *:80>\n  ServerName harbour\n</VirtualHost>\n')).error);
  assert.equal((await opened('example.org', '* Harbour\n\nThe tide.\n')).error, undefined);
  for (const [name, text] of [['sites-available/000-default.conf', '<VirtualHost *:80>\n  ServerName harbour\n</VirtualHost>\n'], ['conf.d/worker.conf', '[program:worker]\ncommand=run\n'], ['conf.d/postgres.conf', 'port = 5432\nlevel = 3\n'], ['sites-enabled/default', '<VirtualHost *:80>\n</VirtualHost>\n']]) {
    assert.equal(formatOf(name, text), undefined, name);
    assert.equal((await imported(name, text)).code, 2, name);
    assert.equal((await readFolder([inFolder(name, text)])).docs.length, 0, name);
  }
});

test('an .env file that is no example goes to the dotenv import too', async () => {
  for (const name of REAL_ENV) {
    assert.equal(formatOf(name, '')?.id, 'dotenv', name);
    const page = await opened(name, sample('dotenv'));
    assert.ok(page.notes.notices.some((n) => n.code === 'dotenv_refused'), name);
    assert.equal(blocksOf(page.text).length, 0, name);
    assert.equal(blocksOf((await imported(name, sample('dotenv'))).out).length, 0, name);
  }
});

const KIND = 'it is a settings file, or a kind that is not read here';
const HELP = ' If it is ordinary text with no passwords or keys in it, give it a name that ends in .md.';

test('a file no format takes is refused in plain words, on every way in, unless its format is named', async () => {
  const text = 'services:\n  web:\n    image: harbour\n';
  const doc = put('doc.json', '{ "blocks": [] }');
  for (const name of UNREAD) {
    const own = path.basename(name);
    if (!name.includes('/')) {
      assert.deepEqual(await opened(name, text), { error: `${own} is not opened: ${KIND}.${HELP}`, unread: true });
      assert.deepEqual(secondDoc(text, name), { error: `${own} is not opened: ${KIND}.${HELP}` });
    }
    const command = await imported(name, text);
    assert.deepEqual([command.code, command.out], [2, ''], name);
    assert.ok(command.err.endsWith(`not read: ${KIND}; --from names its format, and --from markdown takes ordinary text as it is\n`), command.err);
    const added = { out: '', err: '' };
    assert.equal(await append([doc, '--from', put(name, text)], { stdout: (t) => (added.out += t), stderr: (t) => (added.err += t) }), 2, name);
    assert.ok(added.err.endsWith(`not read: ${KIND}; --format markdown takes ordinary text as it is\n`), added.err);
    assert.equal((await readFolder([inFolder(name, text)])).docs.length, 0, name);
    // A .json file is a doc to convert, so it is refused as one that is not.
    let said = '';
    const code = await convert([put(name, text), path.join(tmp, 'out.html')], { stdout() {}, stderr: (t) => (said += t) }).catch((error) => ((said = error.message), 2));
    assert.ok(code !== 0 && (plainName(name).endsWith('.json') || said.includes(`not read: ${KIND}`)), `${name}: ${said}`);
  }
  const taken = { out: '' };
  assert.equal(await cli([put('compose.yaml', text), '--from', 'markdown'], { stdout: (t) => (taken.out += t), stderr() {} }), 0);
  assert.ok(taken.out.includes('harbour'));
});

test('append takes no settings file for a text, and names what it is', async () => {
  const doc = put('doc.json', '{ "blocks": [] }');
  for (const name of ['main.tf', 'db.env', 'prod.Dockerfile', 'Dockerfile', 'site.nginx', 'root.crontab', 'docs.mk']) {
    let err = '';
    assert.equal(await append([doc, '--from', put(name, 'harbour = 1\n')], { stdout() {}, stderr: (t) => (err += t) }), 2, name);
    assert.match(err, /not read: it is a file of another kind \(.+\), which is not read here/, name);
  }
});

test('a web address goes by the name in it, and by its text when there is none', async () => {
  const fetched = async (href, body) => {
    let err = '';
    const fetch = async () => new Response(body, { headers: { 'content-type': 'text/plain' } });
    const code = await cli([href, '-o', path.join(fs.mkdtempSync(path.join(tmp, 'u-')), 'out.json')], { fetch, stdout() {}, stderr: (t) => (err += t) });
    return { code, err };
  };
  for (const href of ['https://harbour.example/', 'https://harbour.example/docs/', 'https://harbour.example/notes', 'https://harbour.example/%2Eenv.local', 'https://harbour.example/config%2Eyml']) {
    const { code, err } = await fetched(href, 'HOST = localhost\nLEVEL = 3\n');
    assert.equal(code, 2, href);
    assert.match(err, /not read: it .+; save it and import the file/, href);
  }
  assert.equal((await fetched('https://harbour.example/config%2Eyml', '# Harbour\n')).code, 2);
  for (const href of ['https://harbour.example/', 'https://harbour.example/harbour.example/', 'https://harbour.example/README', 'https://harbour.example/my%20notes.md', 'https://harbour.example/page.mdx', 'https://harbour.example/v1.2/']) assert.equal((await fetched(href, '# Harbour\n\nThe tide.\n')).code, 0, href);
  assert.equal(await append([put('doc.json', '{ "blocks": [] }'), '--from', put('page.mdx', '# Harbour\n')], { stdout() {}, stderr() {} }), 0);
});

test('JSON and XML open when they are a doc or a format that is read, and not otherwise', async () => {
  const doc = '{\n  "title": "Harbour",\n  "blocks": [{ "type": "divider" }]\n}\n';
  for (const name of ['notes.json', 'auth.json', 'secrets.json', 'package.json', 'saved', 'renovate.json5']) {
    const page = await opened(name, doc);
    assert.equal(page.error, undefined, name);
    assert.ok(page.text.includes('Harbour'), name);
  }
  // A list of blocks, and a doc somebody is in the middle of writing.
  for (const text of ['[{ "type": "divider" }]', '{ "title": "Harbour", "blocks": [{ "type": ']) assert.equal((await opened('half.json', text)).error, undefined, text);
  for (const [name, text] of [['data.json', '{ "harbour": 1 }'], ['data', '{ "harbour": 1 }'], ['deep.json', '{ "harbour": { "blocks": [] } }'], ['list.json', '[{ "harbour": 1 }]'], ['kinds.json', '[{ "type": "harbour" }, 2]'], ['beans.xml', '<beans><bean id="harbour"/></beans>']]) assert.match((await opened(name, text)).error, /is not opened: it is a settings file/, name);
});

test('a folder says which files were settings or keys, apart from those it could not read', async () => {
  const { message, docs } = await readFolder([inFolder('a.md', 'The tide.\n'), inFolder('appsettings.json', '{ "harbour": 1 }'), inFolder('level.txt', 'A = 1\nB = 2\n')]);
  assert.equal(docs.length, 1);
  assert.equal(message, 'Left out 2 files that are not read here, such as settings, keys or data (appsettings.json, level.txt).');
});

test('a file with no ending, or .txt, is refused when it looks like settings, a password or a key, and is a text otherwise', async () => {
  const settings = '# the server\nHOST = localhost\nLEVEL = 3\nPORT=8080\n';
  const login = 'The harbour.\n\nhost: localhost\npassword: Synth9pwQ\n';
  const key = `${['-----BEGIN ', 'OPENSSH PRIVATE KEY-----'].join('')}\nSynthbody\n`;
  const looks = `it looks like settings, or a line in it looks like a password or a key.${HELP}`;
  for (const name of ['server', 'settings.txt', 'notes.2024']) {
    for (const [text, why] of [[settings, looks], [login, looks], [key, 'it holds a private key.'], ['apiVersion: v1\nkind: Harbour\n', looks], ['<VirtualHost *:80>\n  ServerName harbour\n</VirtualHost>\n', looks], ['h\0a\0r\0b\0', 'it is not UTF-8 text.']]) {
      assert.equal((await opened(name, text)).error, `${name} is not opened: ${why}`);
      assert.equal((await imported(name, text)).code, 2, name);
    }
  }
  // A file that says it is Markdown is Markdown.
  assert.equal(whyNotRead('slides.md', '---\nmarp: true\n---\n\n# Harbour\n', INPUT_FORMATS.filter((row) => row.id === 'markdown')), undefined);
  for (const name of ['notes.md', 'env.markdown']) assert.ok((await opened(name, settings)).text.includes('localhost'), name);
  const note = '# Harbour\n\nThe tide turns twice a day.\n\nMail = ask Ada\n\n- one\n- two\n';
  // Texts that begin as JSON or a list might.
  for (const text of ['[ ] buy milk\n[x] The tide turns twice a day.\n', '[Verse 1]\nThe tide turns twice a day.\n', '[1] Ada, The tide turns twice a day.\n', '[2024-01-01 10:00] The tide turns twice a day.\n', '{Enter Ada}\nThe tide turns twice a day.\n', '[![Build](b.svg)](b)\n\nThe tide turns twice a day.\n']) for (const name of ['README', 'notes', 'todo.txt']) {
    assert.ok(JSON.stringify(blocksOf((await opened(name, text)).text)).includes('The tide turns twice a day.'), `${name}: ${text}`);
    assert.ok((await imported(name, text)).out.includes('The tide turns twice a day.'), `${name}: ${text}`);
    assert.ok(secondDoc(text, name).doc, `${name}: ${text}`);
  }
  for (const name of TEXTS) {
    const page = await opened(name, note);
    assert.equal(page.error, undefined, name);
    assert.ok(page.text.includes('The tide turns twice a day.'), name);
    const command = await imported(name, note);
    assert.equal(command.code, 0, `${name}: ${command.err}`);
    assert.ok(command.out.includes('The tide turns twice a day.'), name);
  }
});

test('what looks like settings', () => {
  for (const text of ['A=1\n', 'A=1\nB=2\n', 'export A=1\nexport B="2"\n\n# c\n', '[db]\nuser = a\nlevel = b\n', 'a.b.c = 1\nd-e = 2\nsome words here\n', '//harbour.example/:level=1\n']) assert.ok(looksLikeSettings(text), text);
  for (const text of ['', 'Name: Ada\nTown: Bergen\n', 'A = 1\nB = 2\nThe harbour.\nThe tide.\nThe town.\n', 'if (a == b) then\nx == y\n', '# Title\n\nText with a = b in it.\n\nMore.\n', '# Tides\n\nHigh = noon\nLow = six\nThat is all.\nThe town sleeps.\n']) assert.ok(!looksLikeSettings(text), text);
});

test('what looks like a password or a key: a line with such a name, then : or = and a value', () => {
  for (const line of ['password: Synth9pwQ', 'Password: Synth9pwQ', '  db_password: "Synth9pwQ"', '- DB_PASSWORD=Synth9pwQ', '"apiKey": "Synth9pwQ",', 'API key: Synth9pwQ', 'access_key_id = Synth9pwQ', '**Token:** Synth9pwQ', 'export NPM_TOKEN=Synth9pwQ', 'client-secret: Synth9pwQ', 'DB_PWD: Synth9pwQ', 'web1 host=h db_password=Synth9pwQ', '<user name="a" password="Synth9pwQ"/>', 'see https://ada:Synth9pwQ@harbour.example/', 'curl -u ada:Synth9pwQ harbour.example', 'machine harbour login ada password Synth9pwQ', 'SMTP_PASS: Synth9pwQ', 'pass: Synth9pwQ', 'pw: Synth9pwQ', 'Passord: Synth9pwQ', '1. Password: Synth9pwQ', 'Password (admin): Synth9pwQ', 'client-key-data: Synth9pwQ', 'requirepass Synth9pwQ', '  SetEnv DB_PASSWORD Synth9pwQ', 'HashedControlPassword Synth9pwQ', '<add key="DbPassword" value="Synth9pwQ"/>']) assert.ok(givesSecret(`The harbour.\n\n${line}\nThe tide.\n`), line);
  for (const line of ['Name: Ada', 'Keywords: sea, tide', 'Author: Ada', 'max_tokens: 5', 'The key: a small one', 'Password:', 'password: ""', 'token == other', 'Keyboard = Norwegian', 'The word password means a word to pass.', 'see https://harbour.example:8080/a@b', 'the token is lost', 'compass: north', 'Token ring', 'Bypass: the old road', 'Password reset']) assert.ok(!givesSecret(`The harbour.\n\n${line}\nThe tide.\n`), line);
});
