// SPDX-License-Identifier: Apache-2.0
// A user's mistake is never a crash. This test runs every command in commands/ in-process with each bad
// input it can make in a temp folder: a missing path, a folder where a file goes, bad JSON, JSON that is not
// a doc, a binary file, an unreadable folder, an unknown flag, a flag missing its value and -o into a
// read-only folder. Each run must resolve (an error escaping main is what the shell prints as a crash),
// print no stack frame and no engine error text, and, when it fails, say so on stderr naming the input,
// with a code its usage's Exit: line lists.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { loadCommands } from './registry.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-no-stack-'));
const locked = [];
after(() => {
  for (const dir of locked) fs.chmodSync(dir, 0o755);
  fs.rmSync(root, { recursive: true, force: true });
});

const DOC = JSON.stringify({ blocks: [{ type: 'heading', level: 1, text: 'Tide' }, { type: 'paragraph', text: 'The tide table.' }] });
// chmod does not hold back root, so a locked folder is only a bad input for anyone else.
const canLock = process.platform !== 'win32' && process.getuid?.() !== 0;
const KINDS = ['missing', 'folder', 'bad JSON', 'not a doc', 'binary', ...(canLock ? ['unreadable folder'] : [])];

let n = 0;
/** A fresh folder per run, as new and init make what is missing, and its paths: C a clean doc, RO a read-only folder, F the bad input of `kind`. */
function setUp(kind) {
  const dir = path.join(root, String(n++));
  fs.mkdirSync(dir);
  const put = (name, text) => (fs.writeFileSync(path.join(dir, name), text), path.join(dir, name));
  const RO = path.join(dir, 'ro');
  fs.mkdirSync(RO);
  fs.writeFileSync(path.join(RO, 'doc.json'), DOC);
  const unreadable = path.join(dir, 'locked');
  fs.mkdirSync(unreadable);
  fs.writeFileSync(path.join(unreadable, 'a.json'), DOC);
  if (canLock) {
    fs.chmodSync(RO, 0o555);
    fs.chmodSync(unreadable, 0o000);
    locked.push(RO, unreadable);
  }
  fs.mkdirSync(path.join(dir, 'folder.json'));
  const F = {
    missing: path.join(dir, 'missing.json'),
    folder: path.join(dir, 'folder.json'),
    'bad JSON': put('bad.json', '{ "blocks": [ }'),
    'not a doc': put('package.json', '{ "name": "pkg" }'),
    binary: put('binary.json', Buffer.from([0x00, 0x01, 0xff, 0xfe, 0x80, 0x00])),
    'unreadable folder': unreadable,
  }[kind];
  return { dir, C: put('clean.json', DOC), RO, RODOC: path.join(RO, 'doc.json'), F };
}

// The argument shapes each command takes, with F where the bad input goes. Every command gets the flag
// cases too. lsp, preview and watch run until stopped, so they get those alone (watch also a missing folder).
const SHAPES = {
  'email-audit': [['F']], 'tui-surface': [['F']], 'web-audit': [['F']],
  accessibility: [['F']], anchors: [['F']], append: [['F', '--from', 'C'], ['C', '--from', 'F']], approve: [['F', '--by', 'Ana'], ['--status', 'F']], preflight: [['F']], bundle: [['F'], ['F', '-o', 'OUT/doc.pdoc.zip']], apply: [['F', '--ops', 'C'], ['C', '--ops', 'F']], badge: [['F', '--metric', 'problems'], ['F', '--metric', 'docs', '-o', 'OUT/docs.svg']], blame: [['F']], book: [['F', '-o', 'OUT/book.epub']], cards: [['F']], faq: [['--from', 'F'], ['--from', 'F', '-o', 'OUT/faq.json']], changelog: [['F', '--since', 'HEAD']], check: [['F']], cite: [['F']], config: [['F']],
  convert: [['F', 'OUT/out.md']], diff: [['F', 'C'], ['C', 'F']], doctor: [['F']], excerpt: [['F']], explain: [['F']], meta: [['F', '--suggest-summary'], ['F', '--suggest-summary', '--write']],
  digest: [['F', '--since', '2026-11-01', '--base-url', 'https://example.com']], feed: [['F', '--base-url', 'https://example.com']], find: [['tide', 'F']], format: [['F'], ['F', '--write']], get: [['F', '/blocks/0']],
  graph: [['F']], history: [['F']], ids: [['F']], images: [['F']], import: [['F']], index: [['F', '-o', 'OUT/search.json']], inventory: [['F'], ['F', '-o', 'OUT/inventory.csv']], init: [['F']], links: [['F']], lint: [['F']], lock: [['F', '#tide'], ['--list', 'F']], unlock: [['F', '#tide']],
  merge: [['F', 'C'], ['C', 'F']], 'merge-file': [['F', 'C', 'C'], ['C', 'F', 'C'], ['C', 'C', 'F']], 'move-section': [['F', 'Tide', 'C'], ['C', 'Tide', 'F']], new: [['F']], outline: [['F']],
  post: [['F', '--to', 'slack']], publish: [['F', '--to', 'mkdocs', '-o', 'OUT/site']], relink: [['./a.json', './b.json', 'F']], rename: [['F', 'OUT/renamed.json']], render: [['F']],
  replace: [['Tide', 'Ebb', 'F']], report: [['F']], search: [['tide', 'F']], which: [['tide', 'F']], section: [['F', 'Tide']], set: [['F', '/blocks/1', 'text=Ebb']],
  split: [['F', '-o', 'OUT/parts']], stats: [['F']], strings: [['export', 'F', '--to', 'nb'], ['import', 'C', 'F', '--to', 'nb']], table: [['F', 'prices', 'transpose']], tags: [['F']], related: [['F']], duplicates: [['F']], redact: [['F']], tasks: [['F']], terms: [['--suggest', 'F']], toc: [['F', '--check']], translations: [['F']],
  tree: [['F']], upgrade: [['F']], validate: [['F']], vars: [['F']], versions: [['F']], words: [['F']], watch: [['missing']],
};
// Writes into the read-only folder: -o where the command takes it, --write on a doc that sits there.
const WRITES = {
  append: [['RODOC', '--from', 'C', '--write']], approve: [['RODOC', '--by', 'Ana']], book: [['C', '-o', 'RO/book.epub']], bundle: [['C', '-o', 'RO/doc.pdoc.zip']], convert: [['C', 'RO/out.md']], format: [['RODOC', '--write']], ids: [['C', '-o', 'RO/out.json'], ['RODOC', '--write']], lock: [['RODOC', '/blocks/1']], unlock: [['RODOC', '/blocks/1']],
  faq: [['--from', 'C', '-o', 'RO/faq.json']], index: [['C', '-o', 'RO/search.json']], inventory: [['C', '-o', 'RO/inventory.csv']], merge: [['C', 'C', '-o', 'RO/out.json']], 'merge-file': [['C', 'C', 'C', '-o', 'RO/out.json']], new: [['RO/new.json']], relink: [['./a.json', './b.json', 'RODOC', '--write']], render: [['C', '-o', 'RO/out.md', '--format', 'markdown']],
  replace: [['Tide', 'Ebb', 'RODOC', '--write']], schema: [['-o', 'RO/schema.json']], set: [['RODOC', '/blocks/1', 'text=Ebb']], split: [['C', '-o', 'RO/parts']],
  tasks: [['C', '--ics', '-o', 'RO/tasks.ics']], toc: [['RODOC', '--write']], upgrade: [['RODOC', '--write']], redact: [['C', '-o', 'RO/out.json']],
};

/** The codes a usage's Exit: line lists ("Exit: 0 ok, 1 problems, 2 usage error" gives 0, 1, 2). */
function exitCodes(usage) {
  const at = usage.lastIndexOf('\nExit:');
  if (at === -1) return [0, 1, 2];
  return [...usage.slice(at + '\nExit:'.length).replace(/\s+/g, ' ').matchAll(/(?:^ ?|[,;] )(\d+)(?= )/g)].map((m) => Number(m[1]));
}

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

/** Each run as [command, what it is fed, args, the words stderr must hold when it fails]. */
function runs(name) {
  const list = [
    [name, 'an unknown flag', () => ['--no-such-flag'], '--no-such-flag'],
    ...(name === 'lsp' ? [] : [[name, 'a flag missing its value', () => ['-o'], '-o']]),
  ];
  const fill = (shape, s) => shape.map((a) => (a === 'F' ? s.F : a === 'C' ? s.C : a === 'RODOC' ? s.RODOC : a === 'missing' ? path.join(s.dir, 'missing') : a.replace(/^RO\//, `${s.RO}/`).replace(/^OUT\//, `${s.dir}/`)));
  for (const shape of SHAPES[name] ?? []) {
    if (!shape.includes('F')) list.push([name, `${shape.join(' ')}`, (s) => fill(shape, s), 'missing']);
    else for (const kind of KINDS) list.push([name, `${kind} as ${shape.join(' ')}`, (s) => fill(shape, s), kind]);
  }
  if (canLock) for (const shape of WRITES[name] ?? []) list.push([name, `a read-only folder for ${shape.join(' ')}`, (s) => fill(shape, s), 'ro']);
  return list;
}

const ENGINE = /^ {4}at \S|^\w*Error:|\b(?:ENOENT|EISDIR|EACCES|ENOTDIR|EPERM|EROFS|ELOOP): |\b(?:scandir|open|mkdir|lstat|stat) '/m;

/** What is wrong with `command`'s answers to every bad input, one line each naming the command and the input; and how many runs failed. */
async function problemsOf(name, command) {
  const codes = exitCodes(command.usage);
  const problems = [];
  let failures = 0;
  for (const [, fed, argsOf, names] of runs(name)) {
    const s = setUp(KINDS.find((k) => fed.startsWith(k)) ?? 'missing');
    const args = argsOf(s);
    const at = `${name} fed ${fed}`;
    let r;
    try {
      r = await call([name, ...args]);
    } catch (error) {
      problems.push(`${at}: threw ${error?.name}: ${String(error?.message).split('\n')[0]}`);
      continue;
    }
    const said = `${r.stderr}\n${r.stdout}`;
    if (ENGINE.test(said)) problems.push(`${at}: printed engine text: ${said.match(ENGINE)[0]}`);
    if (r.status === 0) continue;
    failures++;
    if (!codes.includes(r.status)) problems.push(`${at}: exit ${r.status}, not one of the listed ${codes.join(', ')}`);
    if (r.status === 2 && !r.stderr.trim()) problems.push(`${at}: exit 2 with nothing on stderr`);
    // A usage error is about the command line, and prints the usage after its line; any other failure names its input.
    if (r.stderr.includes('\n\nUsage: ')) continue;
    const input = names === 'ro' ? args.find((a) => a.startsWith(s.RO)) : names.startsWith('-') ? names : args.find((a) => a.startsWith(s.dir));
    if (input !== undefined && ![input, path.basename(input), path.dirname(input)].some((w) => said.includes(w))) problems.push(`${at}: exit ${r.status} and no word names ${input}: ${r.stderr.split('\n')[0]}`);
  }
  return { problems, failures };
}

test('no command prints a stack trace or engine error text for a bad input, and each failure names it with a listed exit code', async () => {
  const commands = await loadCommands();
  assert.ok(commands.size > 40, `found ${commands.size} commands`);
  const unshaped = [...commands.keys()].filter((name) => !Object.hasOwn(SHAPES, name) && !['codes', 'completion', 'formats', 'hook', 'lsp', 'preview', 'schema', 'types'].includes(name));
  assert.deepEqual(unshaped, [], 'a new command takes files: give it a row in SHAPES');
  const problems = [];
  let failures = 0;
  for (const [name, command] of commands) {
    const found = await problemsOf(name, command);
    for (const p of found.problems) problems.push(p);
    failures += found.failures;
  }
  assert.ok(failures > 200, `only ${failures} runs failed: the bad inputs are not reaching the commands`);
  assert.deepEqual(problems, []);
});

test('an error escaping a command is a problem naming the command and the input', async () => {
  const commands = await loadCommands();
  const validate = commands.get('validate');
  const run = validate.run;
  validate.run = async () => {
    throw new Error('boom');
  };
  try {
    const { problems } = await problemsOf('validate', validate);
    assert.ok(problems.includes('validate fed missing as F: threw Error: boom'), problems.join('\n'));
    assert.ok(problems.includes('validate fed an unknown flag: threw Error: boom'), problems.join('\n'));
  } finally {
    validate.run = run;
  }
});
