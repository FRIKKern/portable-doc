import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { describeType, generateDocsSite, renderSpec } from './generate-docs-site.mjs';
import { playgroundExamples } from './playground/examples.mjs';
import { fallbackHtml } from './playground/page.mjs';
import { readBlockSchema } from '../packages/validate/spec-schema.js';
import { MIN_BLOCK_GOLDENS } from './lib/pack.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'portable-doc-site-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function tree(dir) {
  return Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => {
    const file = path.join(entry.parentPath, entry.name);
    return [path.relative(dir, file).split(path.sep).join('/'), createHash('sha256').update(fs.readFileSync(file)).digest('hex')];
  }).sort(([a], [b]) => a.localeCompare(b)));
}

function localLinks(file) {
  return [...fs.readFileSync(file, 'utf8').matchAll(/(?:href|src)="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((target) => !/^(?:https?:|#)/.test(target));
}

test('the site is deterministic, linked and carries exact synced evidence', () => {
  const out = path.join(tmp, 'site');
  const first = generateDocsSite(out);
  const firstTree = tree(out);
  assert.deepEqual(tree(out), firstTree);
  assert.deepEqual(generateDocsSite(out), first);
  assert.deepEqual(tree(out), firstTree);
  const stamp = createHash('sha256').update(fs.readFileSync(path.join(root, 'goldens', 'stamp.json'))).digest('hex');
  const index = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.equal(first.stamp, stamp);
  assert.match(index, new RegExp(stamp));
  assert.match(index, new RegExp(JSON.parse(fs.readFileSync(path.join(root, 'SOURCE.json'))).commit));
  assert.deepEqual([first.fixtures, first.hosts], [4, 7]);
  for (const file of ['index.html', 'spec.html']) {
    for (const target of localLinks(path.join(out, file))) {
      assert.ok(fs.existsSync(path.resolve(out, target.split('#')[0])), `${file}: missing ${target}`);
    }
  }
  for (const name of ['light-en', 'dark-en', 'light-nb-NO', 'dark-nb-NO']) {
    assert.deepEqual(fs.readFileSync(path.join(out, 'fixtures', `${name}.html`)), fs.readFileSync(path.join(root, 'goldens', 'pages', `${name}.html`)));
  }
  const build = JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json')));
  assert.equal(build.packStamp, stamp);
  const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
  assert.match(head, /^[0-9a-f]{40}$/);
  assert.deepEqual(build.site, { repo: 'FRIKKern/portable-doc', commit: head }, 'the site says which commit it shows');
  assert.ok(fs.readFileSync(path.join(out, 'index.html'), 'utf8').includes(`Built from commit <a href="https://github.com/FRIKKern/portable-doc/commit/${head}"><code>${head}</code></a>`));
  assert.equal(build.hosts.length, 7);
  assert.deepEqual(build.spec, { file: 'SPEC.md', sha256: createHash('sha256').update(fs.readFileSync(path.join(root, 'SPEC.md'))).digest('hex') });
  // The list follows the synced pages: every root-relative href, src and url() in their bytes, so a Barkpark sync that adds an asset still passes.
  const synced = new Set(['light-en', 'dark-en', 'light-nb-NO', 'dark-nb-NO'].flatMap((name) => [...fs.readFileSync(path.join(root, 'goldens', 'pages', `${name}.html`), 'utf8').matchAll(/(?:href|src)="(\/[^"]+)"|url\(["']?(\/[^)"']+)/g)].map((match) => match[1] ?? match[2])));
  const unresolved = [...new Set(build.fixtures.flatMap((fixture) => fixture.unresolvedLocalReferences))].sort();
  assert.ok(synced.size > 0, 'the synced pages hold no root-relative reference');
  assert.deepEqual(unresolved, [...synced].sort());
});

test('every schema block type gets a page: its fields, its golden and every renderer\'s result', () => {
  const out = path.join(tmp, 'blocks');
  const result = generateDocsSite(out);
  const definitions = readBlockSchema(path.join(root, 'spec')).definitions;
  const types = Object.keys(definitions.blocks).sort();
  assert.ok(types.length >= MIN_BLOCK_GOLDENS, `${types.length} types`);
  assert.equal(result.blocks, types.length);
  assert.deepEqual(fs.readdirSync(path.join(out, 'blocks')).sort(), types.map((type) => `${type}.html`).sort());
  const index = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  const reports = fs.readdirSync(path.join(root, 'conformance')).filter((file) => file.endsWith('.json')).map((file) => JSON.parse(fs.readFileSync(path.join(root, 'conformance', file))));
  assert.ok(reports.length >= 6, `${reports.length} reports`);
  const build = JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json')));
  const known = new Set(build.blocks.flatMap((block) => block.unresolvedLocalReferences));
  for (const type of types) {
    const file = path.join(out, 'blocks', `${type}.html`);
    const html = fs.readFileSync(file, 'utf8');
    assert.ok(index.includes(`href="blocks/${type}.html"`), `index: no link to ${type}`);
    for (const field of Object.keys(definitions.blocks[type].properties).filter((name) => name !== 'type')) assert.ok(html.includes(`<td><code>${field}</code></td>`), `${type}: no field ${field}`);
    const goldenFile = path.join(root, 'goldens', 'blocks', `${type}.golden.json`);
    if (fs.existsSync(goldenFile)) {
      assert.ok(html.includes(JSON.parse(fs.readFileSync(goldenFile)).expectedHtml), `${type}: golden is not the exact bytes`);
      for (const report of reports) {
        const row = report.rows.find((candidate) => candidate.type === type);
        assert.ok(row, `${report.renderer}: no row for ${type}`);
        assert.ok(html.includes(`<td>${row.status}${row.via ? ` (${row.via})` : ''}</td>`) && html.includes(`<td>${report.renderer}`), `${type}: no result from ${report.renderer}`);
      }
    } else {
      assert.equal(type, 'master-ref', 'only master-ref has no golden today');
      assert.match(html, /The pack holds no golden/);
    }
    for (const target of localLinks(file)) {
      if (target.startsWith('/')) assert.ok(known.has(target), `${type}: ${target} is not in the build manifest`);
      else assert.ok(fs.existsSync(path.resolve(path.dirname(file), target.split('#')[0])), `${type}: missing ${target}`);
    }
  }
  for (const name of ['paper-surface.css', 'code-tokens.css']) assert.deepEqual(fs.readFileSync(path.join(out, 'css', name)), fs.readFileSync(path.join(root, 'goldens', 'css', name)));
});

test('the site ships a self-contained playground, linked and listed in the build manifest', () => {
  const out = path.join(tmp, 'playground');
  generateDocsSite(out);
  const page = fs.readFileSync(path.join(out, 'playground.html'), 'utf8');
  // The pre-rendered tour doc may link out (a reader's click, not a load); the rest of the page may not.
  const fallback = fallbackHtml(playgroundExamples());
  assert.ok(page.includes(fallback), 'the page carries the tour doc pre-rendered');
  const html = page.replace(fallback, '');
  const targets = [...html.matchAll(/(?:href|src)="([^"]*)"/g)].map((match) => match[1]);
  assert.ok(targets.includes('playground/playground.js') && targets.includes('playground/paper-surface.css'), targets.join(' '));
  for (const target of targets) {
    assert.doesNotMatch(target, /^(?:[a-z]+:|\/)/i, `playground.html: ${target} is not a local relative file`);
    assert.ok(fs.existsSync(path.resolve(out, target.split('#')[0])), `playground.html: missing ${target}`);
  }
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /<nav>[^]*href="playground.html"[^]*<\/nav>[^]*<main>[^]*href="playground.html"/);
  const build = JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json')));
  const sha = (file) => createHash('sha256').update(fs.readFileSync(path.join(out, file))).digest('hex');
  assert.equal(build.playground.page.file, 'playground.html');
  assert.equal(build.playground.page.sha256, sha('playground.html'));
  assert.equal(build.playground.bundle.file, 'playground/playground.js');
  assert.equal(build.playground.bundle.sha256, sha('playground/playground.js'));
  const marker = JSON.parse(fs.readFileSync(path.join(out, '.portable-doc-docs-site.json'))).files;
  for (const file of ['playground.html', 'playground/playground.js', 'playground/paper-surface.css']) assert.equal(marker[file], sha(file), file);
  assert.deepEqual(fs.readFileSync(path.join(out, 'playground', 'paper-surface.css')), fs.readFileSync(path.join(root, 'packages', 'react', 'paper-surface.css')));
});

test('the spec page renders SPEC.md: its tables, its diagram as code and its links on GitHub', () => {
  const out = path.join(tmp, 'spec');
  generateDocsSite(out);
  const spec = fs.readFileSync(path.join(out, 'spec.html'), 'utf8');
  assert.ok(spec.includes('<a href="https://github.com/FRIKKern/portable-doc/blob/main/docs/decisions/0014-callout-content-and-body.md">0014</a>'), 'no link to the 0014 decision');
  assert.ok(!spec.includes('](docs/'), 'raw Markdown link syntax left in spec.html');
  assert.match(spec, /<table>[\s\S]*<td><code>spec\/blocks\.schema\.json<\/code><\/td>/);
  assert.match(spec, /<pre><code>today \(until R4\.2\)/);
  assert.ok(!spec.includes('<pre class="spec">'));
  assert.equal(spec.match(/<h1[\s>]/g)?.length, 1, 'spec.html should hold exactly one h1');
  assert.ok(spec.includes('<h2 id="spec">Spec<a class="anchor" href="#spec"'), "SPEC.md's own title not rendered one level down");
});

test('describeType says what a schema node takes', () => {
  for (const [node, words] of [
    [{ type: 'string' }, 'string'],
    [{ type: ['string', 'number'] }, 'string or number'],
    [{ type: 'integer', minimum: 1, maximum: 6 }, 'integer from 1 to 6'],
    [{ anyOf: [{ type: 'integer', minimum: 1, maximum: 6 }, { enum: ['1', '2'] }] }, 'integer from 1 to 6 or "1" | "2"'],
    [{ type: 'array', items: { $ref: '#' } }, 'array of block'],
    [{ type: 'array', items: { $ref: '#/definitions/inline' } }, 'array of inline'],
    [{ type: 'object', properties: { b: {}, a: {} } }, 'object with a, b'],
    [{ const: 'x' }, '"x"'],
    [{}, 'any'],
  ]) assert.equal(describeType(node), words);
});

test('the generator rejects repository and filesystem roots as output', () => {
  const packageHash = createHash('sha256').update(fs.readFileSync(path.join(root, 'package.json'))).digest('hex');
  assert.throws(() => generateDocsSite(root), /contains the repository/);
  assert.throws(() => generateDocsSite(path.dirname(root)), /contains the repository/);
  assert.throws(() => generateDocsSite(path.parse(root).root), /contains the repository/);
  assert.throws(() => generateDocsSite(path.join(root, 'scripts', 'site')), /repository output must be/);
  assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root, 'package.json'))).digest('hex'), packageHash);
});

test('headings with image labels and line breaks use the whole label for the contents and anchor', () => {
  const html = renderSpec('![A &amp; B](test.png)  \n`C` < D\n-------\n');
  assert.match(html, /<a href="#a-b-c-d">A &amp; B C &lt; D<\/a>/);
  assert.match(html, /<h3 id="a-b-c-d">/);
  assert.match(html, /class="anchor" href="#a-b-c-d"/);
});

test('a dangling output symlink fails before the generator reads its inputs', (t) => {
  const out = path.join(tmp, 'dangling-output');
  fs.symlinkSync(path.join(tmp, 'absent'), out, 'junction');
  t.mock.method(fs, 'readFileSync', () => { throw new Error('unexpected input read'); });
  assert.throws(() => generateDocsSite(out), { message: `refusing symlinked output path ${out}` });
  assert.ok(fs.lstatSync(out).isSymbolicLink());
});

test('host IDs must be safe filenames before the generator looks up images', (t) => {
  const alias = path.join(tmp, 'temp-alias');
  const temp = path.join(tmp, 'temp');
  fs.mkdirSync(temp);
  fs.symlinkSync(temp, alias, 'junction');
  const previous = process.env.TMPDIR;
  process.env.TMPDIR = alias;
  t.after(() => {
    if (previous === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = previous;
  });
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...args) => path.basename(file) === 'manifest.json'
    ? JSON.stringify({ hosts: [{ id: '../other' }] })
    : read(file, ...args));
  assert.throws(() => generateDocsSite(path.join(alias, 'bad-host')), /invalid host ID/);
  assert.deepEqual(fs.readdirSync(temp), []);
});

test('existing and symlinked destinations fail closed without touching their files', () => {
  const occupied = path.join(tmp, 'occupied');
  fs.mkdirSync(occupied);
  fs.writeFileSync(path.join(occupied, 'sentinel.txt'), 'keep me\n');
  assert.throws(() => generateDocsSite(occupied), /without an ownership marker/);
  assert.equal(fs.readFileSync(path.join(occupied, 'sentinel.txt'), 'utf8'), 'keep me\n');

  const target = path.join(tmp, 'symlink-target');
  const link = path.join(tmp, 'symlink-output');
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'sentinel.txt'), 'still here\n');
  fs.symlinkSync(target, link);
  assert.throws(() => generateDocsSite(link), /symlinked output path/);
  assert.equal(fs.readFileSync(path.join(target, 'sentinel.txt'), 'utf8'), 'still here\n');

  const parentTarget = path.join(tmp, 'parent-target');
  const parentLink = path.join(tmp, 'parent-link');
  fs.mkdirSync(parentTarget);
  fs.writeFileSync(path.join(parentTarget, 'sentinel.txt'), 'parent kept\n');
  fs.symlinkSync(parentTarget, parentLink);
  assert.throws(() => generateDocsSite(path.join(parentLink, 'site')), /symlinked output path/);
  assert.equal(fs.readFileSync(path.join(parentTarget, 'sentinel.txt'), 'utf8'), 'parent kept\n');
  assert.deepEqual(fs.readdirSync(tmp).filter((name) => name.startsWith('.portable-doc-docs-site-')), []);
});

test('an owned output rejects extra or modified files and preserves them', () => {
  const out = path.join(tmp, 'owned');
  generateDocsSite(out);
  fs.writeFileSync(path.join(out, 'sentinel.txt'), 'unrelated\n');
  assert.throws(() => generateDocsSite(out), /unowned or missing files/);
  assert.equal(fs.readFileSync(path.join(out, 'sentinel.txt'), 'utf8'), 'unrelated\n');

  fs.rmSync(path.join(out, 'sentinel.txt'));
  fs.appendFileSync(path.join(out, 'index.html'), 'changed');
  assert.throws(() => generateDocsSite(out), /generated output was modified/);
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /changed$/);
  assert.deepEqual(fs.readdirSync(tmp).filter((name) => name.startsWith('.portable-doc-docs-site-')), []);
});

test('a mid-generation failure preserves the owned output and removes staging', () => {
  const out = path.join(tmp, 'mid-generation');
  generateDocsSite(out);
  const before = tree(out);
  const stagingBefore = fs.readdirSync(tmp).filter((name) => name.startsWith('.portable-doc-docs-site-')).sort();
  const copyFileSync = fs.copyFileSync;
  let copies = 0;
  fs.copyFileSync = (...args) => {
    copies += 1;
    if (copies === 2) throw new Error('planted mid-generation copy failure');
    return copyFileSync(...args);
  };
  try {
    assert.throws(() => generateDocsSite(out), /planted mid-generation copy failure/);
  } finally {
    fs.copyFileSync = copyFileSync;
  }
  assert.equal(copies, 2);
  assert.deepEqual(tree(out), before);
  assert.deepEqual(fs.readdirSync(tmp).filter((name) => name.startsWith('.portable-doc-docs-site-')).sort(), stagingBefore);
});

test('the command line takes --out=<dir> and refuses unknown flags in one line', () => {
  const script = path.join(root, 'scripts', 'generate-docs-site.mjs');
  const out = path.join(tmp, 'cli-site');
  const wrote = spawnSync(process.execPath, [script, `--out=${out}`], { encoding: 'utf8' });
  assert.equal(wrote.status, 0, wrote.stderr);
  assert.ok(wrote.stdout.startsWith(`wrote ${out}:`), wrote.stdout);
  assert.ok(!wrote.stdout.includes('../'), wrote.stdout);
  assert.ok(fs.existsSync(path.join(out, 'index.html')));
  for (const args of [['--bogus'], ['--output', out], ['--out']]) {
    const refused = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    assert.equal(refused.status, 1, args.join(' '));
    assert.equal(refused.stdout, '');
    assert.match(refused.stderr, /^docs:site: [^\n]+\n$/);
  }
  const first = path.join(tmp, 'cli-twice-a');
  const second = path.join(tmp, 'cli-twice-b');
  const twice = spawnSync(process.execPath, [script, '--out', first, '--out', second], { encoding: 'utf8' });
  assert.equal(twice.status, 1, twice.stderr);
  assert.equal(twice.stdout, '');
  assert.match(twice.stderr, /^docs:site: [^\n]*--out[^\n]*\n$/);
  assert.ok(!fs.existsSync(first));
  assert.ok(!fs.existsSync(second));
  for (const flag of ['--help', '-h']) {
    const help = spawnSync(process.execPath, [script, flag], { encoding: 'utf8' });
    assert.equal(help.status, 0, flag);
    assert.match(help.stdout, /^usage: docs:site \[--out <dir>\][^\n]*\n$/);
    assert.equal(help.stderr, '');
  }
});
