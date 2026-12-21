import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

// F05: a doc rendered in a new app with one npm i and at most 10 lines (examples/ten-lines).
// render.mjs runs against the workspace @portable-doc/react dist, which the root test run builds first, so
// it cannot see what npm holds: the names it imports are held to RELEASED, what the pinned version on npm
// exports (read from its published tarball), so a user's `npm i` gets every name it uses.
const RELEASED = { version: '0.1.0-alpha.1', names: ['PortableDoc', 'renderPortableDocument'] };

const dir = new URL('../examples/ten-lines/', import.meta.url);
const script = fileURLToPath(new URL('render.mjs', dir));
const read = (name) => fs.readFileSync(new URL(name, dir), 'utf8');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-ten-lines-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function render(...args) {
  const run = spawnSync(process.execPath, [script, ...args], { cwd: tmp, encoding: 'utf8', timeout: 20000 });
  assert.equal(run.status, 0, run.stderr || run.error?.message);
  return run.stdout;
}

test('render.mjs has at most 10 non-blank lines', () => {
  const lines = read('render.mjs').split('\n').filter((line) => line.trim());
  assert.ok(lines.length > 0 && lines.length <= 10, `render.mjs has ${lines.length} non-blank lines`);
});

test('package.json has exactly one dependency, @portable-doc/react, and no build step', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), ['@portable-doc/react']);
  assert.equal(pkg.devDependencies, undefined);
  assert.equal(pkg.scripts?.build, undefined);
});

test('render.mjs imports only names the pinned @portable-doc/react on npm exports', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.dependencies['@portable-doc/react'], RELEASED.version, 'package.json pins the version RELEASED was read from; update both when a new release is out');
  const imports = [...read('render.mjs').matchAll(/import \{([^}]*)\} from '@portable-doc\/react'/g)].flatMap((m) => m[1].split(',').map((n) => n.trim()).filter(Boolean));
  assert.ok(imports.length > 0, 'render.mjs imports from @portable-doc/react');
  for (const name of imports) assert.ok(RELEASED.names.includes(name), `${name} is not in @portable-doc/react ${RELEASED.version} on npm; use a released name or wait for the release`);
});

test("the README's code block is render.mjs, beside the one npm i line", () => {
  const readme = read('README.md');
  const js = readme.match(/```js\n([^]*?)```/);
  assert.ok(js, 'README.md has a js code block');
  assert.equal(js[1], read('render.mjs'));
  assert.match(readme, /^npm i @portable-doc\/react$/m);
});

test('the README and F05 link to a replay of the same install, source, doc and HTML', () => {
  const readme = read('../../README.md');
  assert.ok(readme.includes('```sh\nnpm i @portable-doc/react\nnode render.mjs > doc.html\n```'));
  const gif = 'docs/images/ten-lines.gif';
  assert.ok(readme.includes(`](${gif})`));
  assert.ok(read('../../JOURNEYS.md').split('\n').some(line => line.startsWith('| F05 |') && line.includes(`](${gif})`)));

  const recording = fs.readFileSync(new URL('../../' + gif, dir));
  assert.equal(recording.toString('ascii', 0, 6), 'GIF89a');
  // Recreate the recorder's zeroed checksum field before hashing the entire animation.
  const match = /F05 ([a-f0-9]{64})/.exec(recording.toString('latin1'));
  assert.ok(match, 'missing F05 checksum');
  recording.fill('0', match.index + 4, match.index + match[0].length);
  const inputs = [RELEASED.version, read('render.mjs'), read('doc.json'), render()];
  const stamp = createHash('sha256').update(inputs.join('\0')).update('\0').update(recording).digest('hex');
  assert.equal(match[1], stamp, 'demo changed: verify the npm release and run uv run scripts/record-ten-lines.py');
});

test("running render.mjs prints doc.json's heading and paragraph as HTML", () => {
  const doc = JSON.parse(read('doc.json'));
  const heading = doc.blocks.find((b) => b.type === 'heading');
  const paragraph = doc.blocks.find((b) => b.type === 'paragraph');
  const html = render();
  const escaped = heading.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  assert.match(html, new RegExp(`<h1[^>]*>${escaped}</h1>`));
  assert.ok(html.includes(`>${paragraph.content[0].value}</p>`), 'the paragraph is on the page');
});

test('< > & { } in doc text stay text', () => {
  const file = path.join(tmp, 'hostile.json');
  const value = 'a <script>alert(1)</script> & {b} } {';
  fs.writeFileSync(file, JSON.stringify({ title: 'T', blocks: [{ type: 'heading', level: 2, text: '<i>H</i>' }, { type: 'paragraph', content: [{ type: 'text', value }] }] }));
  const html = render(file);
  assert.ok(!html.includes('<script>alert') && !html.includes('<i>H'), 'no markup from doc text');
  assert.ok(html.includes('a &lt;script&gt;alert(1)&lt;/script&gt; &amp; {b} } {'), 'the paragraph is escaped text');
  assert.ok(html.includes('&lt;i&gt;H&lt;/i&gt;'), 'the heading is escaped text');
});
