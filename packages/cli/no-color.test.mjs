// SPDX-License-Identifier: Apache-2.0
// CI logs, files and pipes must not fill with escape codes. This test runs every command in commands/
// in-process on a sample input with NO_COLOR set, with a non-terminal stdout, and with --color never where
// the command takes it, and finds no escape code in stdout or stderr; a command with no color option
// prints none even on a terminal. diff, the command that colors, still colors under --color always and
// on a terminal. Every colored write goes through colorOn and paint in shared.js; no other shipped file
// builds an SGR code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main } from './index.js';
import { loadCommands } from './registry.js';
import { colorOn, paint } from './shared.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-no-color-'));
const saved = { NO_COLOR: process.env.NO_COLOR, FORCE_COLOR: process.env.FORCE_COLOR };
after(() => {
  for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key];
  else process.env[key] = value;
  fs.rmSync(root, { recursive: true, force: true });
});

const DOC = (text) => JSON.stringify({ title: 'Tide', blocks: [{ type: 'heading', level: 1, text: 'Tide', id: 'tide' }, { type: 'paragraph', text, id: 'p' }, { type: 'list', items: ['Ebb', 'Flood'] }] });
// An escape (ESC or the one-byte CSI) anywhere: a color, a cursor move or a title change.
const ESCAPE = /[\u001b\u009b]/;

// Each command's sample run: C a doc, D a second doc unlike it, OUT/ the run's own folder. lsp, preview,
// watch and hook run until stopped or touch the working repository, so they get --help alone.
const SAMPLES = {
  'email-audit': ['C'], 'tui-surface': ['C'], 'web-audit': ['C'],
  accessibility: ['C'], anchors: ['C'], append: ['C', '--from', 'D'], approve: ['--status', 'OUT/'], preflight: ['OUT/'], apply: ['C', '--ops', 'D'], badge: ['C', '--metric', 'problems'], blame: ['C'], book: ['C', '-o', 'OUT/book.epub'], cards: ['OUT/'], faq: ['--from', 'C'], bundle: ['C', '-o', 'OUT/tide.pdoc.zip'], changelog: ['C', '--since', 'HEAD'], check: ['C'], cite: ['C'], codes: [], completion: ['bash'], config: ['OUT/'],
  convert: ['C', 'OUT/out.md'], diff: ['C', 'D'], digest: ['C', '--since', '2026-11-01', '--base-url', 'https://example.com'], doctor: ['C'], excerpt: ['C'], explain: ['C'], feed: ['C', '--base-url', 'https://example.com'],
  formats: [], find: ['tide', 'C'], format: ['C'], get: ['C', '/blocks/0'], graph: ['C'], history: ['C'], ids: ['C'], images: ['C'], import: ['C'],
  index: ['C', '-o', 'OUT/search.json'], inventory: ['C'], init: ['OUT/site', '--no-hook', '--no-editor', '--yes'], links: ['C'], lint: ['C'], lock: ['C', 'tide'], unlock: ['C', 'tide'], merge: ['C', 'D'], 'merge-file': ['C', 'C', 'D', '-o', 'OUT/merged.json'], meta: ['C', '--suggest-summary'],
  'move-section': ['C', 'Tide', 'D'], new: ['OUT/new.json'], outline: ['C'], post: ['C', '--to', 'slack'], publish: ['C', '--to', 'mkdocs', '-o', 'OUT/site'],
  relink: ['./a.json', './b.json', 'C'], rename: ['C', 'OUT/renamed.json'], render: ['C', '--format', 'markdown'], replace: ['Tide', 'Ebb', 'C'], report: ['C'],
  schema: [], search: ['tide', 'C'], which: ['tide', 'C'], section: ['C', 'Tide'], set: ['C', '/blocks/1', 'text=Ebb'], split: ['C', '-o', 'OUT/parts'], stats: ['C'],
  strings: ['export', 'C', '--to', 'nb'], table: ['C', 'p', 'transpose'], tags: ['C'], related: ['C'], duplicates: ['C'], redact: ['C'], tasks: ['C'], terms: ['--suggest', 'C'], toc: ['C'], translations: ['OUT/'], tree: ['C'], types: [], upgrade: ['C'], validate: ['C'], vars: ['C'], versions: ['OUT/'], words: ['C'],
};
const HELP_ONLY = ['hook', 'lsp', 'preview', 'watch'];

let n = 0;
/** A fresh folder for one run, and `args` with C, D and OUT/ filled in. */
function fill(args) {
  const dir = path.join(root, String(n++));
  fs.mkdirSync(dir);
  const put = (name, text) => (fs.writeFileSync(path.join(dir, name), text), path.join(dir, name));
  const C = put('tide.json', DOC('The tide table.'));
  const D = put('ebb.json', DOC('The ebb table, now longer.'));
  return args.map((a) => (a === 'C' ? C : a === 'D' ? D : a.replace(/^OUT\//, `${dir}/`)));
}

/** One run of main with stdout on a terminal or not and NO_COLOR set or not. */
async function call(args, { tty, noColor }) {
  if (noColor) process.env.NO_COLOR = '1';
  else delete process.env.NO_COLOR;
  delete process.env.FORCE_COLOR;
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: tty };
  r.status = await main(args, io);
  return r;
}

/** The settings under which `command` must print no escape code: NO_COLOR, a pipe, and --color never or, with no color option, a terminal too. */
const settingsOf = (command) => [
  ['NO_COLOR=1 on a terminal', [], { tty: true, noColor: true }],
  ['a non-terminal stdout', [], { tty: false, noColor: false }],
  Object.hasOwn(command.flags ?? {}, '--color') ? ['--color never on a terminal', ['--color', 'never'], { tty: true, noColor: false }] : ['a terminal (it has no color option)', [], { tty: true, noColor: false }],
];

/** Every run of `name` that printed an escape code, one line each naming the command and the setting. */
async function problemsOf(name, command) {
  const problems = [];
  const runs = [['--help', ['--help']], ...(HELP_ONLY.includes(name) ? [] : [[SAMPLES[name].join(' ') || '(no arguments)', SAMPLES[name]]])];
  for (const [shape, args] of runs)
    for (const [setting, extra, how] of settingsOf(command)) {
      const r = await call([name, ...fill(args), ...(shape === '--help' ? [] : extra)], how);
      for (const [stream, text] of [['stdout', r.stdout], ['stderr', r.stderr]]) if (ESCAPE.test(text)) problems.push(`${name} ${shape} under ${setting}: an escape code on ${stream}`);
    }
  return problems;
}

test('colorOn: --color always and never win; auto colors only a terminal without NO_COLOR', () => {
  const tty = { stdoutIsTTY: true };
  const pipe = { stdoutIsTTY: false };
  assert.equal(colorOn('always', pipe, { NO_COLOR: '1' }), true);
  assert.equal(colorOn('never', tty, {}), false);
  assert.equal(colorOn('auto', tty, {}), true);
  assert.equal(colorOn(undefined, tty, {}), true);
  assert.equal(colorOn('auto', tty, { NO_COLOR: '1' }), false);
  assert.equal(colorOn('auto', tty, { NO_COLOR: '' }), true, 'an empty NO_COLOR is unset');
  assert.equal(colorOn('auto', pipe, {}), false);
  assert.equal(colorOn('auto', {}, {}), false);
  assert.equal(paint(true, 31, 'gone'), '\u001b[31mgone\u001b[0m');
  assert.equal(paint(false, 31, 'gone'), 'gone');
});

test('no command prints an escape code under NO_COLOR, a non-terminal stdout or --color never', async () => {
  const commands = await loadCommands();
  assert.ok(commands.size > 40, `found ${commands.size} commands`);
  const unsampled = [...commands.keys()].filter((name) => !Object.hasOwn(SAMPLES, name) && !HELP_ONLY.includes(name));
  assert.deepEqual(unsampled, [], 'a new command: give it a row in SAMPLES');
  const problems = [];
  for (const [name, command] of commands) for (const p of await problemsOf(name, command)) problems.push(p);
  assert.deepEqual(problems, []);
});

test('diff still colors under --color always and on a terminal, and not under --markdown', async () => {
  const red = '\u001b[31m';
  const always = await call(['diff', ...fill(['C', 'D', '--color', 'always'])], { tty: false, noColor: true });
  assert.equal(always.status, 1, always.stderr);
  assert.ok(always.stdout.includes('\u001b['), always.stdout);
  const text = await call(['diff', ...fill(['C', 'D', '--text', '--color', 'always'])], { tty: false, noColor: false });
  assert.ok(text.stdout.includes(red) || text.stdout.includes('\u001b[32m'), text.stdout);
  const terminal = await call(['diff', ...fill(['C', 'D'])], { tty: true, noColor: false });
  assert.ok(terminal.stdout.includes('\u001b['), terminal.stdout);
  const markdown = await call(['diff', ...fill(['C', 'D', '--markdown'])], { tty: true, noColor: false });
  assert.ok(!ESCAPE.test(markdown.stdout), markdown.stdout);
});

test('a command writing an escape code itself is a problem naming it', async () => {
  const commands = await loadCommands();
  const validate = commands.get('validate');
  const run = validate.run;
  validate.run = async (args, io) => (io.stdout('\u001b[31mred\u001b[0m\n'), 0);
  try {
    const problems = await problemsOf('validate', validate);
    assert.ok(problems.includes('validate C under a non-terminal stdout: an escape code on stdout'), problems.join('\n'));
    assert.ok(problems.includes('validate C under NO_COLOR=1 on a terminal: an escape code on stdout'), problems.join('\n'));
  } finally {
    validate.run = run;
  }
});

test('no shipped CLI file but shared.js builds a color code; colored writes go through paint', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const SGR = /\\(?:u001b|x1b|033|u\{1b\})\[(?:\d|\$\{)|\u001b\[/i;
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory() && !['node_modules', '__snapshots__', 'test'].includes(entry.name)) walk(file);
      else if (/\.m?js$/.test(entry.name) && !entry.name.endsWith('.test.mjs')) files.push(file);
    }
  };
  walk(here);
  assert.ok(files.length > 100, `found ${files.length} files`);
  const builders = files.filter((file) => SGR.test(fs.readFileSync(file, 'utf8'))).map((file) => path.relative(here, file));
  assert.deepEqual(builders, ['shared.js']);
});
