// SPDX-License-Identifier: Apache-2.0
// fromGoMod reads a go.mod file (gomod-import.js): the module path as the title, its deprecation as a callout,
// a facts table, direct and indirect requires sorted by path, replace (a local path as text, never read),
// exclude and retract; credentials and secret-named values hidden; { } < > kept as text; and hostile inputs
// cut by the import's one work meter in under a second.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { validate } from '@portable-doc/validate';
import { underBudget } from '../../scripts/lib/cpu-budget.mjs';
import { formatOf } from '../cli/import-formats.js';
import { HIDDEN, fromGoMod, hide } from './gomod-import.js';

const FILE = `// Deprecated: use example.com/app/v2 instead.
module example.com/app

go 1.22.1

toolchain go1.23.4

godebug (
	default=go1.21
	API_KEY=abc123secret
)

require golang.org/x/text v0.14.0

require (
	// Errors with stacks.
	github.com/pkg/errors v0.9.1
	example.com/zeta v1.2.3 // pinned for the CLI
	github.com/davecgh/go-spew v1.1.1 // indirect
	golang.org/x/sys v0.15.0 // indirect; via x/text
)

replace example.com/zeta v1.2.3 => example.com/zeta-fork v1.2.4

replace (
	example.com/lib => ../lib // work in progress
	example.com/old => "https://bob:hunter2@git.example.com/old"
)

exclude golang.org/x/net v0.0.1

retract (
	v1.0.0 // published by mistake
	[v1.1.0, v1.1.9] // broken builds
)
`;

const words = (nodes) => nodes.map((n) => (n.type === 'code' ? `\`${n.value}\`` : n.value)).join('');
const short = (b) =>
  b.type === 'heading'
    ? `${'#'.repeat(b.level)} ${words(b.content)}`
    : b.type === 'table'
      ? [b.head, ...b.rows].map((r) => r.map(words).join(' | '))
      : b.type === 'list'
        ? b.items.map((i) => `- ${words(i.content)}`)
        : b.type === 'callout'
          ? `[${b.tone}: ${b.title}] ${words(b.content)}`
          : words(b.content);

test('a go.mod imports to a callout, facts, direct and indirect requires, replace, exclude and retract; secrets hidden and no file read', () => {
  const { doc, notices } = fromGoMod(FILE, undefined, { title: 'go.mod' });
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'example.com/app');
  assert.deepEqual(doc.blocks.map(short), [
    '[warning: Deprecated] use example.com/app/v2 instead.',
    ['Field | Value', 'Module | `example.com/app`', 'Go | `1.22.1`', 'Toolchain | `go1.23.4`', 'Godebug | `default=go1.21`', `Godebug | \`API_KEY=${HIDDEN}\``],
    '# Requires',
    '## Direct',
    ['Module | Version | Note', '`example.com/zeta` | v1.2.3 | pinned for the CLI', '`github.com/pkg/errors` | v0.9.1 | Errors with stacks.', '`golang.org/x/text` | v0.14.0 | '],
    '## Indirect',
    ['Module | Version | Note', '`github.com/davecgh/go-spew` | v1.1.1 | ', '`golang.org/x/sys` | v0.15.0 | via x/text'],
    '# Replace',
    [
      'Module | Version | Replacement | Replacement version | Note',
      '`example.com/zeta` | v1.2.3 | `example.com/zeta-fork` | v1.2.4 | ',
      '`example.com/lib` |  | ../lib |  | work in progress',
      `\`example.com/old\` |  | \`https://${HIDDEN}@git.example.com/old\` |  | `,
    ],
    '# Exclude',
    ['Module | Version | Note', '`golang.org/x/net` | v0.0.1 | '],
    '# Retract',
    ['- `v1.0.0` — published by mistake', '- `[v1.1.0, v1.1.9]` — broken builds'],
  ]);
  const local = doc.blocks.find((b) => b.type === 'table' && b.head.length === 5).rows[1][2];
  assert.deepEqual(local, [{ type: 'text', value: '../lib' }]);
  const all = JSON.stringify(doc);
  for (const secret of ['abc123secret', 'bob', 'hunter2']) assert.equal(all.includes(secret), false, secret);
  assert.deepEqual(notices, []);
  // The reader reads no file and fetches nothing: it has no way to.
  const source = fs.readFileSync(new URL('./gomod-import.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]node:|\bfetch\(|\brequire\(|import\(/);
  // Import picks it by .mod; with no module line the file name is the title.
  assert.equal(formatOf('go.mod', FILE)?.id, 'gomod');
  assert.equal(formatOf('go.mod', 'go 1.22\n').read('go 1.22\n', { name: 'svc/go.mod' }).doc.title, 'go.mod');
});

test('a replace to a URL with user:password keeps the URL whole with the password hidden, and spaced or quoted secrets in comments are hidden', () => {
  const text = 'module example.com/app\n\ngo 1.22\n\n// DB_PASSWORD = g1-s3cret\n// API_KEY="g2-s3cret more"\nrequire example.com/lib v1.2.3 // token: g3-s3cret\n\nreplace example.com/private => https://deploy:g4-s3cret@git.example.com/private v1.0.0\n';
  const json = JSON.stringify(fromGoMod(text).doc);
  for (const secret of ['g1-s3cret', 'g2-s3cret', 'g3-s3cret', 'g4-s3cret']) assert.ok(!json.includes(secret), secret);
  assert.match(json, /https:\/\/\(hidden\)@git\.example\.com\/private/);
  assert.match(json, /v1\.0\.0/);
  for (const s of ['a.'.repeat(200_000), `${'a'.repeat(400_000)} `, '://'.repeat(100_000)]) underBudget(1000, () => fromGoMod(`module m\n// ${s}\n`, { budget: 64 << 20 }));
  // Every place a URL or a secret can be written: versions, go, toolchain, tool, retract, comments of each form.
  const more = 'module m\ngo 1.22 // https://u:h1-s3cret@h\ntoolchain https://u:h2-s3cret@h\ntool https://u:h3-s3cret@h/x\nrequire x https://u:h4-s3cret@h // --api-key=h5-s3cret ${GITHUB_TOKEN}=h6-s3cret {"api_key":"h7-s3cret"} 1PASSWORD=h8-s3cret PASSWORD="h9-s3cret and h9-s3cret"\ngodebug x_token="h12-s3cret h12-s3cret"\nrequire y v1 // {"api_key": "h13-s3cret"} token:"h14-s3cret h14-s3cret" https://u:h15/s3cret#x@h\nexclude x https://u:h10@s3cret@h\nretract [https://u:h11-s3cret@h, v2]\n';
  const all = JSON.stringify(fromGoMod(more).doc);
  const notes = JSON.stringify(fromGoMod('module m\nrequire a v1 // TODO: API_KEY=k1-s3cret see doc: DB_PASSWORD=k2-s3cret note= token=k3-s3cret\nrequire b v1 // msg="hello token=k4-s3cret x=1;token=k5-s3cret Authorization: Bearer k6-s3cret GITHUB_PAT=k7-s3cret DB_PASS=k8-s3cret deploy:k9-s3cret@git.example.com\n').doc);
  for (let i = 1; i <= 9; i++) assert.ok(!notes.includes(`k${i}-s3cret`), `k${i}`);
  const urls = JSON.stringify(fromGoMod('module m\ntool https://m1-s3cret@h/x@y\nrequire c v1 // fetch https://ghp_m2-s3cret@github.com/org/mod@main creds: password: m3-s3cret header: Authorization: Bearer m4-s3cret TODO: API_KEY: m5-s3cret\nreplace a => https://m6-s3cret@host/repo@v1.2.0 v1\n').doc);
  for (let i = 1; i <= 6; i++) assert.ok(!urls.includes(`m${i}-s3cret`), `m${i}`);
  assert.match(urls, /github\.com\/org\/mod@main/);
  const padded = JSON.stringify(fromGoMod('module m\ngodebug x_token=p3-s3cret==\nrequire c v1 // API_KEY=p1-s3cret== --api-key=p2-s3cret== password: p4-s3cret= Authorization: p5-s3cret==\n').doc);
  for (let i = 1; i <= 5; i++) assert.ok(!padded.includes(`p${i}-s3cret`), `p${i}`);
  const lists = JSON.stringify(fromGoMod('module m\nrequire a v1 // https://u:L1x@h,https://v:L2x@h https://u:L3x@p1|https://u:L4x@p2|direct x: token="L5x L6x" y\n').doc);
  for (let i = 1; i <= 6; i++) assert.ok(!lists.includes(`L${i}x`), `L${i}`);
  underBudget(1000, () => fromGoMod(`module m\n// ${'https://u:p/x,'.repeat(70_000)}\n`, { budget: 64 << 20 }));
  for (let i = 1; i <= 15; i++) assert.ok(!all.includes(`h${i}-s3cret`) && !all.includes(`h${i}@s3cret`) && !all.includes(`h${i}/s3cret`), `h${i}`);
});

test('{ } < > in paths, versions and comments stay text', () => {
  const text = '// Deprecated: <script>alert(1)</script> {{ x }}\nmodule "ex.com/<b>{x}"\nrequire ex.com/a v1<i> // {{ note }} <i>\n';
  const { doc } = fromGoMod(text);
  assert.ok(validate(doc).ok);
  assert.equal(doc.title, 'ex.com/<b>{x}');
  assert.deepEqual(doc.blocks.map(short), [
    '[warning: Deprecated] <script>alert(1)</script> {{ x }}',
    ['Field | Value', 'Module | `ex.com/<b>{x}`'],
    '# Requires',
    '## Direct',
    ['Module | Version | Note', '`ex.com/a` | v1<i> | {{ note }} <i>'],
  ]);
  const inline = doc.blocks.flatMap((b) => (b.type === 'table' ? [...b.head, ...b.rows].flat(2) : b.content));
  assert.ok(inline.every((n) => n.type === 'text' || n.type === 'code'));
});

test('100,000 require lines, an unclosed ( block of 1 MB and a 5 MB comment end with the budget notice, each under 1 s', () => {
  const CASES = {
    requires: 'module ex.com/m\n' + 'require example.com/some/module v1.2.3 // indirect\n'.repeat(100_000),
    unclosed: `module ex.com/m\nrequire (\n${'\texample.com/m v1.0.0\n'.repeat(50_000)}`,
    comment: `module ex.com/m\n// ${'x/'.repeat(2_500_000)}\nrequire ex.com/a v1\n`,
  };
  assert.ok(CASES.unclosed.length > 1_000_000 && CASES.comment.length > 5_000_000);
  for (const [name, text] of Object.entries(CASES)) {
    const { doc, notices } = underBudget(1000, () => fromGoMod(text, { budget: 100_000 }));
    assert.ok(validate(doc).ok, name);
    assert.equal(notices.at(-1)?.code, 'import_work_spent', name);
    assert.equal(short(doc.blocks.at(-1)), "The rest of this file was not read: the import's work budget ran out.", name);
  }
  // What was read before the cut is kept.
  assert.ok(fromGoMod(CASES.requires, { budget: 100_000 }).doc.blocks.find((b) => b.type === 'table' && b.head.length === 3).rows.length > 100);
  // Under the default budget they still end in time.
  for (const name of Object.keys(CASES)) assert.ok(validate(underBudget(1000, () => fromGoMod(CASES[name])).doc).ok, name);
});

test('trailing = padding is read once from the end: a long run of = keeps its words, a secret before it is still hidden, in linear time', () => {
  assert.equal(hide('x_token=c2VjcmV0=='), `x_token=${HIDDEN}`);
  assert.equal(hide('a=1;api_key=c2VjcmV0==='), `a=1;api_key=${HIDDEN}`);
  assert.equal(hide('a=b&secret=v=='), `a=b&secret=${HIDDEN}`);
  assert.equal(hide('pass=word='), `pass=${HIDDEN}`);
  assert.equal(hide('=token=abc'), `=token=${HIDDEN}`);
  assert.equal(hide('TOKEN======'), `TOKEN=${HIDDEN}`);
  assert.equal(hide('===='), '====');
  assert.equal(hide('a====x'), 'a====x');
  const run = '='.repeat(100_000);
  // /=+$/ tried again from every = of the run: on main each of these took seconds.
  assert.equal(underBudget(250, () => hide(`${run}x`)), `${run}x`);
  assert.equal(underBudget(250, () => hide(`token=${run}y==`)), `token=${HIDDEN}`);
  assert.equal(underBudget(250, () => hide(`a${run}b;c${run}d`)), `a${run}b;c${run}d`);
  const { doc } = underBudget(250, () => fromGoMod(`module m\nrequire a v1 // ${run}x API_KEY=${run}k1-s3cret==\n`, { budget: 64 << 20 }));
  assert.ok(validate(doc).ok);
  assert.deepEqual(doc.blocks.at(-1).rows, [[[{ type: 'code', value: 'a' }], [{ type: 'text', value: 'v1' }], [{ type: 'text', value: `${run}x API_KEY=${HIDDEN}` }]]]);
});
