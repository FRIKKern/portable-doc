import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { builtinModules } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parse } from 'acorn';
import { readBlockSchema } from '../packages/validate/spec-schema.js';
import { packedFiles } from './lib/npm-pack.mjs';

// F05: a new app renders a doc with one npm i and at most 10 lines. scripts/ten-lines.test.mjs holds the
// example to the npm release; this file holds this checkout's packages to the same promise. The app is a
// folder outside the repo whose node_modules has only what `npm pack` would ship of @portable-doc/react,
// text and validate (copied, never linked, so a file left out of a pack or an import reaching outside a
// package fails here; validate's after its own prepack ran on a copy of it), and links to the third-party
// packages they name. Each import in the packed code, read by parsing it, stays inside its pack or names
// node or a dependency its package.json lists. In it run the example's own
// render.mjs and fixtures/f05/app.mjs, 10 lines over all three packages, on every golden block input and
// on fixtures/f05/features.json (synthetic). Pure Node: no browser, no network.

const root = fileURLToPath(new URL('..', import.meta.url));
const PACKAGES = ['react', 'text', 'validate'];
const at = (...p) => path.join(root, ...p);
const read = (...p) => fs.readFileSync(at(...p), 'utf8');
const run = promisify(execFile);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-f05-'));
const app = path.join(tmp, 'app');
const docs = path.join(tmp, 'docs');
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const GOLDENS = fs.readdirSync(at('goldens/blocks')).filter((f) => f.endsWith('.golden.json')).sort();
const FEATURES = at('scripts/fixtures/f05/features.json');
/** Each golden's input as a one-block doc file: [name, path, doc]. */
const goldenDocs = () =>
  GOLDENS.map((name) => {
    const golden = JSON.parse(read('goldens/blocks', name));
    const doc = { title: golden.type, blocks: [golden.input] };
    const file = path.join(docs, name);
    fs.writeFileSync(file, JSON.stringify(doc));
    return [name, file, doc];
  });

// validate's prepack (scripts/pack-validate-schema.mjs in) copies the schema into the package and points
// schema.js at the copy. Run in the repo it would change files other tests read meanwhile, so it runs, as
// npm runs it, in a copy of validate laid out as the repo is (its folder, the script and spec/), and
// validate's pack is that copy's after it ran.
function preparedValidate() {
  const mirror = path.join(tmp, 'mirror');
  const dir = path.join(mirror, 'packages/validate');
  fs.cpSync(at('packages/validate'), dir, { recursive: true, filter: (src) => !/[/\\]node_modules([/\\]|$)/.test(src) });
  for (const file of ['scripts/pack-validate-schema.mjs', 'spec']) fs.cpSync(at(file), path.join(mirror, file), { recursive: true });
  const r = spawnSync('npm', ['run', 'prepack', '--silent'], { cwd: dir, encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, `validate's prepack failed: ${r.stderr}`);
  return dir;
}

before(() => {
  assert.ok(fs.existsSync(at('packages/react/dist/index.mjs')), 'packages/react/dist is not built: run npm run react:build (npm test and npm run check build it first)');
  fs.mkdirSync(docs);
  const third = new Set();
  for (const name of PACKAGES) {
    const dir = name === 'validate' ? preparedValidate() : at('packages', name);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    for (const dep of Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies })) if (!dep.startsWith('@portable-doc/')) third.add(dep);
    for (const file of packedFiles(dir)) {
      const to = path.join(app, 'node_modules/@portable-doc', name, file);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(dir, file), to);
    }
  }
  const validate = path.join(app, 'node_modules/@portable-doc/validate');
  assert.ok(fs.existsSync(path.join(validate, 'blocks.schema.json')), "validate's pack has no blocks.schema.json after its prepack");
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(validate, 'blocks.schema.json'), 'utf8')), readBlockSchema(), "validate's packed schema is not the spec's (spec-schema.js)");
  // A third-party package resolves its own dependencies from its real path, the repo's node_modules.
  for (const dep of third) {
    const to = path.join(app, 'node_modules', dep);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.symlinkSync(at('node_modules', dep), to, 'dir');
  }
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'f05-app', private: true, type: 'module' }));
  fs.copyFileSync(at('examples/ten-lines/render.mjs'), path.join(app, 'render.mjs'));
  fs.copyFileSync(at('scripts/fixtures/f05/app.mjs'), path.join(app, 'app.mjs'));
});

/** Run `script` in the app with `args`; fail on a non-zero exit or anything on stderr. */
async function node(script, ...args) {
  const { stdout, stderr } = await run(process.execPath, [script, ...args], { cwd: app, encoding: 'utf8', timeout: 60000, maxBuffer: 64 << 20 }).catch((e) => {
    throw new Error(`node ${script} ${args.map((a) => path.basename(a)).join(' ')} failed: ${e.stderr || e.message}`);
  });
  assert.equal(stderr, '', `node ${script} wrote to stderr`);
  return stdout;
}

const nonBlank = (file) => fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).length;

test('render.mjs and app.mjs each have at most 10 non-blank lines and import only package entry points', () => {
  for (const file of ['examples/ten-lines/render.mjs', 'scripts/fixtures/f05/app.mjs']) {
    const lines = nonBlank(at(file));
    assert.ok(lines > 0 && lines <= 10, `${file} has ${lines} non-blank lines`);
    const from = [...read(file).matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    for (const spec of from) assert.match(spec, /^(node:[a-z]+|@portable-doc\/(react|text|validate))$/, `${file} imports ${spec}`);
  }
  const imports = [...read('scripts/fixtures/f05/app.mjs').matchAll(/from '(@portable-doc\/[a-z]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(imports, PACKAGES.map((p) => `@portable-doc/${p}`));
});

/**
 * Each specifier a file's code names: in JS, parsed, every import, re-export, dynamic import and require of a
 * string, so a quote in a comment or a string cannot hide one; in a .d.ts, every from, import and require.
 */
function specifiers(file, text) {
  if (/\.d\.(m|c)?ts$/.test(file)) return [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]/g)].map((m) => m[1]);
  const out = [];
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node.type !== 'string') return;
    if (/^(Import|ExportNamed|ExportAll)Declaration$|^ImportExpression$/.test(node.type) && typeof node.source?.value === 'string') out.push(node.source.value);
    if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'require' && typeof node.arguments[0]?.value === 'string') out.push(node.arguments[0].value);
    for (const v of Object.values(node)) if (v && typeof v === 'object') walk(v);
  };
  walk(parse(text, { ecmaVersion: 'latest', sourceType: file.endsWith('.cjs') ? 'script' : 'module' }));
  return out;
}

test('each relative import in a packed file names a file in the same pack', () => {
  const missing = [];
  let checked = 0;
  for (const name of PACKAGES) {
    const pkg = path.join(app, 'node_modules/@portable-doc', name);
    const files = fs.readdirSync(pkg, { recursive: true }).filter((f) => /\.(m|c)?js$|\.d\.(m|c)?ts$/.test(f));
    assert.ok(files.length > 0, `@portable-doc/${name}: no code in the pack`);
    for (const file of files) {
      const text = fs.readFileSync(path.join(pkg, file), 'utf8');
      for (const spec of specifiers(file, text).filter((s) => /^\.{1,2}\//.test(s))) {
        checked++;
        const target = path.resolve(path.dirname(path.join(pkg, file)), spec);
        const candidates = [target, target.replace(/\.(m|c)?js$/, '.d.$1ts'), target.replace(/\.js$/, '.d.ts')];
        if (!target.startsWith(pkg + path.sep) || !candidates.some((c) => fs.existsSync(c))) missing.push(`@portable-doc/${name}/${file}: ${spec}`);
      }
    }
  }
  assert.ok(checked > 0, 'no relative import was checked');
  assert.deepEqual(missing, []);
});

test('each bare import in a packed file is node, the package itself, a dependency its package.json names or one of its own #imports to a file it packs', () => {
  const stray = [];
  let checked = 0;
  for (const name of PACKAGES) {
    const pkg = path.join(app, 'node_modules/@portable-doc', name);
    const manifest = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8'));
    const named = [manifest.name, ...Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies })];
    const own = (spec) => spec.startsWith('#') && typeof manifest.imports?.[spec] === 'string' && fs.existsSync(path.join(pkg, manifest.imports[spec]));
    for (const file of fs.readdirSync(pkg, { recursive: true }).filter((f) => /\.(m|c)?js$/.test(f))) {
      for (const spec of specifiers(file, fs.readFileSync(path.join(pkg, file), 'utf8')).filter((s) => !/^\.{1,2}\//.test(s))) {
        checked++;
        if (!spec.startsWith('node:') && !builtinModules.includes(spec) && !own(spec) && !named.some((dep) => spec === dep || spec.startsWith(`${dep}/`))) stray.push(`@portable-doc/${name}/${file}: ${spec}`);
      }
    }
  }
  assert.ok(checked > 0, 'no bare import was checked');
  assert.deepEqual(stray, [], 'a packed file imports a package its package.json does not name');
});

test('every export of the three packages loads in the app by import and by require, from its own node_modules', async () => {
  const text = path.join(app, 'node_modules/@portable-doc/text');
  const subpaths = [
    '@portable-doc/react',
    '@portable-doc/react/field-blocks',
    '@portable-doc/react/embed',
    '@portable-doc/text',
    ...['formats', 'writers'].flatMap((dir) => fs.readdirSync(path.join(text, dir)).filter((f) => f.endsWith('.js')).map((f) => `@portable-doc/text/${dir}/${f.slice(0, -3)}`)),
    '@portable-doc/validate',
  ];
  const assets = ['@portable-doc/react/paper-surface.css', '@portable-doc/react/next-starter.css', '@portable-doc/react/package.json'];
  const probe = path.join(app, 'probe.mjs');
  fs.writeFileSync(
    probe,
    `import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const out = {};
for (const s of ${JSON.stringify(subpaths)}) {
  const m = await import(s);
  out[s] = { resolved: require.resolve(s), names: Object.keys(m).length, required: Object.keys(require(s)).length };
}
for (const s of ${JSON.stringify(assets)}) out[s] = { resolved: require.resolve(s), names: 1, required: 1 };
process.stdout.write(JSON.stringify(out));
`,
  );
  const out = JSON.parse(await node(probe));
  const home = fs.realpathSync(path.join(app, 'node_modules/@portable-doc')) + path.sep;
  assert.deepEqual(Object.keys(out).sort(), [...subpaths, ...assets].sort());
  for (const [s, { resolved, names, required }] of Object.entries(out)) {
    assert.ok(fs.realpathSync(resolved).startsWith(home), `${s} resolved to ${resolved}, outside the app`);
    assert.ok(names > 0 && required > 0, `${s} exports nothing`);
  }
});

test("the example's render.mjs, copied alone, renders every golden input as the repo's renderer does", async () => {
  const { renderPortableDocument } = await import(at('packages/react/dist/index.mjs'));
  const entries = goldenDocs();
  // ADR 0014's approved split takes goldens/blocks from 80 goldens to the 46 of the public core and its packs.
  assert.ok([80, 46].includes(entries.length), `goldens/blocks has ${entries.length} golden inputs; the F05 sign-off counts 80, ADR 0014's core and packs 46`);
  const html = new Map();
  const queue = [...entries];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let e = queue.shift(); e; e = queue.shift()) html.set(e[0], await node('render.mjs', e[1]));
    }),
  );
  for (const [name, , doc] of entries) {
    assert.notEqual(html.get(name).trim(), '', `${name}: rendered nothing`);
    assert.equal(html.get(name), renderPortableDocument(doc.blocks), `${name}: the packed renderer differs from the repo's`);
  }
});

test('app.mjs validates, renders and writes text for every golden input, the same as the repo', async () => {
  const { renderPortableDocument } = await import(at('packages/react/dist/index.mjs'));
  const { toPlainText } = await import(at('packages/text/index.js'));
  const { validate } = await import(at('packages/validate/index.js'));
  const entries = goldenDocs();
  const lines = (await node('app.mjs', ...entries.map((e) => e[1]))).trimEnd().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, entries.length);
  entries.forEach(([name, , doc], i) => {
    const got = lines[i];
    assert.equal(got.ok, true, `${name}: not a valid doc`);
    assert.equal(validate(doc).ok, true);
    assert.notEqual(got.html.trim(), '', `${name}: no HTML`);
    assert.notEqual(got.text.trim(), '', `${name}: no text`);
    assert.equal(got.html, renderPortableDocument(doc.blocks), `${name}: HTML differs from the repo's`);
    assert.equal(got.text, toPlainText(doc), `${name}: text differs from the repo's`);
  });
});

test('features.json: headings, a paragraph with a field-ref inside a link and wikilinks, a bleed image, a nested list, a table, a callout and code', async () => {
  const doc = JSON.parse(fs.readFileSync(FEATURES, 'utf8'));
  const html = await node('render.mjs', FEATURES);
  const [got] = (await node('app.mjs', FEATURES)).trimEnd().split('\n').map((l) => JSON.parse(l));
  assert.equal(got.html, html, 'app.mjs and render.mjs render the same HTML');
  assert.equal(got.ok, true, 'features.json is a valid doc');
  assert.ok(doc.blocks.some((b) => b.type === 'image' && b.bleed === true), 'the image is stored with bleed');

  const expected = [
    '<h1>Field notes</h1>',
    '<h2>Steps</h2>',
    '<a href="https://example.com/people">see <span class="bp-inline-object" data-inline-type="field-ref"></span></a>',
    '<span data-wikilink="Style guide" class="bp-wikilink bp-wikilink--unresolved">the guide</span>',
    '<span data-wikilink="Glossary" class="bp-wikilink bp-wikilink--unresolved">the glossary</span>',
    '<img src="https://cdn.example.com/wide.png" alt="A wide harbour"',
    '<ol><li><span>Fetch the doc</span><ul><li><span>from the store</span></li></ul></li><li><span>Render it</span></li></ol>',
    '<thead><tr><th class="bp-table__th"><span>Package</span></th><th class="bp-table__th"><span>Gives</span></th></tr></thead>',
    '<td class="bp-table__td"><span>Markdown and plain text</span></td>',
    '<strong>Mind the gap</strong> <span>Escape &lt; &gt; &amp; in text.</span>',
    'const html = renderPortableDocument(doc.blocks)\nif (html.includes(&#39;&lt;h1&gt;&#39;)) done()</pre>',
  ];
  for (const part of expected) assert.ok(html.includes(part), `missing from the HTML: ${part}`);
  assert.equal((html.match(/<img /g) ?? []).length, 1);

  for (const part of ['Field notes', 'the guide and the glossary', 'A wide harbour', '1. Fetch the doc', '   - from the store', 'Markdown and plain text', 'Mind the gap: Escape < > & in text.', "if (html.includes('<h1>')) done()"]) {
    assert.ok(got.text.includes(part), `missing from the text: ${part}`);
  }
});

test('the app sees no package from the repo: a name no pack holds does not resolve', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('@portable-doc/mcp')"], { cwd: app, encoding: 'utf8', timeout: 20000 });
  assert.notEqual(r.status, 0, '@portable-doc/mcp resolved in the app, so it can see the repo workspace');
  assert.match(r.stderr, /ERR_MODULE_NOT_FOUND/);
});
