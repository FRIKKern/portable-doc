// Every command's usage ends with an Exit: line, and scripts and hooks branch on those codes.
// Each line is read into a table of code and cause; each cause a temp folder can produce is run
// in-process and must return its documented code. A cause no test here can produce (git history,
// a hook in the checkout, Ctrl-C) is in NOT_PRODUCED with the reason.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { after, test } from 'node:test';
import { main } from './index.js';
import { loadCommands } from './registry.js';

// A code: 0, 1, 2, 3 or 130 standing alone, not the 1 of "1,000" or "1 to 6".
const CODE = /(?<![\w,.-])(0|1|2|3|130)(?![\w.]|,\d| to \d)/g;

/** A usage's Exit: line as a Map from code to its cause, the words up to the next code. */
function exitTable(usage) {
  assert.equal(usage.split('Exit:').length, 2, 'one Exit: line in the usage');
  const text = usage.slice(usage.indexOf('Exit:') + 'Exit:'.length).replace(/\s+/g, ' ');
  const marks = [...text.matchAll(CODE)];
  const table = new Map();
  marks.forEach((m, i) => {
    const cause = text.slice(m.index + m[0].length, marks[i + 1]?.index ?? text.length).replace(/^[\s,;:]+|[\s,;.]+$/g, '');
    table.set(Number(m[1]), [table.get(Number(m[1])), cause].filter(Boolean).join('; '));
  });
  return table;
}

const commands = await loadCommands();
const TABLES = new Map([...commands.values()].map((c) => [c.name, exitTable(c.usage)]));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-exit-codes-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const at = (...names) => path.join(tmp, ...names);
const put = (name, value) => (fs.mkdirSync(path.dirname(at(name)), { recursive: true }), fs.writeFileSync(at(name), typeof value === 'string' ? value : JSON.stringify(value)), at(name));

const words = (value) => [{ type: 'text', value }];
const heading = { type: 'heading', level: 1, content: words('Harbour') };
const para = { type: 'paragraph', content: words('The tide turns at noon.') };
const nope = { type: 'nope' };
const clean = put('clean.json', { blocks: [heading, para] });
const same = put('same.json', { blocks: [heading, para] });
const invalid = put('invalid.json', { blocks: [heading, para, nope] });
const outside = put('outside.json', { blocks: [nope, heading, para] }); // invalid outside the #harbour section
const notDoc = put('not-doc.json', { name: 'pkg' });
const bad = put('bad.json', '{ "blocks": [');
const missing = at('missing.json');
const lintBad = put('lint-bad.json', { blocks: [heading, para, { type: 'paragraph', content: [] }] });
const old = put('old.json', { blocks: [{ type: 'heading', level: 1, text: 'Harbour' }] });
const withIds = put('ids.json', { blocks: [{ ...heading, id: 'harbour' }, { ...para, id: 'tide' }] });
const linked = put('linked.json', { blocks: [heading, { type: 'paragraph', content: [{ type: 'text', value: 'the chart', marks: [{ type: 'link', href: './gone.json' }] }] }] });
const pictured = put('pictured.json', { blocks: [{ type: 'image', src: './gone.png', alt: 'The quay' }] });
const checklist = put('tasks.json', { blocks: [heading, { type: 'list', ordered: false, task: true, items: [{ checked: false, content: words('Book the berth') }] }] });
const lossy = put('lossy.json', { blocks: [heading, { type: 'image', src: 'https://example.com/quay.png', alt: 'The quay', id: 'cover' }] });
const empty = put('empty.json', { blocks: [] });
const opsNone = put('ops-none.json', []);
const opsRefused = put('ops-refused.json', [{ op: 'patch-block', id: 'zebra', patch: {} }]);
const known = put('known.txt', '');
const note = put('note.md', '# Harbour\n\nFresh words.\n');
const po = put('nb.po', 'msgid ""\nmsgstr "Language: nb\\n"\n');
put('notes/note.md', '# Harbour\n\nThe tide turns at noon.\n');
put('feed/clean.json', { blocks: [heading, para] });
put('feed-bad/bad.json', '{ "blocks": [');
put('feed-not-doc/pkg.json', { name: 'pkg' });
fs.mkdirSync(at('out')); // convert and book write here
const url = ['--base-url', 'https://example.com/'];

// An LSP message stream: Content-Length framed JSON-RPC messages, then the end of stdin.
const lspStream = (...messages) => Readable.from(messages.map((m) => Buffer.from(`Content-Length: ${Buffer.byteLength(JSON.stringify(m))}\r\n\r\n${JSON.stringify(m)}`)));

// [command, args, code, words of the documented cause, stdin stream for lsp]. Run in order: split's second run finds the first's parts.
const CASES = [
  ['validate', [clean], 0, 'every doc is valid'], ['validate', [invalid], 1, 'some doc is invalid'],
  ['explain', [clean], 0, 'every doc is valid'], ['explain', [invalid], 1, 'some doc is invalid'],
  ['format', [clean], 0, 'done'], ['format', ['--check', clean], 1, 'some file is not'],
  ['render', [clean], 0, 'rendered'], ['render', [invalid], 1, 'the doc is invalid'], ['render', ['--section', 'zebra', clean], 2, 'a --section the doc has not'], ['render', ['--round-trip', lossy], 3, 'some blocks not kept'],
  ['convert', [clean, at('out', 'clean.md')], 0, 'converted'], ['convert', [invalid, at('out', 'invalid.md')], 1, 'the doc is invalid'], ['convert', ['--round-trip', lossy, at('out', 'lossy.md')], 3, 'some blocks not kept'],
  ['import', [note], 0, 'imported'], ['import', [at('notes'), '-o', at('imported'), '--check'], 1, 'some doc is missing'], ['import', [at('feed'), '-o', at('imported-none')], 2, 'a folder with no Markdown'],
  ['outline', [clean], 0, 'listed'], ['tree', [clean], 0, 'listed'], ['tree', ['--at', 'zebra', clean], 2, 'no block for the --at key'], ['stats', [clean], 0, 'counted'],
  ['toc', [clean], 0, 'written or up to date'], ['toc', ['--check', clean], 1, 'out of date'], ['toc', [invalid], 1, 'the changed doc does not validate'],
  ['find', ['tide', clean], 0, 'found'], ['find', ['zebra', clean], 1, 'nothing found'], ['search', ['tide', clean], 0, 'found'], ['search', ['zebra', clean], 1, 'nothing found'],
  ['words', [clean], 0, 'listed'], ['words', ['--not-in', known, clean], 1, '--not-in listed a word'], ['excerpt', [clean], 0, 'printed'], ['excerpt', ['--section', 'zebra', clean], 2, 'a --section the doc has not'],
  ['get', [clean, '/blocks/0'], 0, 'printed'], ['get', [clean, 'zebra'], 1, 'a key names no block'],
  ['set', [clean, '/blocks/0', 'level=2'], 0, 'set'], ['set', [clean, 'zebra', 'level=2'], 1, 'no such block'], ['set', [clean, '/blocks/0', 'level=9'], 1, 'the changed doc does not validate'],
  ['apply', [clean, '--ops', opsNone], 0, 'applied'], ['apply', [clean, '--ops', opsRefused], 1, 'an op refused'], ['apply', [clean, '--ops', notDoc], 2, 'ops that are not a list'],
  ['links', [clean], 0, 'listed'], ['links', ['--check', linked], 1, 'a relative address or #name is missing'],
  ['images', [clean], 0, 'listed or nothing missing'], ['images', ['--check', pictured], 1, 'a local image file is missing'],
  ['relink', ['./a.json', './b.json', clean], 0, 'nothing to relink'], ['relink', ['./gone.json', './moved.json', linked], 1, 'some address to relink'],
  ['replace', ['zebra', 'horse', clean], 0, 'nothing found'], ['replace', ['tide', 'flood', clean], 1, 'some text to replace'],
  ['lint', [clean], 0, 'no problems'], ['lint', [lintBad], 1, 'problems listed'],
  ['upgrade', [clean], 0, 'written'], ['upgrade', ['--check', old], 1, 'some file does'],
  ['ids', ['--check', withIds], 0, 'every block has an id'], ['ids', ['--check', clean], 1, 'some block has none'],
  ['split', [clean, '-o', at('parts')], 0, 'written'], ['split', [clean, '-o', at('parts')], 2, 'a file already there'], ['split', [empty, '-o', at('parts-empty')], 2, 'a doc with no blocks'],
  ['merge', [clean, same], 0, 'written'], ['merge', [clean], 2, 'fewer than two docs'],
  ['diff', [clean, same], 0, 'the docs are the same'], ['diff', [clean, lintBad], 1, 'they differ'],
  ['check', [clean], 0, 'no problems'], ['check', [invalid], 1, 'a problem listed'],
  ['tasks', [clean], 0, ''], ['tasks', ['--check', checklist], 1, 'when an item is open'],
  ['graph', [clean], 0, 'listed'], ['graph', ['--orphans', clean], 1, '--orphans found one'], ['graph', ['--to', at('zebra.json'), clean], 2, 'a --to doc not in the graph'],
  ['post', [clean, '--to', 'slack'], 0, 'printed'], ['post', [invalid, '--to', 'slack'], 1, 'invalid doc'], ['post', [clean, '--to', 'slack', '--section', 'zebra'], 2, 'no such section'],
  ['section', [clean, '#harbour'], 0, 'printed'], ['section', [outside, '#harbour', '--replace', note], 1, 'the new doc does not validate'],
  ['section', [clean, '#zebra'], 2, 'a section the doc has not'], ['section', [lossy, '#harbour', '--format', 'round-trip'], 3, 'some blocks not kept'],
  ['strings', ['export', clean, '--to', 'nb'], 0, 'written'], ['strings', ['import', invalid, po, '--to', 'nb'], 1, 'the translated doc does not validate'],
  ['book', [clean, '-o', at('out', 'clean.epub')], 0, 'written'], ['book', [invalid, '-o', at('out', 'invalid.epub')], 1, 'a doc is invalid'],
  ['feed', [at('feed'), ...url], 0, 'written'], ['feed', [at('feed-bad'), ...url], 2, 'bad JSON'], ['feed', [at('feed-not-doc'), ...url], 2, 'not a doc'],
  ['new', [], 0, 'written'], ['new', ['--template', 'zebra'], 2, 'unknown template'], ['new', [clean], 2, 'the file exists'],
  ['schema', [], 0, 'printed'], ['schema', ['--type', 'zebra'], 2, 'unknown type'], ['completion', ['bash'], 0, 'printed'], ['completion', ['tcsh'], 2, 'usage error'],
  ['codes', [], 0, 'listed'], ['codes', ['--find', 'zebra'], 1, 'no code holds the --find words'], ['codes', ['zebra'], 2, 'unknown code'],
  ['types', [], 0, 'listed'], ['types', ['--field', 'zebra'], 1, 'no type has the field'], ['types', ['zebra'], 2, 'unknown type'], ['types', ['--tier', 'zebra'], 2, 'unknown tier'],
  ['lsp', [], 0, 'after shutdown then exit', () => lspStream({ jsonrpc: '2.0', id: 1, method: 'shutdown' }, { jsonrpc: '2.0', method: 'exit' })],
  ['lsp', [], 1, 'on exit without shutdown', () => lspStream({ jsonrpc: '2.0', method: 'exit' })], ['lsp', [], 1, 'when stdin ends first', () => lspStream()],
  ['watch', [at('zebra')], 2, 'a folder that cannot be watched'], ['hook', ['zebra'], 2, 'usage error'], ['history', [], 2, 'usage error'], ['blame', [], 2, 'usage error'],
];

// The codes no case here can produce, and why.
const NOT_PRODUCED = {
  history: { 0: 'needs commits that hold the file in a git repository' },
  blame: { 0: 'needs commits that hold the doc in a git repository' },
  hook: { 0: 'installs into the git checkout the test runs in', 1: 'reads the git checkout the test runs in' },
  preview: { 0: 'stops on Ctrl-C', 130: 'a second Ctrl-C in a shell' },
  watch: { 0: 'stops on Ctrl-C' },
};

// Each file reader's arguments around one file, for the unreadable, bad JSON and not-a-doc causes its Exit: line names.
const SHAPES = {
  validate: (f) => [f], explain: (f) => [f], format: (f) => [f], render: (f) => [f], convert: (f) => [f, at('out', 'sweep.md')], import: (f) => [f],
  outline: (f) => [f], tree: (f) => [f], stats: (f) => [f], toc: (f) => [f], find: (f) => ['tide', f], search: (f) => ['tide', f], words: (f) => [f],
  excerpt: (f) => [f], get: (f) => [f, '/blocks/0'], set: (f) => [f, '/blocks/0', 'level=2'], apply: (f) => [f, '--ops', opsNone], links: (f) => [f],
  images: (f) => [f], relink: (f) => ['./a.json', './b.json', f], replace: (f) => ['tide', 'flood', f], lint: (f) => [f], upgrade: (f) => [f], ids: (f) => [f],
  split: (f) => [f, '-o', at('parts-sweep')], merge: (f) => [clean, f], diff: (f) => [f, clean], check: (f) => [f], tasks: (f) => [f], graph: (f) => [f],
  post: (f) => [f, '--to', 'slack'], section: (f) => [f, '#harbour'], strings: (f) => ['export', f, '--to', 'nb'], book: (f) => [f, '-o', at('out', 'sweep.epub')],
};
const SWEEP = [['unreadable', missing], ['bad JSON', bad], ['not a doc', notDoc]];

async function call(name, args, stdin) {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false, env: {}, ...(stdin ? { stdinStream: stdin() } : {}) };
  r.status = await main([name, ...args], io);
  return r;
}

async function expect(name, args, code, why, stdin) {
  const cause = TABLES.get(name)?.get(code);
  assert.ok(cause !== undefined, `${name}: its Exit: line documents no ${code}`);
  assert.ok(cause.includes(why), `${name}: ${code} is documented as "${cause}", not as "${why}"`);
  const r = await call(name, args, stdin);
  assert.equal(r.status, code, `portable-doc ${name} ${args.join(' ')}: "${why}" is documented as exit ${code}, got ${r.status}\n${r.stderr}`);
}

test('every Exit: line parses to a table with a usage error, and each documented code has a case or a reason', () => {
  assert.equal(TABLES.size, commands.size);
  for (const [name, table] of TABLES) {
    assert.ok(table.get(2)?.includes('usage error'), `${name}: no "2 usage error" in its Exit: line`);
    for (const code of table.keys()) {
      const covered = CASES.some(([n, , c]) => n === name && c === code) || Object.hasOwn(NOT_PRODUCED[name] ?? {}, code);
      assert.ok(covered, `${name}: exit ${code} (${table.get(code)}) has no case and no reason it cannot be produced`);
    }
  }
  for (const [name, reasons] of Object.entries(NOT_PRODUCED)) for (const code of Object.keys(reasons)) assert.ok(TABLES.get(name)?.has(Number(code)), `NOT_PRODUCED ${name} ${code}: not a documented code`);
  for (const name of Object.keys(SHAPES)) assert.ok(commands.has(name), `SHAPES ${name}: no such command`);
});

test('each producible cause returns the code its command documents', async () => {
  for (const [name, args, code, why, stdin] of CASES) await expect(name, args, code, why, stdin);
});

test('every command exits 2 for an unknown option, its usage error', async () => {
  for (const name of commands.keys()) await expect(name, ['--no-such-option'], 2, 'usage error');
});

test('each file reader exits 2 for the unreadable file, bad JSON and non-doc its Exit: line names', async () => {
  let ran = 0;
  for (const [name, shape] of Object.entries(SHAPES)) {
    for (const [why, file] of SWEEP) if (TABLES.get(name).get(2).includes(why)) await expect(name, shape(file), 2, why), ran++;
  }
  assert.ok(ran >= 70, `only ${ran} causes swept`);
});
