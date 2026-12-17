// SPDX-License-Identifier: Apache-2.0
// The packed CLI holds everything it runs. npm pack of validate, text, react and cli, installed offline
// into a new project, gives a portable-doc whose apply and table run and whose man pages are there. Each
// relative import in the CLI's packed files names a file the package holds, so an import reaching into
// another package's folder (apply and table once reached into packages/mcp/ops) fails here by name.
// validate packs its own copy of the spec's block schema (spec-schema.js; scripts/pack-validate-schema.mjs).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'acorn';
import { packedFiles } from '../../scripts/lib/npm-pack.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const packages = path.join(here, '..');
const WORKSPACES = ['validate', 'text', 'react', 'cli'];
const manifest = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-packed-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** Each relative specifier a module's code names: an import, a re-export or a dynamic import of a string (not one in a usage text). */
function relativeSpecifiers(code) {
  const out = [];
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node.type !== 'string') return;
    const { source } = node;
    if (/^(Import|ExportNamed|ExportAll)Declaration$|^ImportExpression$/.test(node.type) && typeof source?.value === 'string' && /^\.\.?\//.test(source.value)) out.push(source.value);
    for (const v of Object.values(node)) if (v && typeof v === 'object') walk(v);
  };
  walk(parse(code, { ecmaVersion: 'latest', sourceType: 'module' }));
  return out;
}
// A relative import that may name a file the package does not hold, with why: it is loaded with a catch.
const OPTIONAL = { 'lsp-sort-list.js ../mcp/find.js': "find's fold; without packages/mcp beside the CLI, sort-list folds accents only" };

/** `<file>: <specifier>` for each relative import in `files` (paths in the package at `dir`) naming a file the package does not hold. */
function strayImports(dir, files) {
  const held = new Set(files);
  const out = [];
  for (const file of files.filter((f) => /\.m?js$/.test(f))) {
    for (const spec of relativeSpecifiers(fs.readFileSync(path.join(dir, file), 'utf8'))) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
      if (!held.has(target) && !Object.hasOwn(OPTIONAL, `${file} ${spec}`)) out.push(`${file}: ${spec}`);
    }
  }
  return out;
}

/** One line for each @portable-doc dependency in `manifests` (name -> package.json) at a version other than that package's own. */
function versionMismatches(manifests) {
  const out = [];
  for (const [name, m] of Object.entries(manifests)) {
    for (const [dep, want] of Object.entries(m.dependencies ?? {})) {
      if (!dep.startsWith('@portable-doc/')) continue;
      const own = manifests[dep.slice('@portable-doc/'.length)]?.version;
      if (want !== own) out.push(`@portable-doc/${name} wants ${dep} ${want}, and the workspace has ${own ?? 'no such package'}`);
    }
  }
  return out;
}

test('every relative import in the files the CLI packs names a file it packs', () => {
  assert.deepEqual(strayImports(here, packedFiles(here)), [], 'a packed CLI file imports a file the CLI package does not hold');
});

test('an import that leaves the CLI package is named with its file', () => {
  const dir = path.join(tmp, 'stray');
  fs.mkdirSync(path.join(dir, 'commands'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'commands', 'x.js'), "import { y } from '../../mcp/x.js';\nexport const z = await import('./y.js');\n");
  fs.writeFileSync(path.join(dir, 'commands', 'y.js'), '');
  assert.deepEqual(strayImports(dir, ['commands/x.js', 'commands/y.js']), ['commands/x.js: ../../mcp/x.js']);
});

test("each @portable-doc dependency of validate, text, react and cli is at that workspace package's own version", () => {
  const manifests = Object.fromEntries(WORKSPACES.map((name) => [name, manifest(path.join(packages, name))]));
  assert.deepEqual(versionMismatches(manifests), []);
  assert.deepEqual(versionMismatches({ cli: { dependencies: { '@portable-doc/text': '0.0.1' } }, text: { version: '0.0.0' } }), [
    '@portable-doc/cli wants @portable-doc/text 0.0.1, and the workspace has 0.0.0',
  ]);
});

// npm with no npm_ variables from a parent npm run, so it packs and installs where it is pointed.
function npm(args, cwd) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_/i.test(k)));
  const r = spawnSync('npm', args, { cwd, encoding: 'utf8', env: { ...env, npm_config_update_notifier: 'false' } });
  assert.equal(r.status, 0, `npm ${args.join(' ')} failed in ${cwd}\n${r.stdout}\n${r.stderr}`);
}

/** The folder node loads package `name` from when asked from `dir`. */
function installed(name, dir) {
  for (let at = dir; ; at = path.dirname(at)) {
    const p = path.join(at, 'node_modules', name);
    if (fs.existsSync(path.join(p, 'package.json'))) return fs.realpathSync(p);
    if (path.dirname(at) === at) throw new Error(`${name} is not installed above ${dir}: run npm ci`);
  }
}

/** The file name npm pack gives package `name` at `version`. */
const tarball = (name, version) => `${name.replace(/^@/, '').replace('/', '-')}-${version}.tgz`;

/** name -> folder of each package outside the repo that validate, text, react and cli need, and theirs, as node finds them. */
function outsideDependencies() {
  const todo = WORKSPACES.map((name) => path.join(packages, name));
  const found = new Map();
  while (todo.length) {
    const dir = todo.pop();
    const m = manifest(dir);
    const peers = Object.keys(m.peerDependencies ?? {}).filter((p) => !m.peerDependenciesMeta?.[p]?.optional);
    for (const dep of [...Object.keys(m.dependencies ?? {}), ...peers]) {
      if (dep.startsWith('@portable-doc/')) continue;
      const from = installed(dep, dir);
      const seen = found.get(dep);
      if (seen === from) continue;
      // The project holds one copy of each name; two versions would need npm to nest one.
      assert.ok(!seen, `${dep} is installed twice (${seen} and ${from}); the packed project holds one`);
      found.set(dep, from);
      todo.push(from);
    }
  }
  return found;
}

const t = (value) => [{ type: 'text', value }];
const DOC = {
  title: 'Chandlery',
  blocks: [
    { id: 'intro', type: 'paragraph', text: 'What the shop sells.' },
    { id: 'prices', type: 'table', head: [t('Item'), t('Price')], rows: [[t('Rope'), t('12')], [t('Anchor'), t('140')]] },
  ],
};

test('the packed packages install offline into a new project, whose portable-doc runs apply and table and has its man page', { timeout: 60_000 }, () => {
  assert.ok(fs.existsSync(path.join(packages, 'react', 'dist', 'index.mjs')), 'packages/react/dist is not built: run npm run react:build first');
  const packs = path.join(tmp, 'packs');
  fs.mkdirSync(packs);
  const deps = {};
  const schemaJs = path.join(packages, 'validate', 'schema.js');
  const schemaBefore = fs.readFileSync(schemaJs, 'utf8');
  const schemaTime = fs.statSync(schemaJs).mtimeMs;
  // A file made and removed in packages/validate (the schema copy) changes the folder's mtime, even for a moment.
  const folderTime = fs.statSync(path.join(packages, 'validate')).mtimeMs;
  // validate's prepack points schema.js at a copy of the schema and its postpack removes the copy. Run in the
  // repo, a test file importing validate in another process meanwhile read schema.js pointing at the copy,
  // which was gone by the time it loaded (ENOENT on packages/validate/blocks.schema.json, main red at
  // 790aacba). So validate is packed from a copy laid out as the repo is (its folder, the script and
  // spec/), and the repo's files are never touched while the other tests run.
  const mirror = path.join(tmp, 'mirror');
  const root = path.join(packages, '..');
  fs.cpSync(path.join(packages, 'validate'), path.join(mirror, 'packages', 'validate'), { recursive: true, filter: (src) => !/[/\\]node_modules([/\\]|$)/.test(src) });
  for (const file of ['scripts/pack-validate-schema.mjs', 'spec']) fs.cpSync(path.join(root, file), path.join(mirror, file), { recursive: true });
  const folderOf = (name) => (name === 'validate' ? path.join(mirror, 'packages', 'validate') : path.join(packages, name));
  for (const name of WORKSPACES) {
    // React's prepack rebuilds dist, which other tests read while they run, so its build is packed as it is.
    // The CLI's prepack runs: it writes the man pages.
    npm(['pack', '--pack-destination', packs, ...(name === 'react' ? ['--ignore-scripts'] : [])], folderOf(name));
    const m = manifest(path.join(packages, name));
    deps[m.name] = `file:${path.join(packs, tarball(m.name, m.version))}`;
  }
  // validate's postpack points schema.js back at spec/ and removes the copy its prepack made.
  assert.equal(fs.readFileSync(schemaJs, 'utf8'), schemaBefore, 'packing validate left packages/validate/schema.js changed');
  assert.equal(fs.statSync(schemaJs).mtimeMs, schemaTime, 'packing validate wrote packages/validate/schema.js in the repo, where other tests read it');
  assert.equal(fs.statSync(path.join(packages, 'validate')).mtimeMs, folderTime, 'packing validate made or removed a file in packages/validate in the repo (its schema copy), where other tests read it');
  assert.equal(fs.readFileSync(path.join(mirror, 'packages', 'validate', 'schema.js'), 'utf8'), schemaBefore, 'packing the copy of validate left its schema.js changed');
  assert.ok(!fs.existsSync(path.join(packages, 'validate', 'blocks.schema.json')), 'packing validate left its schema copy behind');
  // --offline reads npm's cache only, and npm ci leaves no registry listings there, so npm cannot
  // resolve markdown-it or react by version. Each package from outside the repo is packed from the
  // repo's install too and named by its tarball, so npm reads every package from a file.
  for (const [name, dir] of outsideDependencies()) {
    npm(['pack', dir, '--ignore-scripts', '--pack-destination', packs], tmp);
    deps[name] = `file:${path.join(packs, tarball(name, manifest(dir).version))}`;
  }
  const app = path.join(tmp, 'app');
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ private: true, dependencies: deps }));
  npm(['install', '--offline', '--no-audit', '--no-fund'], app);

  const cli = path.join(app, 'node_modules', '@portable-doc', 'cli');
  assert.ok(fs.existsSync(path.join(cli, 'man', 'portable-doc.1')), 'man/portable-doc.1 is not in the install');
  assert.ok(!fs.lstatSync(cli).isSymbolicLink(), 'the CLI was linked to the repo, not installed from its tarball');
  assert.ok(fs.existsSync(path.join(app, 'node_modules', '@portable-doc', 'validate', 'blocks.schema.json')), 'validate was installed without its schema');
  fs.writeFileSync(path.join(app, 'doc.json'), JSON.stringify(DOC));
  fs.writeFileSync(path.join(app, 'ops.json'), JSON.stringify([{ op: 'append-block', block: { id: 'outro', type: 'paragraph', text: 'Open daily.' } }]));
  const bin = path.join(app, 'node_modules', '.bin', 'portable-doc');
  const run = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: app, encoding: 'utf8' });

  const applied = run('apply', 'doc.json', '--ops', 'ops.json');
  assert.equal(applied.status, 0, applied.stderr);
  assert.deepEqual(JSON.parse(applied.stdout).blocks.map((b) => b.id), ['intro', 'prices', 'outro']);

  // import reads its table from the format folders of the installed text and cli packages.
  fs.writeFileSync(path.join(app, 'notes.rst'), 'Notes\n=====\n\nPack water.\n');
  const imported = run('import', 'notes.rst');
  assert.equal(imported.status, 0, imported.stderr);
  assert.equal(JSON.parse(imported.stdout).blocks.at(-1).content[0].value, 'Pack water.');

  const sorted = run('table', 'doc.json', 'prices', 'sort', 'Item');
  assert.equal(sorted.status, 0, sorted.stderr);
  assert.deepEqual(JSON.parse(sorted.stdout).blocks[1].rows.map((row) => row[0][0].value), ['Anchor', 'Rope']);
});
