// SPDX-License-Identifier: Apache-2.0
// Each command's usage ends with an Exit: line, and CI scripts and hooks rely on it. This test reads
// every line into a table of code and cause, then drives each cause it can make in a temp folder and
// requires the code the line gives that cause.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { loadCommands } from './registry.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-exit-codes-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const put = (name, text) => {
  const file = path.join(tmp, name);
  fs.writeFileSync(file, typeof text === 'string' ? text : JSON.stringify(text));
  return file;
};

async function call(args) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  r.status = await main(args, io);
  return r;
}

/** A usage's Exit: line as a Map from code to the words after it: "Exit: 0 ok, 1 problems, 2 usage error" gives 0 → "ok" and so on. */
function exitTable(usage) {
  const at = usage.lastIndexOf('\nExit:');
  if (at === -1) return null;
  const line = usage.slice(at + '\nExit:'.length).replace(/\s+/g, ' ').trim().replace(/\.$/, '');
  // A code opens the line or follows ", " or "; " and is followed by a space: "1,000 levels" or "1 to 6" never is.
  const hits = [...line.matchAll(/(?:^|[,;] )(\d+)(?= )/g)];
  const table = new Map();
  hits.forEach((m, i) => {
    const code = Number(m[1]);
    if (table.has(code)) throw new Error(`code ${code} given twice`);
    table.set(code, line.slice(m.index + m[0].length, i + 1 < hits.length ? hits[i + 1].index : line.length).trim());
  });
  return table;
}

const clean = put('clean.json', { blocks: [{ type: 'heading', level: 1, text: 'Harbour' }, { type: 'paragraph', text: 'The tide table.' }] });
const laid = put('laid.json', `${JSON.stringify(JSON.parse(fs.readFileSync(clean, 'utf8')), null, 2)}\n`);
const other = put('other.json', { blocks: [{ type: 'heading', level: 1, text: 'Harbour' }, { type: 'paragraph', text: 'The fuel dock.' }] });
const missing = path.join(tmp, 'missing.json');
const bad = put('bad.json', '{ "blocks": [ }');
const notDoc = put('package.json', { name: 'pkg' });
const invalid = put('invalid.json', { blocks: [5] });
const jump = put('jump.json', { blocks: [{ type: 'heading', level: 2, text: 'Tides' }, { type: 'heading', level: 4, text: 'Times' }] });
const email = put('email.json', { preheader: 'A preview', blocks: [{ type: 'h1', text: 'Harbour' }] });
const deadLink = put('dead-link.json', { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'see', marks: [{ type: 'link', href: './gone.json' }] }] }] });
const deadImage = put('dead-image.json', { blocks: [{ type: 'image', src: './gone.png', alt: 'A picture' }] });
const cites = put('cites.json', { blocks: [{ type: 'paragraph', content: [{ type: 'code', value: '[@nobody2001]' }] }] });
const open = put('open.json', { blocks: [{ type: 'list', ordered: false, task: true, items: [{ checked: false, text: 'Pack the boat' }] }] });

// Words that name each cause in an Exit: line; the code is the one whose words hold them.
const CAUSE = {
  ok: null, // always 0
  usage: /usage error/,
  missing: /unreadable/,
  json: /bad JSON/,
  'not a doc': /not a doc/,
  invalid: /invalid/,
};

// [command, cause, args after the command, words naming the cause when CAUSE has none].
// A file-reading cause is listed only where the command's Exit: line names it.
const read = (cmd, before = [], afterFile = [], causes = ['missing', 'json', 'not a doc']) => [
  [cmd, 'ok', [...before, clean, ...afterFile]],
  ...causes.map((cause) => [cmd, cause, [...before, { missing, json: bad, 'not a doc': notDoc }[cause], ...afterFile]]),
];
const CASES = [
  ...read('validate', [], [], ['missing', 'json']),
  ['validate', 'invalid', [invalid]],
  ...read('explain', [], [], ['missing', 'json']),
  ['explain', 'invalid', [invalid]],
  ...read('render', [], [], ['missing', 'json']),
  ['render', 'invalid', [invalid]],
  ...read('lint'),
  ['lint', 'lint problem', [jump], /problems listed/],
  ...read('outline'),
  ...read('anchors'),
  ...read('words'),
  ...read('excerpt'),
  ...read('meta', ['--suggest-summary']),
  ...read('tasks'),
  ...read('tags'),
  ...read('related'),
  ...read('duplicates'),
  ...read('vars'),
  ['approve', 'ok', [put('approve.json', { blocks: [{ type: 'paragraph', text: 'The policy.' }] }), '--by', 'Ana']],
  ...['missing', 'json', 'not a doc'].map((cause) => ['approve', cause, [{ missing, json: bad, 'not a doc': notDoc }[cause], '--by', 'Ana']]),
  ...read('redact'),
  ...read('accessibility'),
  ...read('tui-surface'),
  ['tui-surface', 'findings', [jump], /checkpoint needs changes/],
  ...read('email-audit').slice(1),
  ['email-audit', 'ok', [email]],
  ['email-audit', 'findings', [clean], /checkpoint needs changes/],
  ...read('web-audit'),
  ['web-audit', 'findings', [jump], /checkpoint needs changes/],
  ...read('inventory'),
  ...read('badge', ['--metric', 'docs']),
  ['accessibility', 'below --min', ['--min', '100', jump], /below --min/],
  ['tasks', 'open item', ['--check', open], /item is open/],
  ...read('cite'),
  ['cite', 'missing citation', ['--check', cites, '--references', clean], /citation is missing/],
  ...read('find', ['tide']),
  ['find', 'nothing found', ['zebra', clean], /nothing found/],
  ...read('search', ['tide']),
  ['search', 'nothing found', ['zebra', clean], /nothing found/],
  ...read('which', ['harbour']),
  ['which', 'nothing found', ['zebra', clean], /nothing found/],
  ...read('index'),
  ...read('get', [], ['/blocks/0']),
  ['get', 'no such block', [clean, 'no-such-id'], /names no block/],
  ...read('section', [], ['#harbour']),
  ['section', 'no such section', [clean, '#no-such-section'], /section the doc has not/],
  ...read('set', [], ['no-such-id', 'text=x'], ['missing', 'json', 'not a doc']).filter(([, cause]) => cause !== 'ok'),
  ['set', 'no such block', [clean, 'no-such-id', 'text=x'], /no such block/],
  ...read('diff', [], [laid]),
  ['diff', 'docs differ', [clean, other], /they differ/],
  ...read('links', [], [], ['missing', 'json']),
  ['links', 'dead link', ['--check', deadLink], /is missing/],
  ...read('images'),
  ['images', 'missing image', ['--check', deadImage], /is missing/],
  ...read('stats', [], [], ['missing', 'json']),
  ...read('tree', [], [], ['missing', 'json']),
  ['format', 'ok', ['--check', laid]],
  ['format', 'missing', ['--check', missing]],
  ['format', 'json', ['--check', bad]],
  ['format', 'not laid out', ['--check', clean], /some file is not/],
  ['toc', 'missing', ['--check', missing]],
  ['toc', 'json', ['--check', bad]],
  ['toc', 'not a doc', ['--check', notDoc]],
  ['toc', 'stale toc', ['--check', clean], /out of date/],
  ['codes', 'ok', []],
  ['codes', 'unknown code', ['no_such_code'], /unknown code/],
  ['codes', 'no code found', ['--find', 'zzqxjv'], /no code holds/],
  ['types', 'ok', []],
  ['types', 'unknown type', ['no-such-type'], /unknown type/],
  ['types', 'no type has the field', ['--field', 'zzqxjv'], /no type has the field/],
  ['completion', 'ok', ['bash']],
  ['completion', 'usage', ['no-such-shell']],
  ['schema', 'ok', []],
  ['formats', 'ok', []],
  ['formats', 'usage', ['--reads', '--writes']],
  ['config', 'ok', [tmp]],
  ['config', 'unset key', ['--key', 'lint.only', tmp], /unset/],
  ['config', 'ok', ['--check', tmp]],
  ['versions', 'ok', [tmp]],
  ['versions', 'usage', [missing]],
  ['preflight', 'fails', [tmp], /an area fails/],
  ['preflight', 'usage', [missing]],
];

// The commands whose other causes need what a temp folder cannot give, so only their unknown flag is driven here.
const NOT_DRIVEN = {
  blame: 'git history', changelog: 'git history', history: 'git history', hook: 'a git checkout', check: 'git (--staged, --since) beyond what validate and lint drive',
  post: 'the network (a webhook)', preview: 'a server, a port and Ctrl-C (130)', watch: 'a watched folder and Ctrl-C', lsp: 'an editor on stdin',
  cards: 'a folder of docs and the landing doc it writes', faq: 'a CSV inside the working folder and the doc it writes',
  book: 'an EPUB build and the built React package', bundle: 'a doc with files beside it and an output zip', feed: 'the built React package and an output folder', digest: 'a folder of dated docs and git history', report: 'an output file',
  convert: 'an output file', import: 'Markdown input and output files', init: 'a folder to set up', doctor: 'a git checkout, a config and a docs folder', new: 'templates and an output file',
  apply: 'an ops file', append: 'input on stdin and a doc it rewrites', merge: 'two docs and an output', 'merge-file': 'three docs as git merges them', 'move-section': 'two docs it rewrites', rename: 'docs it moves and relinks',
  lock: 'a doc it rewrites (lock-cmd.test.mjs)', unlock: 'a doc it rewrites (lock-cmd.test.mjs)',
  relink: 'docs it rewrites', replace: 'docs it rewrites', translations: 'a folder of docs in several languages, and git for stale ones', terms: 'a folder and the portable-doc.json --write adds to', split: 'an output folder', publish: 'a folder of docs and a site folder', strings: 'a translation file',
  upgrade: 'docs with old names', ids: 'docs it rewrites', graph: 'a folder of linked docs', table: 'a doc with a table it rewrites',
};

const commands = await loadCommands();
const tables = new Map([...commands.values()].map((c) => [c.name, exitTable(c.usage)]));

/** The one code whose words in `name`'s Exit: line hold `words`. */
function documented(name, words) {
  const codes = [...tables.get(name)].filter(([, said]) => words.test(said)).map(([code]) => code);
  assert.equal(codes.length, 1, `${name}: its Exit: line gives ${codes.length ? `codes ${codes.join(' and ')}` : 'no code'} for ${words}: ${[...tables.get(name)].map(([c, s]) => `${c} ${s}`).join(' | ')}`);
  return codes[0];
}

test('every command ends its usage with an Exit: line giving 0, and 2 for a usage error', () => {
  for (const [name, table] of tables) {
    assert.ok(table, `${name}: its usage has no Exit: line`);
    assert.ok(table.has(0), `${name}: its Exit: line gives no 0`);
    assert.equal(documented(name, CAUSE.usage), 2, `${name}: a usage error is not 2`);
  }
  assert.deepEqual(exitTable('Usage: x\nExit: 0 listed, 1 deeper than 1,000 levels or\nnot 1 to 6; 2 usage error.'), new Map([[0, 'listed'], [1, 'deeper than 1,000 levels or not 1 to 6'], [2, 'usage error']]));
});

test('every command is driven for its causes here or named with what its other causes need', () => {
  const driven = new Set(CASES.map(([name]) => name));
  for (const name of commands.keys()) assert.ok(driven.has(name) !== Object.hasOwn(NOT_DRIVEN, name), `${name}: drive its causes in CASES or name it in NOT_DRIVEN, not both or neither`);
  for (const name of Object.keys(NOT_DRIVEN)) assert.ok(commands.has(name), `NOT_DRIVEN names ${name}, not a command`);
});

test('every command exits with its documented code for an unknown flag', async () => {
  for (const name of commands.keys()) {
    const r = await call([name, '--no-such-flag']);
    assert.equal(r.status, documented(name, CAUSE.usage), `${name} --no-such-flag: ${r.stderr}`);
  }
});

test('every command exits with the code its Exit: line gives each cause made here', async () => {
  for (const [name, cause, args, words] of CASES) {
    const want = cause === 'ok' ? 0 : documented(name, words ?? CAUSE[cause]);
    if (cause === 'ok') assert.ok(tables.get(name).has(0), `${name}: no 0 in its Exit: line`);
    const r = await call([name, ...args]);
    assert.equal(r.status, want, `${name} for ${cause} exits ${r.status}, its Exit: line gives ${want}: ${r.stderr}`);
  }
});
