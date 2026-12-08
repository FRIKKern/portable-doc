import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from './index.js';
import { MAX_VALUE_DEPTH, validate } from '@portable-doc/validate';

const bin = path.join(path.dirname(fileURLToPath(import.meta.url)), 'bin', 'portable-doc.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc diff-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const write = (value, name = `doc-${n++}.json`) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  return file;
};
async function call(args, { tty = false } = {}) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: tty };
  r.status = await main(args, io);
  return r;
}

const p = (id, text) => ({ id, type: 'paragraph', text });
const before = [{ id: 'h', type: 'heading', level: 2, text: 'Plans' }, p('p1', 'The quick brown fox jumps.'), p('p2', 'Stays put.'), p('m', 'Moves up.')];
const afterDoc = [p('m', 'Moves up.'), { id: 'h', type: 'heading', level: 2, text: 'Plans' }, p('p1', 'The quick red fox jumps.'), p('p2', 'Stays put.'), { id: 'c', type: 'callout', tone: 'info', text: 'New.' }];

test('diff reports a changed paragraph with its word diff, an added block and a moved block, and exits 1; equal docs exit 0', async () => {
  const [a, b] = [write(before), write(afterDoc)];
  const r = await call(['diff', a, b]);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(r.stdout.split('\n').slice(1), [
    '> paragraph m: moved [3] → [0]',
    '~ paragraph p1: text: The quick [-brown-]{+red+} fox jumps.',
    '+ callout c at [4]',
    '',
  ]);
  assert.match(r.stdout, /^.*doc-0\.json → .*doc-1\.json: 1 added, 0 removed, 1 moved, 1 changed\n/);
  const same = await call(['diff', a, write(JSON.parse(JSON.stringify(before)))]);
  assert.deepEqual([same.status, same.stdout], [0, '']);
});

test('field changes, marks in inline content, removed blocks and envelope keys each get a line', async () => {
  const a = write({ title: 'Old', blocks: [{ id: 'h', type: 'heading', level: 2, text: 'Hi' }, { id: 'n', type: 'callout', tone: 'info', text: 'x' }, { id: 'q', type: 'paragraph', content: [{ type: 'text', value: 'Say it plainly' }] }, p('gone', 'Bye.')] });
  const b = write({ title: 'New', blocks: [{ id: 'h', type: 'heading', level: 3, text: 'Hi' }, { id: 'n', type: 'callout', tone: 'warn', text: 'x' }, { id: 'q', type: 'paragraph', content: [{ type: 'text', value: 'Say it ' }, { type: 'text', value: 'plainly', marks: ['bold'] }] }] });
  const r = await call(['diff', a, b]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^.*: 0 added, 1 removed, 0 moved, 3 changed, doc keys changed\n/);
  assert.deepEqual(r.stdout.split('\n').slice(1, -1), ['~ doc: title: Old → New', '~ heading h: level: 2 → 3', '~ callout n: tone: info → warn', '~ paragraph q: content: Say it [-plainly-]{+**plainly**+}', '- paragraph gone at [3]']);
});

test('a long value is clipped on a whole character, never half an emoji', async () => {
  // One word, so it prints as a value, clipped, not as a word diff.
  const r = await call(['diff', write({ title: `${'a'.repeat(59)}😀more`, blocks: [] }), write({ title: 'New', blocks: [] })]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^.*: 0 added, 0 removed, 0 moved, 0 changed, doc keys changed\n/);
  assert.deepEqual(r.stdout.split('\n').slice(1, -1), [`~ doc: title: ${'a'.repeat(59)}… → New`]);
  const json = JSON.parse((await call(['diff', '--json', write({ title: 'Old', blocks: [] }), write({ title: 'New', blocks: [] })])).stdout);
  assert.deepEqual(json.summary, { added: 0, removed: 0, moved: 0, changed: 0, doc: true });
});

test('a long block type or id is clipped on a whole character, never half an emoji', async () => {
  const type = `${'t'.repeat(59)}😀more`;
  const id = 'i'.repeat(200);
  const r = await call(['diff', write({ blocks: [{ id, type: 'paragraph', text: 'Old' }] }), write({ blocks: [{ id, type: 'paragraph', text: 'New' }, { id: 'x', type, text: 'Hi' }] })]);
  assert.equal(r.status, 1);
  const lines = r.stdout.split('\n').slice(1, -1);
  assert.deepEqual(lines, [`~ paragraph ${'i'.repeat(60)}…: text: Old → New`, `+ ${'t'.repeat(59)}… x at [1]`]);
  for (const line of lines) assert.ok(line.isWellFormed(), 'no lone surrogate');
});

test('a long extra key in a block is clipped in the line and kept whole in --json', async () => {
  const key = 'k'.repeat(500);
  const a = write({ blocks: [p('p1', 'Same.')] });
  const b = write({ blocks: [{ ...p('p1', 'Same.'), [key]: 1 }] });
  const lines = (await call(['diff', a, b])).stdout.split('\n').slice(1, -1);
  assert.deepEqual(lines, [`~ paragraph p1: ${'k'.repeat(60)}…: (none) → 1`]);
  const json = JSON.parse((await call(['diff', '--json', a, b])).stdout);
  assert.ok(JSON.stringify(json).includes(key), 'the whole key in --json');
});

test('diff reports own properties named like prototype properties as added or removed', async () => {
  const a = write({ blocks: [{ ...p('__proto__', 'Same.'), extra: { ['__proto__']: { flag: true }, constructor: 3 } }] });
  const b = write({ blocks: [{ ...p('__proto__', 'Same.'), extra: { toString: 'new' } }] });
  const plain = await call(['diff', a, b]);
  assert.equal(plain.status, 1, plain.stderr);
  assert.match(plain.stdout, /extra\.__proto__: \{"flag":true\} → \(none\); extra\.constructor: 3 → \(none\); extra\.toString: \(none\) → new/);
  const json = await call(['diff', '--json', a, b]);
  assert.equal(json.status, 1, json.stderr);
  assert.deepEqual(JSON.parse(json.stdout).changes[0].fields, [
    { path: 'extra.__proto__', from: { flag: true } },
    { path: 'extra.constructor', from: 3 },
    { path: 'extra.toString', to: 'new' },
  ]);
});

test('--json parses, is the same for docs whose keys are only reordered, and never carries color', async () => {
  const [a, b] = [write(before), write(afterDoc)];
  const r = await call(['diff', '--json', '--color', 'always', a, b]);
  assert.equal(r.status, 1);
  assert.doesNotMatch(r.stdout, /\u001b/);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.summary, { added: 1, removed: 0, moved: 1, changed: 1, doc: false });
  assert.deepEqual(out.changes.map((c) => [c.kind, c.type, c.id, c.from, c.to]), [['moved', 'paragraph', 'm', 3, 0], ['changed', 'paragraph', 'p1', 1, 2], ['added', 'callout', 'c', null, 4]]);
  assert.deepEqual(out.changes[1].fields, [{ path: 'text', words: [{ op: '=', text: 'The quick ' }, { op: '-', text: 'brown' }, { op: '+', text: 'red' }, { op: '=', text: ' fox jumps.' }] }]);
  const reordered = write(afterDoc.map((blk) => Object.fromEntries(Object.entries(blk).reverse())));
  const again = await call(['diff', '--json', a, reordered]);
  assert.equal(again.stdout.replace(reordered, b), r.stdout);
  assert.equal((await call(['diff', b, reordered])).status, 0);
});

test('--json escapes bidi overrides and line separators, and parses back to the same text', async () => {
  const type = 'rtl\u202egnp\u2028x';
  const r = await call(['diff', '--json', write([]), write([{ type }])]);
  assert.doesNotMatch(r.stdout, /[\u2028-\u202e\u2066-\u2069]/);
  assert.match(r.stdout, /rtl\\u202egnp\\u2028x/);
  assert.equal(JSON.parse(r.stdout).changes[0].type, type);
});

test('blocks without ids match by type and content, in order, so an edit and a move are not shown as remove plus add', async () => {
  const a = write([{ type: 'paragraph', text: 'Alpha beta gamma.' }, { type: 'paragraph', text: 'One two three four.' }, { type: 'divider' }, { type: 'paragraph', text: 'Dropped entirely here.' }]);
  const b = write([{ type: 'paragraph', text: 'One two three five.' }, { type: 'divider' }, { type: 'paragraph', text: 'Alpha beta gamma.' }, { type: 'heading', level: 2, text: 'Dropped entirely here.' }]);
  const out = JSON.parse((await call(['diff', '--json', a, b])).stdout);
  assert.deepEqual(out.summary, { added: 1, removed: 1, moved: 1, changed: 1, doc: false });
  assert.deepEqual(out.changes.map((c) => [c.kind, c.type, c.from, c.to]), [['changed', 'paragraph', 1, 0], ['moved', 'paragraph', 0, 2], ['removed', 'paragraph', 3, null], ['added', 'heading', null, 3]]);
  const text = (await call(['diff', a, b])).stdout;
  assert.match(text, /^~ paragraph at \[0\]: text: One two three \[-four\.-\]\{\+five\.\+\}$/m);
});

test('doc text, ids and file names are escaped, so control characters never reach the terminal', async () => {
  const a = write([p('x\u001b[2J', 'Plain words here.')], 'a\u0007.json');
  const b = write([p('x\u001b[2J', 'Plain \u001b]0;pwned\u0007 words \u009b here.'), { type: 'callout', tone: '\u001b[31m', text: 'x' }]);
  for (const args of [['diff', a, b], ['diff', '--color', 'always', a, b]]) {
    const r = await call(args);
    const raw = r.stdout.replace(/\u001b\[\d+m/g, '');
    assert.doesNotMatch(raw, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/, args.join(' '));
    assert.match(raw, /^~ paragraph x\\u001b\[2J: text: Plain \{\+\\u001b\]0;pwned\\u0007 \+\}words\{\+ \\u009b\+\} here\.$/m);
  }
});

test('color only on a TTY or with --color always; usage and read errors exit 2', async () => {
  const [a, b] = [write(before), write(afterDoc)];
  assert.doesNotMatch((await call(['diff', a, b])).stdout, /\u001b/);
  assert.match((await call(['diff', a, b], { tty: true })).stdout, /\u001b\[31m\[-brown-\]\u001b\[0m/);
  assert.doesNotMatch((await call(['diff', '--color=never', a, b], { tty: true })).stdout, /\u001b/);
  const noColor = process.env.NO_COLOR;
  process.env.NO_COLOR = '1';
  try {
    assert.doesNotMatch((await call(['diff', a, b], { tty: true })).stdout, /\u001b/, 'NO_COLOR turns off auto color on a terminal');
    assert.match((await call(['diff', '--color', 'always', a, b], { tty: true })).stdout, /\u001b\[31m\[-brown-\]\u001b\[0m/, '--color always still colors under NO_COLOR');
  } finally {
    if (noColor === undefined) delete process.env.NO_COLOR;
    else process.env.NO_COLOR = noColor;
  }
  for (const args of [['diff', a], ['diff', a, path.join(tmp, 'missing.json')], ['diff', a, write('{')], ['diff', a, write('{"blocks":3}')], ['diff', '--color', 'pink', a, b]]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /\S/);
  }
});

test('diff --json reports a side it cannot load as JSON on stdout, naming the file, and still exits 2', async () => {
  const a = write(before);
  const missing = path.join(tmp, 'missing.json');
  const r = await call(['diff', '--json', a, missing]);
  assert.equal(r.status, 2);
  assert.equal(r.stderr, '');
  const out = JSON.parse(r.stdout);
  assert.deepEqual([out.equal, out.from, out.to, out.errors.map((e) => e.file)], [false, a, missing, [missing]]);
  assert.match(out.errors[0].message, /\S/);
  const both = JSON.parse((await call(['diff', '--json', write('{'), write('{"blocks":3}')])).stdout);
  assert.equal(both.errors.length, 2);
});

test('a side holding a number past JSON\'s range names it Infinity, as validate does', async () => {
  for (const [text, end] of [['{"blocks":1e999}', 'got blocks Infinity'], ['-1e999', 'got -Infinity']]) {
    const r = await call(['diff', write([]), write(text)]);
    assert.equal(r.status, 2, text);
    assert.ok(r.stderr.split('\n').some((line) => line.endsWith(end)), r.stderr);
  }
});

test('a field 1e999 against null is a change, shown as Infinity', async () => {
  const r = await call(['diff', write('[{"type":"paragraph","id":"p","n":1e999}]'), write('[{"type":"paragraph","id":"p","n":null}]')]);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.ok(r.stdout.includes('n: Infinity → null'), r.stdout);
});

test('diff --json keeps numbers outside the finite range distinct from null', async () => {
  const a = write('{"blocks":[],"value":1e999,"list":[-1e999]}');
  const b = write({ blocks: [], value: null });
  const r = await call(['diff', '--json', a, b]);
  assert.equal(r.status, 1, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).changes[0].fields, [
    { path: 'value', from: Infinity, to: null },
    { path: 'list', from: [-Infinity] },
  ]);
});

test('an empty side says the input is empty, with no line or column', async () => {
  const empty = write('', 'empty.json');
  const r = await call(['diff', write(before), empty]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /: the input is empty$/m);
  assert.doesNotMatch(r.stderr, /bad JSON|line \d/);
});

test('a folder side with a file side is a usage error that names the folder', async () => {
  const folder = fs.mkdtempSync(path.join(tmp, 'side-'));
  const r = await call(['diff', write(before), folder]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, new RegExp(`not a folder and a file: .*${path.basename(folder)} is a folder$`, 'm'));
  assert.doesNotMatch(r.stderr, /EISDIR/);
});

test('a side that is not a doc says what it held, or none when blocks is missing', async () => {
  for (const [side, held] of [['"hi"', 'got "hi"'], [{ title: 'x' }, 'got none']]) {
    const r = await call(['diff', write([]), write(side)]);
    assert.equal(r.status, 2);
    assert.ok(r.stderr.split('\n').some((line) => line.includes(': not a doc: ') && line.endsWith(held)), r.stderr);
  }
});

test('diff options are parsed as for every other command', async () => {
  const [a, b] = [write(before), write(afterDoc)];
  for (const [args, message] of [[['diff', '--json=1', a, b], '--json takes no value'], [['diff', a, b, '--color'], '--color needs a value'], [['diff', '--nope', a, b], 'unknown option --nope']]) {
    const r = await call(args);
    assert.equal(r.status, 2, args.join(' '));
    assert.ok(r.stderr.startsWith(`portable-doc diff: ${message}\n\nUsage: portable-doc diff`), r.stderr);
  }
});

// A temp repo set up with the README's own lines for one driver, run through sh, with `npx` a stub for this bin.
function readmeRepo(driver) {
  const repo = path.join(tmp, `repo-${n++}`);
  const stub = path.join(tmp, `stub-${n++}`);
  fs.mkdirSync(repo);
  fs.mkdirSync(stub);
  fs.writeFileSync(path.join(stub, 'npx'), `#!/bin/sh\nshift\nexec '${process.execPath}' '${bin}' "$@"\n`, { mode: 0o755 });
  const env = { ...process.env, PATH: `${stub}${path.delimiter}${process.env.PATH}`, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: write(''), GIT_CEILING_DIRECTORIES: tmp, GIT_PAGER: 'cat' };
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { env, encoding: 'utf8' });
  git('init', '-q');
  const readme = fs.readFileSync(path.join(path.dirname(bin), '..', 'README.md'), 'utf8');
  const lines = readme.split('\n').filter((l) => l.startsWith(`echo '*.pd.json diff=${driver}'`) || l.startsWith(`git config diff.${driver}.`));
  assert.equal(lines.length, 2, `README lines for ${driver}`);
  for (const line of lines) execFileSync('sh', ['-c', line], { cwd: repo, env });
  return { repo, env, git, diff: (...args) => spawnSync('git', ['-C', repo, 'diff', ...args], { env, encoding: 'utf8' }) };
}

test('the README external diff driver: seven arguments, a new file, a rename, a broken side, a path starting with -, and always exit 0 so git goes on', () => {
  const { repo, env, git, diff } = readmeRepo('portable-doc');
  const put = (name, value) => fs.writeFileSync(path.join(repo, name), typeof value === 'string' ? value : JSON.stringify(value));
  put('notes.pd.json', before);
  put('old-name.pd.json', [p('r', 'Renamed only.')]);
  put('b-broken.pd.json', [p('k', 'Fine for now.')]);
  put('-dash.pd.json', [p('d', 'Dash before.')]);
  git('add', '.');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'one');
  put('notes.pd.json', JSON.stringify(afterDoc, null, 2));
  put('new.pd.json', [p('a', 'Hello.')]);
  put('b-broken.pd.json', '{"blocks": [');
  put('-dash.pd.json', [p('d', 'Dash before.'), p('e', 'Dash added.')]);
  git('mv', 'old-name.pd.json', 'z-new-name.pd.json');
  git('add', '.');
  const r = diff('--cached');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^portable-doc diff a\/b-broken\.pd\.json b\/b-broken\.pd\.json: b\/b-broken\.pd\.json: bad JSON at line 1, column 13: the text ends too early\n/m);
  assert.match(r.stdout, /^portable-doc diff a\/-dash\.pd\.json b\/-dash\.pd\.json: 1 added, 0 removed, 0 moved, 0 changed\n\+ paragraph e at \[1\]\n/m);
  assert.match(r.stdout, /^portable-doc diff a\/new\.pd\.json b\/new\.pd\.json: 1 added, 0 removed, 0 moved, 0 changed\n\+ paragraph a at \[0\]\n/m);
  assert.match(r.stdout, /^portable-doc diff a\/notes\.pd\.json b\/notes\.pd\.json: 1 added, 0 removed, 1 moved, 1 changed\n> paragraph m: moved \[3\] → \[0\]\n/m);
  assert.match(r.stdout, /^portable-doc diff a\/old-name\.pd\.json b\/z-new-name\.pd\.json: the same blocks; only the JSON layout differs\n/m);
  const usage = spawnSync(process.execPath, [bin, 'diff', '--git', 'only', 'three', 'args'], { encoding: 'utf8' });
  assert.equal(usage.status, 2);
  // A reader that quits early, as a pager does, still leaves git at 0, with no error.
  // (git starts a pager only on a terminal, so `| head -1` stands in for it.)
  put('notes.pd.json', Array.from({ length: 20_000 }, (_, i) => p(`n${i}`, `Paragraph ${i}, long enough that the diff fills a pipe.`)));
  const code = path.join(tmp, 'git-exit-code');
  const paged = spawnSync('sh', ['-c', `{ git -C '${repo}' diff; echo $? > '${code}'; } | head -1`], { env, encoding: 'utf8' });
  assert.deepEqual([paged.stdout.split('\n').length, paged.stderr, fs.readFileSync(code, 'utf8').trim()], [2, '', '0']);
});

test('the README textconv driver: git diffs the rendered text, also for a path starting with -, and shows the raw file when it does not parse', () => {
  const { repo, git, diff } = readmeRepo('portable-doc-text');
  fs.writeFileSync(path.join(repo, 'notes.pd.json'), JSON.stringify(before));
  fs.writeFileSync(path.join(repo, '-dash.pd.json'), JSON.stringify([p('d', 'Dash before.')]));
  git('add', '.');
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'one');
  fs.writeFileSync(path.join(repo, 'notes.pd.json'), JSON.stringify(afterDoc, null, 2));
  fs.writeFileSync(path.join(repo, '-dash.pd.json'), JSON.stringify([p('d', 'Dash after.')], null, 2));
  const r = diff();
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^-The quick brown fox jumps\.\n\+The quick red fox jumps\.$/m);
  assert.match(r.stdout, /^-Dash before\.\n\+Dash after\.$/m);
  fs.writeFileSync(path.join(repo, 'notes.pd.json'), '{"blocks": [\n');
  const broken = diff();
  assert.equal(broken.status, 0, broken.stderr);
  assert.match(broken.stdout, /^\+\{"blocks": \[$/m);
});

test('a doc nested past the limit is refused with a clear message, and a string that reads as a number prints quoted', async () => {
  const deep = write(`{"blocks":[{"type":"paragraph","x":${'['.repeat(5000)}${']'.repeat(5000)}}]}`);
  const r = await call(['diff', write(before), deep]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /: nested deeper than 1000 levels\n$/);
  const quoted = await call(['diff', write([{ id: 'h', type: 'heading', level: '2', text: 'x' }]), write([{ id: 'h', type: 'heading', level: 2, text: 'x' }])]);
  assert.match(quoted.stdout, /^~ heading h: level: "2" → 2$/m);
});

test('diff and validate count depth the same way: a doc whose deepest container, holding a number, sits at level MAX_VALUE_DEPTH is diffed; one level more is refused', async () => {
  // In { blocks: [paragraph] }: the doc 1, blocks 2, paragraph 3, x 4, down to the deepest array at level n.
  const at = (n) => {
    let x = [1];
    for (let level = n; level > 4; level--) x = [x];
    return { blocks: [{ id: 'p', type: 'paragraph', text: 'Deep.', x }] };
  };
  const old = write(before);
  const fits = write(at(MAX_VALUE_DEPTH));
  const past = write(at(MAX_VALUE_DEPTH + 1));
  assert.equal(validate(JSON.parse(fs.readFileSync(fits, 'utf8'))).ok, true);
  assert.equal(validate(JSON.parse(fs.readFileSync(past, 'utf8'))).ok, false);
  const ok = await call(['diff', old, fits]);
  assert.equal(ok.status, 1, ok.stderr);
  assert.match(ok.stdout, /^\+ paragraph p at \[0\]$/m);
  const refused = await call(['diff', old, past]);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, new RegExp(`: nested deeper than ${MAX_VALUE_DEPTH} levels\n$`));
  const git = await call(['diff', '--git', 'notes.pd.json', old, 'a'.repeat(40), '100644', past, 'b'.repeat(40), '100644']);
  assert.equal(git.status, 0, git.stderr);
  assert.match(git.stdout + git.stderr, new RegExp(`nested deeper than ${MAX_VALUE_DEPTH} levels`));
});

test('a null is not an absent value: docs that differ only by a null in a row, a field or the doc differ', async () => {
  const cases = [
    [{ blocks: [{ type: 'table', rows: [['x', null, null]] }] }, { blocks: [{ type: 'table', rows: [['x']] }] }, ['rows[0][1]', 'rows[0][2]']],
    [{ blocks: [{ id: 'p', type: 'paragraph', text: 'a', note: null }] }, { blocks: [{ id: 'p', type: 'paragraph', text: 'a' }] }, ['note']],
    [{ title: null, blocks: [] }, { blocks: [] }, ['title']],
    // Without an id the block is matched by similarity, which reads only words: still one changed block, not a remove and an add.
    [{ blocks: [{ type: 'paragraph', text: 'a b', note: null }] }, { blocks: [{ type: 'paragraph', text: 'a b' }] }, ['note']],
    // Inline content that reads the same as Markdown is compared part by part, so a null in it still shows.
    [{ blocks: [{ id: 'q', type: 'paragraph', content: [{ type: 'text', value: 'a', marks: null }] }] }, { blocks: [{ id: 'q', type: 'paragraph', content: [{ type: 'text', value: 'a' }] }] }, ['content[0].marks']],
  ];
  for (const [a, b, paths] of cases) {
    const r = await call(['diff', '--json', write(a), write(b)]);
    assert.equal(r.status, 1, JSON.stringify(a));
    const { summary, changes } = JSON.parse(r.stdout);
    assert.deepEqual(changes.flatMap((c) => c.fields), paths.map((path) => ({ path, from: null })));
    assert.deepEqual([summary.added, summary.removed, summary.moved], [0, 0, 0]);
  }
});

test('a long unchanged word in text is cut as a value is, so the line stays short; --json keeps it whole', async () => {
  const word = 'x'.repeat(5000);
  const a = write([p('p', `${word} a`)]);
  const b = write([p('p', `${word} b`)]);
  const line = (await call(['diff', a, b])).stdout.split('\n')[1];
  assert.ok(line.length < 200, `${line.length} characters`);
  assert.ok(line.endsWith('[-a-]{+b+}'), line);
  assert.equal(JSON.parse((await call(['diff', '--json', a, b])).stdout).changes[0].fields[0].words[0].text, `${word} `);
});

test('diff --markdown lists changes as escaped bullets', async () => {
  const a = write([p('p1', 'Pay the fee now.')]);
  const b = write([p('p1', 'Pay the *fee* now.'), { id: 'c', type: 'callout', tone: 'info', text: 'New.' }]);
  const r = await call(['diff', '--markdown', '--color', 'always', a, b], { tty: true });
  assert.equal(r.status, 1, r.stderr);
  const esc = (s) => s.replace(/[!-/:-@[-`{-~]/g, '\\$&');
  assert.deepEqual(r.stdout.split('\n'), [
    `${esc(a)} → ${esc(b)}: 1 added, 0 removed, 0 moved, 1 changed`,
    '',
    '- **changed** paragraph p1: text: Pay the ~~fee~~**\\*fee\\*** now\\.',
    '- **added** callout c at [1]',
    '',
  ]);
  assert.doesNotMatch(r.stdout, /\u001b/);
  assert.deepEqual([(await call(['diff', '--markdown', a, a])).status, (await call(['diff', '--markdown', a, a])).stdout], [0, '']);
  for (const args of [['diff', '--markdown', '--json', a, b], ['diff', '--git', '--markdown', 'x', a, '0', '100644', b, '1', '100644']]) {
    const bad = await call(args);
    assert.equal(bad.status, 2, args.join(' '));
    assert.match(bad.stderr, /--markdown cannot go with/);
  }
});
