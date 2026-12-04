// SPDX-License-Identifier: Apache-2.0
// The packed CLI holds every module it runs. validate, text, react and cli are packed into a temp folder,
// with the registry packages they need packed from the workspace's own node_modules, and installed
// offline into a fresh project; its portable-doc then runs apply and table, and its man page is there.
// No file the CLI packs may import a relative path that leaves packages/cli, and each @portable-doc
// dependency names its workspace package's own version, as the packages are published together.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { packedFiles } from '../../scripts/lib/npm-pack.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const PACKED = ['validate', 'text', 'react', 'cli'];
const manifestAt = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));

// npm run sets npm_config_* (the repo as local prefix, among them); a nested npm must not see them.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_/i.test(k)));
function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8', timeout: 40_000 });
  return { status: r.status, stdout: r.stdout ?? '', stderr: `${r.stderr ?? ''}${r.error ? `\n${r.error.message}` : ''}` };
}
function ok(cmd, args, cwd) {
  const r = run(cmd, args, cwd);
  assert.equal(r.status, 0, `${cmd} ${args.join(' ')} in ${cwd} failed:\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

// ── what the CLI packs may import ──

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}\/[^'"]+)\1/g;

/** "<file> imports <spec>" for each relative import in `files` (package paths) that leaves the package. */
function strayImports(files, read) {
  return files
    .filter((f) => /\.[mc]?js$/.test(f))
    .flatMap((f) => [...read(f).matchAll(IMPORT)].map((m) => m[2]).filter((spec) => path.posix.join(path.posix.dirname(f), spec).startsWith('../')).map((spec) => `${f} imports ${spec}`));
}

test('no file the CLI packs imports a relative path that leaves packages/cli', () => {
  const files = packedFiles(here);
  assert.ok(files.includes('commands/apply.js') && files.includes('ops/apply.js') && files.includes('ops/table.js'), 'the pack holds the commands and the ops');
  assert.deepEqual(strayImports(files, (f) => fs.readFileSync(path.join(here, f), 'utf8')), []);
});

test('an import that leaves the package is named with its file', () => {
  const texts = { 'commands/apply.js': "import x from '../../mcp/x.js';\nconst y = await import('../shared.js');", 'ops/a.js': "export { b } from './b.js';", 'lsp.js': "const z = await import( '../mcp/z.js');" };
  assert.deepEqual(strayImports(Object.keys(texts), (f) => texts[f]), ['commands/apply.js imports ../../mcp/x.js', 'lsp.js imports ../mcp/z.js']);
});

// ── @portable-doc versions ──

/** Each @portable-doc dependency of the `packed` manifests whose version is not its workspace package's own. */
function versionDrift(packed, workspace) {
  const own = new Map(workspace.map((m) => [m.name, m.version]));
  return packed.flatMap((m) =>
    Object.entries(m.dependencies ?? {})
      .filter(([name, want]) => name.startsWith('@portable-doc/') && want !== own.get(name))
      .map(([name, want]) => `${m.name} depends on ${name} ${want}, the workspace has ${own.get(name) ?? 'no such package'}`),
  );
}

test('each @portable-doc dependency of a packed package is its workspace package\'s own version', () => {
  const workspace = fs
    .readdirSync(path.join(root, 'packages'))
    .filter((name) => fs.existsSync(path.join(root, 'packages', name, 'package.json')))
    .map((name) => manifestAt(path.join(root, 'packages', name)));
  assert.deepEqual(versionDrift(PACKED.map((name) => manifestAt(path.join(root, 'packages', name))), workspace), []);
  const bad = { name: '@portable-doc/cli', dependencies: { '@portable-doc/text': '0.0.1', react: '^19.2.0' } };
  assert.deepEqual(versionDrift([bad], [{ name: '@portable-doc/text', version: '0.0.0' }]), ['@portable-doc/cli depends on @portable-doc/text 0.0.1, the workspace has 0.0.0']);
});

// ── the packed CLI, installed offline ──

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-packed-'));
after(() => fs.rmSync(work, { recursive: true, force: true }));
const tgz = path.join(work, 'tgz');
const app = path.join(work, 'app');

/** The folder `name` resolves to from `dir`, as Node looks it up: each node_modules on the way up to the repo. */
function installedDir(name, dir) {
  for (let at = dir; at.startsWith(root); at = path.dirname(at)) {
    const found = path.join(at, 'node_modules', name);
    if (fs.existsSync(path.join(found, 'package.json'))) return found;
  }
  throw new Error(`${name}, needed from ${path.relative(root, dir)}, is not installed: run npm ci`);
}

/** The registry packages the packed ones need, with theirs: folder by name, from the workspace's node_modules. */
function registryDeps() {
  const found = new Map();
  const walk = (manifest, dir) => {
    const peers = Object.keys(manifest.peerDependencies ?? {}).filter((n) => !manifest.peerDependenciesMeta?.[n]?.optional);
    const names = Object.keys(manifest.dependencies ?? {}).concat(peers);
    for (const name of names.filter((n) => !n.startsWith('@portable-doc/') && !found.has(n))) {
      const at = installedDir(name, dir);
      found.set(name, at);
      walk(manifestAt(at), at);
    }
  };
  for (const name of PACKED) walk(manifestAt(path.join(root, 'packages', name)), path.join(root, 'packages', name));
  return found;
}

/** Packs the folder `dir` into tgz/; returns the tarball's path. */
function pack(dir, args) {
  const [{ filename }] = JSON.parse(ok('npm', ['pack', dir, '--pack-destination', tgz, '--json'].concat(args), root));
  return path.join(tgz, filename);
}

const cli = (args) => run(path.join(app, 'node_modules', '.bin', 'portable-doc'), args, app);
const write = (name, value) => (fs.writeFileSync(path.join(app, name), JSON.stringify(value)), name);
const t = (value) => [{ type: 'text', value }];

before(() => {
  fs.mkdirSync(tgz);
  fs.mkdirSync(app);
  // cli's prepack builds the man pages. React's would rebuild dist, which tsup empties first while other
  // test files read it, so React is packed as the check run built it.
  assert.ok(fs.existsSync(path.join(root, 'packages/react/dist/index.mjs')), 'packages/react/dist is not built: run npm run react:build');
  const ours = PACKED.map((name) => pack(path.join(root, 'packages', name), name === 'react' ? ['--ignore-scripts'] : []));
  const theirs = [...registryDeps().values()].map((dir) => pack(dir, ['--ignore-scripts']));
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'packed-cli-app', private: true, type: 'module' }));
  ok('npm', ['install', '--offline', '--no-audit', '--no-fund'].concat(ours, theirs), app);
}, { timeout: 55_000 });

test('the four tarballs install offline, with the man page', () => {
  for (const name of PACKED) {
    const at = path.join(app, 'node_modules/@portable-doc', name);
    assert.equal(manifestAt(at).version, manifestAt(path.join(root, 'packages', name)).version, `@portable-doc/${name} is installed`);
  }
  assert.ok(fs.existsSync(path.join(app, 'node_modules/@portable-doc/cli/man/portable-doc.1')), 'man/portable-doc.1 is installed');
});

test('the installed portable-doc apply runs an ops file on a doc', () => {
  const doc = write('doc.json', { title: 'Harbour', blocks: [{ type: 'paragraph', id: 'tide', text: 'The tide turns at noon.' }, { type: 'paragraph', id: 'old', text: 'An old note.' }] });
  const ops = write('ops.json', [{ op: 'patch-block', id: 'tide', patch: { text: 'The tide turns at one.' } }, { op: 'remove-block', id: 'old' }]);
  const r = cli(['apply', doc, '--ops', ops]);
  assert.equal(r.status, 0, r.stderr);
  const { blocks } = JSON.parse(r.stdout);
  assert.deepEqual(blocks.map((b) => b.id), ['tide']);
  assert.equal(blocks[0].text, 'The tide turns at one.');
});

test('the installed portable-doc table sorts a table', () => {
  const table = { id: 'prices', type: 'table', head: [t('Item'), t('Price')], rows: [[t('Rope'), t('12')], [t('Anchor'), t('140')], [t('Buoy'), t('9')]] };
  const doc = write('table.json', { title: 'Chandlery', blocks: [table] });
  const r = cli(['table', doc, 'prices', 'sort', 'Item']);
  assert.equal(r.status, 0, r.stderr);
  const [got] = JSON.parse(r.stdout).blocks;
  assert.deepEqual(got.rows.map((row) => row[0][0].value), ['Anchor', 'Buoy', 'Rope']);
  assert.deepEqual(got.head, table.head);
});
