// SPDX-License-Identifier: Apache-2.0
// init --template: docs-site writes its folders, an index with cards, a guide with steps, an FAQ, a glossary,
// portable-doc.json and the publish scripts, {{project}} filled from --set, and check passes on the result; each
// template passes check; an existing file is kept without --yes; an existing package.json keeps its keys and gains
// the two scripts, a --docs folder with a space quoted; an unknown name lists the templates.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readConfig } from './config.js';
import { TEMPLATES } from './init-templates.js';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-init-template-')));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const env = { ...process.env, GIT_CEILING_DIRECTORIES: tmp };
for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE']) delete env[name];
let n = 0;

function folder() {
  const dir = path.join(tmp, `repo-${n++}`);
  fs.mkdirSync(dir);
  const cli = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: dir, env, encoding: 'utf8' });
  const read = (file) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  return { dir, cli, read };
}

test('init --template docs-site --set project=Acme writes the docs repo shape with Acme filled in, and check passes', () => {
  const { dir, cli, read } = folder();
  const r = cli('init', '--template', 'docs-site', '--set', 'project=Acme', '--json');
  assert.equal(r.status, 0, r.stderr);
  const steps = JSON.parse(r.stdout).steps;
  for (const file of ['docs/index.json', 'docs/guides/getting-started.json', 'docs/reference/glossary.json', 'docs/faq/questions.json', 'package.json']) {
    assert.ok(steps.some((s) => s.file === file && s.done === 'wrote'), file);
  }
  for (const sub of ['guides', 'reference', 'faq']) assert.ok(fs.statSync(path.join(dir, 'docs', sub)).isDirectory(), sub);
  const index = read('docs/index.json');
  assert.equal(index.title, 'Acme docs');
  const cards = index.blocks.find((b) => b.type === 'cards');
  assert.deepEqual(cards.items.map((c) => c.href), ['./guides/getting-started.json', './reference/glossary.json', './faq/questions.json']);
  assert.ok(read('docs/guides/getting-started.json').blocks.some((b) => b.type === 'steps'));
  const all = fs.readdirSync(path.join(dir, 'docs'), { recursive: true }).filter((f) => f.endsWith('.json')).map((f) => fs.readFileSync(path.join(dir, 'docs', f), 'utf8')).join('');
  assert.match(all, /Acme/);
  assert.doesNotMatch(all, /\{\{/);
  const config = readConfig(dir);
  assert.equal(config.lint.severity['heading-jump'], 'error');
  assert.equal(config.index, path.join(dir, 'search.json'));
  assert.match(read('package.json').scripts['docs:publish'], /^portable-doc publish docs --to mkdocs -o site$/);
  const check = cli('check', 'docs');
  assert.equal(check.status, 0, check.stdout + check.stderr);
});

test('each template passes check, project the folder\'s name when no --set gives it', () => {
  for (const name of Object.keys(TEMPLATES)) {
    const { dir, cli, read } = folder();
    const r = cli('init', '--template', name, '--no-editor');
    assert.equal(r.status, 0, r.stderr);
    assert.match(read('docs/index.json').title, new RegExp(path.basename(dir)));
    const check = cli('check', 'docs');
    assert.equal(check.status, 0, `${name}: ${check.stdout}${check.stderr}`);
  }
});

test('an existing index.json is not overwritten without --yes; --yes overwrites it', () => {
  const { dir, cli, read } = folder();
  const own = { title: 'Ours', blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'Kept.' }] }] };
  fs.mkdirSync(path.join(dir, 'docs'));
  fs.writeFileSync(path.join(dir, 'docs/index.json'), JSON.stringify(own));
  const r = cli('init', '--template', 'docs-site', '--no-editor');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^doc: skipped docs\/index\.json \(already there; --yes overwrites it\)$/m);
  assert.deepEqual(read('docs/index.json'), own);
  assert.ok(fs.existsSync(path.join(dir, 'docs/guides/getting-started.json')));
  assert.equal(cli('init', '--template', 'docs-site', '--no-editor', '--yes').status, 0);
  assert.equal(read('docs/index.json').blocks[1].type, 'cards');
});

test('an unknown template lists the names; --set or --profile out of place is a usage error', () => {
  const { dir, cli } = folder();
  const r = cli('init', '--template', 'doc-site');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /^portable-doc init: no template doc-site; did you mean docs-site\?; the templates: docs-site, handbook, api-reference$/m);
  assert.match(cli('init', '--template', 'wiki').stderr, /^portable-doc init: no template wiki; the templates: docs-site, handbook, api-reference$/m);
  assert.match(cli('init', '--set', 'project=Acme').stderr, /--set goes with --template/);
  assert.match(cli('init', '--template', 'handbook', '--profile', 'strict').stderr, /leave out --profile/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('an existing package.json keeps its name, dependencies and scripts and gains docs:check and docs:publish, with or without --yes', () => {
  for (const yes of [[], ['--yes']]) {
    const { dir, cli, read } = folder();
    const own = { name: 'acme-app', dependencies: { lodash: '^4.17.21' }, scripts: { test: 'node --test', 'docs:check': 'our own check' } };
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(own));
    const r = cli('init', '--template', 'docs-site', '--no-editor', '--no-hook', ...yes);
    assert.equal(r.status, 0, r.stderr);
    const pkg = read('package.json');
    assert.equal(pkg.name, 'acme-app');
    assert.deepEqual(pkg.dependencies, own.dependencies);
    assert.equal(pkg.scripts.test, 'node --test');
    assert.equal(pkg.scripts['docs:publish'], 'portable-doc publish docs --to mkdocs -o site');
    assert.equal(pkg.scripts['docs:check'], yes.length ? 'portable-doc check docs' : 'our own check');
    if (!yes.length) assert.match(r.stdout, /^publish: wrote package\.json \(kept its own docs:check; --yes takes ours\)$/m);
    assert.match(cli('init', '--template', 'docs-site', '--no-editor', '--no-hook', ...yes).stdout, /^publish: skipped package\.json/m);
  }
});

test('the scripts quote a --docs folder with a space', () => {
  const { cli, read } = folder();
  assert.equal(cli('init', '--template', 'handbook', '--docs', 'our docs', '--no-editor', '--no-hook').status, 0);
  assert.equal(read('package.json').scripts['docs:check'], 'portable-doc check "our docs"');
});
