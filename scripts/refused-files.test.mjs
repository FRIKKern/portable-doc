// Files that are not read (packages/cli/refused-files.js): settings and key files that no format reads by their name, code, and
// texts that look like settings, a password or a key. Each is opened as the playground opens it (Open file, a folder, compare)
// and as import, append and convert read it. Which format reads a file is not asked here: what is not refused is read as ever.
// The names come from the file trees of open projects, a project's own name taken out; what stands in the files is made up.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { run as append } from '../packages/cli/commands/append.js';
import { run as convert } from '../packages/cli/commands/convert.js';
import { importText, run as cli, runFolder, usage } from '../packages/cli/commands/import.js';
import { INPUT_FORMATS, formatOf } from '../packages/cli/import-formats.js';
import { SETTINGS, fileWord, givesSecret, looksLikeSettings, plainName, shellWord, whyNotRead } from '../packages/cli/refused-files.js';
import { secondDoc } from './playground/compare.js';
import { readFolder } from './playground/folder.js';
import { WAYS_IN } from './playground/ways-in.js';

const AS_WRITTEN = JSON.parse(fs.readFileSync(new URL('./fixtures/import-secrets/as-written.json', import.meta.url), 'utf8'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-refused-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const put = (name, text) => {
  const file = path.join(fs.mkdtempSync(path.join(tmp, 'f-')), name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};
const DOC = put('doc.json', '{ "blocks": [] }');
/** One command's answer: { code, out, err }; a usage error's message is its err. */
async function ran(command, args, io = {}) {
  const said = { out: '', err: '' };
  const code = await command(args, { ...io, stdout: (t) => (said.out += t), stderr: (t) => (said.err += t) }).catch((error) => ((said.err += error.message), 2));
  return { code, ...said };
}
const opened = (name, text) => WAYS_IN.file(new File([text], path.basename(name)));
const inFolder = (name, text) => readFolder([{ name: path.basename(name), size: text.length, webkitRelativePath: `picked/${name}`, text: async () => text }]);

// Usual names that no ending tells, by the format that reads them when it is named.
const USUAL = {
  brewfile: ['Brewfile'], caddyfile: ['Caddyfile', 'Caddyfile.dev'], codeowners: ['CODEOWNERS'], crontab: ['crontab', 'crontab.bak'],
  dockerfile: ['Dockerfile', 'Dockerfile.prod', 'Dockerfile.go', 'Dockerfile (1)', 'api-Dockerfile', 'Containerfile'], dotenv: ['.env.example', '.env.local.example', '.env.template', 'env.example'],
  gemfile: ['Gemfile'], makefile: ['Makefile', 'GNUmakefile', 'justfile'], nginx: ['nginx.conf', 'nginx.conf.template', 'web-nginx.conf'], podfile: ['Podfile'], redirects: ['_redirects'], terraform: ['main.tf.bak'],
};
const KINDS = ['docker-compose.yml', 'compose.yaml', 'config.toml', 'application.properties', 'gradle.properties', 'php.ini', '.npmrc', 'npmrc', '.netrc', '.htpasswd', '.htaccess', '.htaccess.txt', '.msmtprc', '.envrc', 'terraform.tfvars', 'appsettings.json', 'credentials.json', 'tomcat-users.xml', 'server.key', 'id_rsa', 'id_ed25519', 'secrets', 'vault-password', 'hosts', 'main.go', 'config.js', 'settings.py', 'install.sh', 'readme.yaml',
  'database.yml.example', 'config.yaml.sample', 'docker-compose.yml.bak', 'docker-compose.yml~', 'docker-compose.yml.1', 'config.yml.20240101', 'config.yml.example.bak', 'config (1).yml', 'secrets.prod', 'password.v2', '.htpasswd.prod', '.pgpass.prod', 'database.yml.prod', 'credentials.prod', '.npmrc.prod', 'docker-compose.yml.prod', '.npmrc.bak', 'id_rsa.old'];
const REAL = ['.env', '.env.local', '.env.production', '.env copy', '.env (1)', '.env~', '.env.1', '.dev.vars'];
const TEXTS = ['README', 'README.en', 'README.Debian', 'LICENSE', 'LICENSE.MIT', 'CHANGELOG', 'notes', 'notes.txt', 'notes.2024', '1. Introduction', 'St. Olav', 'README.md', 'README.md.bak', 'plan.org.bak', 'post.markdoc', 'analysis.Rmd', 'mail.eml', '.gitignore', 'Dockerfile.md', 'secrets.md'];
const KIND = 'it is a settings file, or a kind that is not read here';
const HELP = '. If it is ordinary text with no passwords or keys in it, give it a name that ends in .md. Look it over for passwords and keys first';

/** Each way in refuses the file, and says `why`. */
async function refused(name, text, why, page, command) {
  const own = path.basename(name);
  // A file whose name the page's table sends to the command line never gets this far.
  assert.equal((await opened(name, text)).error, `${own} is not opened: ${why}${page}`);
  assert.equal(secondDoc(text, own).error, `${own} is not opened: ${why}${page}`);
  assert.deepEqual((await inFolder(name, text)).docs, [], name);
  const got = await ran(cli, [put(name, text)]);
  assert.deepEqual([got.code, got.out], [2, ''], name);
  assert.ok(got.err.endsWith(`not read: ${why}${command}\n`), got.err);
  const added = await ran(append, [DOC, '--from', put(name, text)]);
  assert.deepEqual([added.code, added.out], [2, ''], name);
  assert.ok(added.err.includes(`not read: ${why}`), added.err);
  const converted = await ran(convert, [put(name, text), '-', '--to', 'markdown']);
  // convert takes a .json as a doc, and says itself that it is none.
  assert.ok(converted.code !== 0 && converted.out === '', name);
}

test('every format is a settings format or one whose words are kept as written', () => {
  assert.deepEqual([...SETTINGS].sort(), INPUT_FORMATS.filter((row) => row.read && !Object.hasOwn(AS_WRITTEN, row.id)).map((row) => row.id).sort(), 'Fix: name the format in SETTINGS (packages/cli/refused-files.js), or list it in as-written.json');
});

test('a settings file that only its usual name tells is refused, and the format that reads it is named', async () => {
  for (const [id, names] of Object.entries(USUAL)) for (const name of names) {
    const own = path.basename(name);
    const as = `by its name it is ${id === 'nginx' ? 'an' : 'a'} ${INPUT_FORMATS.find((row) => row.id === id).name}`;
    for (const given of [own, own.toUpperCase()]) assert.equal(whyNotRead(given, 'harbour\n')?.from, id, given);
    const error = (await opened(name, 'harbour\n')).error;
    assert.ok(error.startsWith(`${own} is not opened: ${as}. To read it, name its format: portable-doc import `) && error.endsWith(` --from ${id}, with -o and the name of a new file`), error);
    const got = await ran(cli, [put(name, 'harbour\n')]);
    assert.ok(got.code === 2 && got.out === '' && got.err.endsWith(`not read: ${as}; --from ${id} reads it\n`), got.err);
    // What it says is so.
    assert.equal((await ran(cli, [put(name, 'harbour\n'), '--from', id])).err.includes('not read: '), false, name);
  }
});

test('settings and key files of other kinds, code, and copies of them are refused on every way in', async () => {
  const data = (name) => (/\.json/.test(name) ? '{ "harbour": 3 }\n' : /\.xml/.test(name) ? '<harbour level="3"/>\n' : 'harbour:\n  level: 3\n');
  for (const name of KINDS) await refused(name, data(name), KIND, HELP, '; --from names its format, and --from markdown takes ordinary text as it is');
  for (const name of REAL) if (!formatOf(name)) await refused(name, 'LEVEL=3\n', 'it is a settings file', '. Make a new file, such as names.env, with NAME= lines without values, and import that', '; make a new file, such as names.env, with NAME= lines without values, and import that');
});

test('a text is refused when it looks like settings, a password or a key, and by its usual look when it has no name', async () => {
  const looks = 'it looks like settings, or a line in it looks like a password or a key';
  const key = `${['-----BEGIN ', 'OPENSSH PRIVATE KEY-----'].join('')}\nSynthbody\n`;
  for (const name of ['server', 'notes.txt', 'notes.txt.bak']) {
    for (const text of ['HOST = harbour\nLEVEL = 3\n', 'The harbour.\n\npassword: Synth9pwQ\n', 'see https://ada:Synth9pwQ@harbour.example/\n']) await refused(name, text, looks, HELP, '; --from names its format, and --from markdown takes ordinary text as it is');
    await refused(name, key, 'it holds a private key', '. Make a copy without the key, and use that', '; make a copy without the key, and use that');
    // The command line says this itself, and how to save the file.
    assert.equal((await opened(name, 'h\0a\0r\0b\0')).error, `${name} is not opened: it is not UTF-8 text. If it is text, save a copy as UTF-8, and use that`);
  }
  for (const [text, id] of [['FROM harbour\nRUN tide\n', 'dockerfile'], ['server {\n  listen 80;\n}\n', 'nginx'], ['0 5 * * * backup\n', 'crontab'], ['variable "tide" {\n  default = 3\n}\n', 'terraform']]) assert.equal(whyNotRead('default', text)?.from, id);
  // What a file is called must be so: these are no Terraform, no crontab and no nginx config.
  for (const text of ['data {\n  int N;\n}\n', 'output {\n  stdout { }\n}\n', '1 2 3 4 5 6\n7 8 9 10 11 12\n', 'terraforming is slow\n']) for (const name of ['tides.stan', 'pipeline']) assert.equal(whyNotRead(name, text), undefined, text);
  assert.deepEqual(whyNotRead('service', 'akka {\n  http {\n    level = 3\n  }\n}\n'), { why: looks, ordinary: true });
  assert.equal(whyNotRead('jobs', '0 5 * * * backup\n').why, 'it looks like a crontab');
  for (const text of ['@ada calls the harbour\n@bo buys rope\n', '* 2 dl of cold milk from Tine\n* 3 eggs from the farm next door\n', '* 2024 was the year we moved\n', '1 2 3 4 5 rope\n']) for (const name of ['tasks', 'tasks.v2']) assert.equal(whyNotRead(name, text), undefined, text);
  for (const text of ['@daily backup\n', '*/5 0-6,22 1 jan,mar mon-fri /bin/backup\n', 'MAILTO=ada\n0 5 * * 0 backup\n']) assert.equal(whyNotRead('tasks', text)?.from, 'crontab', text);
  // A site's file has its address for a name.
  for (const name of ['example.org', 'example.org.bak']) assert.ok(whyNotRead(name, 'server {\n  listen 80;\n}\n'), name);
  assert.ok(whyNotRead('README', 'HOST = harbour\nLEVEL = 3\n'));
  assert.equal(whyNotRead('example.org', '* Harbour\n\nThe tide.\n'), undefined);
});

test('what is not refused is read as ever: ordinary texts and documents, and every format by its own ending', async () => {
  const note = '# Harbour\n\nThe tide turns twice a day.\n\nMail = ask Ada\n\n- one\n- two\n';
  for (const name of TEXTS) {
    assert.equal(whyNotRead(name, note), undefined, name);
    assert.ok((await opened(name, note)).text.includes('The tide turns twice a day.'), name);
    const got = await ran(cli, [put(name, note)]);
    assert.deepEqual([got.code, JSON.parse(got.out)], [0, JSON.parse(JSON.stringify(importText(name, note).doc))], name);
  }
  for (const text of ['[ ] buy milk\n[x] the tide\n', '[Verse 1]\nThe tide.\n', '[1] Ada, The tide.\n', '[2024-01-01 10:00] The tide.\n', '[![Build](b.svg)](b)\n\nThe tide.\n']) for (const name of ['README', 'todo.txt']) assert.equal(whyNotRead(name, text), undefined, text);
  for (const row of INPUT_FORMATS.filter((one) => one.read && !one.folder)) for (const end of row.ends) assert.equal(whyNotRead(`page.${end}`, row.sample ?? 'harbour\n') === undefined || !formatOf(`page.${end}`, row.sample ?? 'harbour\n') || row.id === 'text', true, end);
  // A document may have a password line in an example, as README.md may.
  for (const name of ['README', 'CHANGELOG', 'README.md.bak', 'README.md']) assert.equal(whyNotRead(name, '# Harbour\n\n    password: example\n'), undefined, name);
  for (const [name, text] of [['big.json', 'aaaa'], ['half.json', '{ nope'], ['notes.xml', '# Harbour\n']]) assert.equal(whyNotRead(name, text), undefined, name);
  assert.ok(whyNotRead('half.json', 'password: Synth9pwQ\n'));
  // A log is read as it is, and a README is one in any language.
  for (const name of ['server.log', 'notes.mkd', 'notes.mdown', 'notes.text', 'notes.Rmd', 'notes.md']) assert.equal(whyNotRead(name, 'time=1 level=info token=abc\ntime=2 level=info\n'), undefined, name);
  for (const name of ['README.pl', 'README.cs', 'README.el']) assert.equal(whyNotRead(name, note), undefined, name);
  assert.ok(whyNotRead('main.pl', note));
  // An ending in no list is judged by what is in the file, as .txt is.
  for (const name of ['post.mdtext', 'book.asc', 'notes.v2', 'Dr.Smith', 'release-1.2.0-beta', 'guide.info']) {
    assert.equal(whyNotRead(name, note), undefined, name);
    assert.ok(whyNotRead(name, 'The harbour.\n\npassword: Synth9pwQ\n')?.ordinary, name);
  }
  // A doc of ours, whatever its words say, and with a slip in it.
  const words = '[{ "type": "heading", "level": 1, "text": "Sign in" }, { "type": "paragraph", "text": "curl -u ada:harbour https://harbour.example/ and token=\\"abc\\"" }]';
  for (const text of [words, `{ "blocks": ${words} }`, words.replace('"heading"', '"heding"'), '{ "bloks": [{ "type": "paragraph", "text": "The tide." }] }', `{ "bloks": ${words} }`, '{ "blocks": [{ "type": ', '[]', '{}']) for (const name of ['guide.json', 'saved']) {
    assert.equal((await opened(name, text)).error, undefined, text);
    assert.equal(whyNotRead(name, text), undefined, text);
  }
  assert.ok(whyNotRead('jobs.json', '[{ "type": "env", "value": "a" }]'));
  // A doc of ours, whatever its name.
  for (const name of ['auth.json', 'secrets.json', 'saved']) assert.equal((await opened(name, '{ "title": "Harbour", "blocks": [{ "type": "divider" }] }')).error, undefined, name);
});

test('a format that is named is asked nothing, on the command line', async () => {
  for (const name of ['compose.yml', '.env', 'notes.txt', 'Dockerfile']) {
    const text = 'password: Synth9pwQ\n';
    assert.equal((await ran(cli, [put(name, text), '--from', 'markdown'])).code, 0, name);
    assert.equal((await ran(convert, [put(name, text), '-', '--to', 'markdown', '--from', 'text'])).code, 0, name);
    assert.equal((await ran(append, [DOC, '--from', put(name, text), '--format', 'markdown'])).code, 0, name);
  }
});

test('the sentence says how the format is known: by the name, or by what is in the file', async () => {
  const collection = JSON.stringify({ info: { name: 'Tides', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, item: [] });
  for (const [name, text, says] of [['tides.json', collection, 'it looks like a Postman collection (v2.1)'], ['plain.json', '{ "compilerOptions": { "strict": true } }', 'it looks like a TypeScript tsconfig.json'], ['main.tf', 'harbour\n', 'by its name it is a Terraform module'], ['a.gemfile', 'harbour\n', 'by its name it is a Ruby Gemfile']]) {
    const got = await ran(append, [DOC, '--from', put(name, text)]);
    assert.ok(got.err.includes(`not read: ${says}; `), got.err);
  }
  // .in is the ending of many files, which are no requirements files for that.
  for (const text of ['/* The tide. */\n#undef TIDE\n', 'include tides\n']) assert.equal(whyNotRead('config.h.in.bak', text), undefined, text);
  assert.equal((await ran(append, [DOC, '--from', put('config.h.in', '/* The tide. */\n')])).code, 0);
  assert.equal(whyNotRead('requirements.in.bak', 'harbour==1.0\n').why, 'it looks like a pip requirements file');
});

test('append and a web address refuse a settings file whose format they do not read', async () => {
  for (const name of ['main.tf', 'db.env', 'prod.Dockerfile', 'site.nginx']) {
    const got = await ran(append, [DOC, '--from', put(name, 'harbour = 1\n')]);
    assert.ok(got.code === 2 && /not read: (?:by its name it is|it looks like) an? /.test(got.err), got.err);
    const web = await ran(cli, [`https://harbour.example/${name}`, '-o', path.join(tmp, 'web.json')], { fetch: async () => new Response('harbour = 1\n', { headers: { 'content-type': 'text/plain' } }) });
    assert.ok(web.code === 2 && /; save it, and --from [a-z]+ reads the file\n$/.test(web.err), web.err);
  }
  const npm = '{ "name": "harbour", "version": "1.0.0", "dependencies": { "tide": "1.0.0" } }';
  assert.match((await ran(append, [DOC, '--from', put('package.json', npm)])).err, /not read: it looks like an npm package\.json; this appends it as Markdown: /);
  const web = await ran(cli, ['https://harbour.example/package.json', '-o', path.join(tmp, 'web.json')], { fetch: async () => new Response(npm, { headers: { 'content-type': 'text/plain' } }) });
  assert.ok(web.code === 2 && /not read: it looks like an npm package\.json; save it, and --from [a-z]+ reads the file\n$/.test(web.err), web.err);
});

// One file of the four is not read, and the others are.
const MIXED = { 'a.md': '# Harbour\n', 'example.org': 'server {\n  listen 80;\n}\n', 'sub/b.html': '<p>The tide.</p>\n', 'plan.org': '* Harbour\n' };
const REST = ['a.json', 'plan.json', 'sub/b.json'];
const ALONE = /example\.org: not read: it is a settings file, or a kind that is not read here; if it is ordinary text, import it alone with --from markdown\n/;
const folderOf = (files) => {
  const dir = path.dirname(put(Object.keys(files)[0], Object.values(files)[0]));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
};
const inside = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name))).sort();
const BIN = fileURLToPath(new URL('../packages/cli/bin/portable-doc.mjs', import.meta.url));
const command = (...args) => spawnSync(process.execPath, [BIN, 'import', ...args], { encoding: 'utf8' });

test('import of a folder names the file it does not read and imports the others; --check says the same', () => {
  const [dir, out] = [folderOf(MIXED), path.join(tmp, 'mixed')];
  const got = command(dir, '-o', out);
  assert.equal(got.status, 2, got.stderr);
  assert.match(got.stderr, ALONE);
  assert.deepEqual(inside(out), REST);
  const check = command(dir, '-o', out, '--check');
  assert.deepEqual([check.status, check.stdout], [2, ''], check.stderr);
  assert.match(check.stderr, ALONE);
  // What the sentence says is so.
  assert.equal(command(path.join(dir, 'example.org'), '--from', 'markdown').status, 0);
  // The tables of a Notion export too, and --json lists the file with its error.
  const notion = folderOf({ 'page.md': '# Harbour\n', 'credentials.csv': 'name,password\nada,Synth9pwQ\n', 'tides.csv': 'day,high\n1,2\n' });
  const tables = command(notion, '-o', path.join(tmp, 'tables'), '--notion', '--json');
  assert.deepEqual(JSON.parse(tables.stdout).files.map((f) => [path.basename(f.file), f.ok]).sort(), [['credentials.csv', false], ['page.md', true], ['tides.csv', true]]);
  assert.deepEqual(inside(path.join(tmp, 'tables')), ['page.json', 'tides.json']);
});

test('import of a .tar does too', () => {
  const [dir, out] = [folderOf(MIXED), path.join(tmp, 'from-tar')];
  const tar = path.join(tmp, 'mixed.tar');
  assert.equal(spawnSync('tar', ['-cf', tar, '-C', dir, ...Object.keys(MIXED)]).status, 0);
  const got = command(tar, '-o', out);
  assert.equal(got.status, 2, got.stderr);
  assert.match(got.stderr, /example\.org: not read: .+; if it is ordinary text, unpack it and import it alone with --from markdown\n/);
  assert.deepEqual(inside(out), REST);
});

test('--watch reads the others, and says why a saved file is not read', async () => {
  const [dir, out] = [folderOf(MIXED), path.join(tmp, 'watched')];
  const said = { out: '', err: '' };
  const timers = new Map();
  let [next, listener, watching, stop] = [1, null, null, null];
  const [ready, stopped] = [new Promise((ok) => (watching = ok)), new Promise((ok) => (stop = ok))];
  const watch = (_, options, fn) => ((listener = fn), watching(), { close() {}, on() {} });
  const clock = { setTimeout: (fn) => (timers.set(next, fn), next++), clearTimeout: (id) => void timers.delete(id) };
  const done = runFolder(dir, out, { watch: true }, { stdout: (s) => (said.out += s), stderr: (s) => (said.err += s) }, { watch, clock, stopped });
  await ready;
  assert.match(said.err, ALONE);
  assert.deepEqual(inside(out), REST);
  said.err = '';
  for (const [name, text] of [['plan.org', 'server {\n  listen 80;\n}\n'], ['example.org', MIXED['example.org']], ['a.md', '# The tide\n']]) {
    fs.writeFileSync(path.join(dir, name), text);
    listener('change', name);
  }
  const due = [...timers.values()];
  timers.clear();
  for (const fn of due) await fn();
  assert.match(said.err, /not read: it is a settings file, or a kind that is not read here; if it is ordinary text, import it alone/);
  assert.match(fs.readFileSync(path.join(out, 'a.json'), 'utf8'), /The tide/);
  stop();
  assert.equal(await done, 0);
});

test('a name in a command is one word, and is itself, in every shell', () => {
  const words = ['', ' ', 'the tide', 'Welcome!', 'no!w', '!!', "What's new!", "'", "''", '"', 'a"b', '$HOME', '$(echo tide)', '`echo tide`', '\\', 'a\\', '\\!', ';echo tide', 'a|b', 'a&b', '>tide', '<tide', '*', '?', '[a]', '{a,b}', '#tide', '=ls', '~', '~root', 'a~', 'a=~', '%1', '^a^b', '(1)', 'a\nb', 'a\tb', '-', '--write', '-tide', 'Ålesund', 'plain.name'];
  const shells = ['sh', 'bash', 'zsh'].filter((shell) => !spawnSync(shell, ['-c', 'true']).error);
  assert.ok(shells.includes('sh'));
  for (const shell of shells) {
    for (const [as, want] of [[shellWord, words], [fileWord, words.map((word) => (word.startsWith('-') ? `./${word}` : word))]]) {
      const got = spawnSync(shell, ['-c', `"${process.execPath}" -e "console.log(JSON.stringify(process.argv.slice(1)))" -- ${words.map(as).join(' ')}`], { encoding: 'utf8' });
      assert.deepEqual(JSON.parse(got.stdout), want, shell);
    }
  }
  // In a terminal a ! means an earlier command, except between single quotes.
  for (const word of words.filter((one) => one.includes('!'))) assert.doesNotMatch(shellWord(word).replace(/'[^']*'|\\'/g, ''), /!/, word);
});

test('what the sentences say to do works', async () => {
  const dir = folderOf({ 'Dockerfile': 'FROM harbour\nRUN tide\n', 'wifi.txt': 'The harbour.\n\nWifi password: Synth9pwQ\n', '.env.example': 'LEVEL=\n', 'doc.json': '{ "blocks": [] }', 'a.md': '# Harbour\n', 'example.org': MIXED['example.org'] });
  const at = (name) => path.join(dir, name);
  // append: one command, which writes no file. The doc gets the file's blocks, no JSON.
  fs.writeFileSync(at('Dockerfile copy'), fs.readFileSync(at('Dockerfile')));
  const files = fs.readdirSync(dir).sort();
  for (const name of ['Dockerfile', 'Dockerfile copy']) {
    const no = await ran(append, [at('doc.json'), '--from', at(name)]);
    const line = /; this appends it as Markdown: (portable-doc convert .+ - --from dockerfile --to markdown \| portable-doc append .+ --format markdown)\n$/.exec(no.err)?.[1];
    assert.ok(line, no.err);
    const got = spawnSync('sh', ['-c', line.replaceAll('portable-doc ', `"${process.execPath}" "${BIN}" `)], { encoding: 'utf8' });
    assert.equal(got.status, 0, got.stderr);
    assert.ok(JSON.parse(got.stdout).blocks.some((block) => block.type === 'table') && !got.stdout.includes('\\"blocks\\"'));
  }
  assert.deepEqual(fs.readdirSync(dir).sort(), files);
  // The command keeps the options given, so the doc gets the blocks where they were to go.
  const tide = { type: 'heading', id: 'the-tide', level: 2, text: `What's new! The "tide" $1` };
  const after = { type: 'heading', id: 'after', level: 2, text: 'After' };
  for (const [options, target] of [
    [['--write', '--under', `What's new! The "tide" $1`], 'own.json'],
    [['-o', at('new doc.json'), '--under', '#the-tide', '--position', 'start', '--json'], 'new doc.json'],
  ]) {
    fs.writeFileSync(at('own.json'), JSON.stringify({ blocks: [tide, after] }));
    const no = await ran(append, [at('own.json'), '--from', at('Dockerfile'), ...options]);
    const line = /; this appends it as Markdown: (.+)\n$/.exec(no.err)?.[1];
    assert.equal(JSON.parse(fs.readFileSync(at('own.json'), 'utf8')).blocks.length, 2);
    const got = spawnSync('sh', ['-c', line.replaceAll('portable-doc ', `"${process.execPath}" "${BIN}" `)], { encoding: 'utf8' });
    assert.equal(got.status, 0, got.stderr);
    const ids = JSON.parse(fs.readFileSync(at(target), 'utf8')).blocks.map((block) => block.id);
    assert.ok(ids.length > 2 && ids[0] === 'the-tide' && ids.at(-1) === 'after', ids.join());
    assert.equal(got.stdout !== '' && JSON.parse(got.stdout).ok, options.includes('--json'));
  }
  // A name that begins with a dash is a file's all the same.
  fs.writeFileSync(at('-tide.Dockerfile'), fs.readFileSync(at('Dockerfile')));
  const dash = spawnSync(process.execPath, [BIN, 'append', 'doc.json', '--from=-tide.Dockerfile'], { cwd: dir, encoding: 'utf8' });
  const its = /; this appends it as Markdown: (.+)\n$/.exec(dash.stderr)?.[1];
  const same = spawnSync('sh', ['-c', its.replaceAll('portable-doc ', `"${process.execPath}" "${BIN}" `)], { cwd: dir, encoding: 'utf8' });
  assert.ok(JSON.parse(same.stdout).blocks.length > 0, same.stderr);
  fs.rmSync(at('-tide.Dockerfile'));
  assert.match((await opened("Dockerfile (Ada's)", 'FROM harbour\nRUN tide\n')).error, /portable-doc import 'Dockerfile \(Ada'\\''s\)' --from dockerfile, with -o/);
  assert.equal((await ran(append, [at('doc.json'), '--from', at('wifi.txt'), '--format', 'markdown'])).code, 0);
  assert.ok(JSON.parse((await ran(cli, [at('.env.example'), '--from', 'dotenv'])).out).blocks.length > 0);
  // .env itself is read by its own ending, and refused where that is not: append and a web address.
  const env = '; make a new file, such as names.env, with NAME= lines without values, and import that\n';
  assert.ok((await ran(append, [at('doc.json'), '--from', put('.env', 'LEVEL=3\n')])).err.endsWith(env));
  assert.ok((await ran(cli, ['https://harbour.example/.env', '-o', path.join(tmp, 'e.json')], { fetch: async () => new Response('LEVEL=3\n', { headers: { 'content-type': 'text/plain' } }) })).err.endsWith(env));
  // What the dotenv reader would not take for an example gets a name that it reads.
  for (const name of ['.env.example copy', '.env.example~', '.env.example (1)']) assert.equal(whyNotRead(name, 'LEVEL=\n').todo, 'give a copy a name that ends in .env, such as names.env, and import that', name);
  assert.ok(JSON.parse((await ran(cli, [put('names.env', 'LEVEL=\n')])).out).blocks.length > 0);
  // One file of a folder, for convert too.
  const folder = await ran(convert, [dir, path.join(tmp, 'converted'), '--to', 'html']);
  assert.match(folder.err, /example\.org: not read: .+; if it is ordinary text, convert it alone with --from markdown\n/);
  assert.equal((await ran(convert, [at('example.org'), path.join(tmp, 'alone.html'), '--from', 'markdown'])).code, 0);
  // The page: a name that ends in .md.
  assert.equal((await opened('wifi.txt.md', fs.readFileSync(at('wifi.txt'), 'utf8'))).error, undefined);
});

test('a DokuWiki page is read as ever in its folder', async () => {
  const dir = folderOf({ 'data/pages/start.txt': '====== Harbour ======\n\npassword: example\n' });
  const got = await ran(cli, [dir, '-o', path.join(tmp, 'wiki')]);
  assert.equal(got.code, 0, got.err);
});

test('what a folder in the page does not read counts toward its size, as it would if it were read', async () => {
  const file = (name, text) => ({ name, size: text.length, webkitRelativePath: `picked/${name}`, text: async () => text });
  const big = `password: Synth9pwQ\n${'a'.repeat(80)}`;
  const { docs, message } = await readFolder([file('a.txt', big), file('b.md', 'a'.repeat(60))], { maxBytes: 120 });
  assert.equal(docs.length, 0);
  assert.match(message, /b\.md/);
});

test('a web address that is not read says how the file may be', async () => {
  const web = (name, body) => ran(cli, [`https://harbour.example/${name}`, '-o', path.join(tmp, 'w.json')], { fetch: async () => new Response(body, { headers: { 'content-type': 'text/plain' } }) });
  assert.ok((await web('notes.txt', 'Wifi password: Synth9pwQ\n')).err.endsWith('; if it is ordinary text, save it and import the file with --from markdown\n'));
  assert.ok((await web('.env.local', 'LEVEL=3\n')).err.endsWith('; make a new file, such as names.env, with NAME= lines without values, and import that\n'));
  assert.ok((await web('Dockerfile', 'FROM harbour\n')).err.endsWith('; save it, and --from dockerfile reads the file\n'));
});

test('a folder names what it leaves out, apart from what it could not read', async () => {
  const file = (name, text) => ({ name, size: text.length, webkitRelativePath: `picked/${name}`, text: async () => text });
  const { docs, message } = await readFolder([file('a.md', 'The tide.\n'), file('data.json', '{ "harbour": 1 }'), file('level.txt', 'password: Synth9pwQ\n')]);
  assert.deepEqual([docs.length, message], [1, 'Left out 2 files that are not read here, such as settings, keys or data (data.json, level.txt). Open one alone to see why, and what to do.']);
});

test('what says that a file is a copy or a template comes off its name', () => {
  for (const [name, plain] of [['a/Config.yml.example.bak', 'config.yml'], ['x.yml.1', 'x.yml'], ['x.yml.2024-01-01', 'x.yml'], ['Dockerfile copy 2', 'dockerfile'], ['x.toml (1)', 'x.toml'], ['notes.2024', 'notes.2024'], ['v1.2.3', 'v1.2.3'], ['.bak', '.bak']]) assert.equal(plainName(name), plain, name);
  // In linear time: this would never end otherwise.
  for (const part of ['.', '.a1', '.1', ' copy', '.bak']) assert.equal(typeof plainName(`x${part.repeat(200_000)}`), 'string');
});

test('what looks like settings, a password or a key', () => {
  for (const text of ['A=1\nB=2\n', 'export A=1\n# c\n', '[db]\nuser = a\nlevel = b\n']) assert.ok(looksLikeSettings(text), text);
  for (const text of ['', 'Name: Ada\nTown: Bergen\n', 'if (a == b) then\nx == y\n', '# Tides\n\nHigh = noon\nLow = six\nThat is all.\nThe town sleeps.\n']) assert.ok(!looksLikeSettings(text), text);
  for (const line of ['password: Synth9pwQ', '- DB_PASSWORD=Synth9pwQ', '"apiKey": "Synth9pwQ",', '**Token:** Synth9pwQ', 'SMTP_PASS: Synth9pwQ', 'Passord: Synth9pwQ', '1. Password: Synth9pwQ', 'requirepass Synth9pwQ', '<password>Synth9pwQ</password>', '<user name="a" password="Synth9pwQ"/>', 'curl -u ada:Synth9pwQ harbour.example', 'client-key-data: Synth9pwQ']) assert.ok(givesSecret(`The harbour.\n\n${line}\n`), line);
  for (const line of ['Name: Ada', 'Keywords: sea, tide', 'max_tokens: 5', 'Password:', 'password: ""', 'compass: north', 'the token is lost', 'Password reset']) assert.ok(!givesSecret(`The harbour.\n\n${line}\n`), line);
});

test('text from stdin is read as import --help says: as Markdown or as --from says, and never refused', async () => {
  assert.ok(usage.includes('Text from stdin has no name: it is read as Markdown, or as --from says, and not looked over for settings, passwords or keys.\n'));
  const piped = (text, ...args) => spawnSync(process.execPath, [BIN, 'import', ...args], { input: text, encoding: 'utf8' });
  const got = piped('# Harbour\n\npassword: Synth9pwQ\n');
  assert.equal(got.status, 0, got.stderr);
  assert.deepEqual(JSON.parse(got.stdout).blocks.map((block) => block.type), ['heading', 'paragraph']);
  const named = piped('FROM harbour\nRUN tide\n', '--from', 'dockerfile');
  assert.equal(named.status, 0, named.stderr);
  assert.ok(JSON.parse(named.stdout).blocks.some((block) => block.type === 'table'));
});

test('compare shows its refusal as it is written, the name of the file in its own letters', () => {
  const css = fs.readFileSync(new URL('./playground/page.mjs', import.meta.url), 'utf8');
  assert.match(css, /\.pg-link-bad\[role="alert"\] \{[^}]*text-transform: none;/);
  assert.match(fs.readFileSync(new URL('./playground/panes.jsx', import.meta.url), 'utf8'), /role="alert" className="pg-link-bad">\{error\}/);
});
