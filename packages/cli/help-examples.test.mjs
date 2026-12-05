// SPDX-License-Identifier: Apache-2.0
// Every example in every command's --help and README section runs as shown. The examples are
// the lines that start "portable-doc " (in the usage, the README section and its console and sh
// blocks, after "$ " and "npx "). Each runs with main() in-process, in a fresh folder holding the
// sample files below, and fails naming its command and line on a usage error (an unknown or
// renamed flag too), any exit 2, a crash or a run over 5 s. A synopsis line's placeholders take
// the values in PLACEHOLDERS, and its optional flag groups ([--json | --github]) are left out.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { loadCommands } from './registry.js';

const para = (id, text) => ({ id, type: 'paragraph', text });
const GUIDE = {
  title: 'Guide',
  blocks: [
    { id: 'intro', type: 'heading', level: 1, text: 'Guide' },
    para('p1', 'Moor at the fuel dock in the Harbor. Install the cli first.'),
    { id: 'setup', type: 'heading', level: 2, text: 'Setup' },
    { id: 'p2', type: 'paragraph', content: [{ type: 'text', value: 'See the tides', marks: [{ type: 'link', href: './tides.json' }] }] },
    { id: 'install', type: 'heading', level: 2, text: 'Install' },
    { id: 'steps', type: 'section', blocks: [para('s1', 'On Linux.'), para('s2', 'On a Mac.')] },
  ],
};
const PLAIN = (title, text) => ({ title, blocks: [{ id: 'h', type: 'heading', level: 2, text: title }, para('p', text)] });
const TWO_DOCS = { 'harbour.json': PLAIN('Harbour', 'The fuel dock in the Harbor.'), 'tides.json': PLAIN('Tides', 'Install cli tables.') };
const NOTE = '# Notes\n\nThe fox jumps over the dog.\n\n- [ ] Fill the fuel tank\n- [x] Check the tides\n';

// The sample files, by the names the examples give them: a doc, a Markdown note, a folder of
// two docs, and the few other inputs examples name. A value that is an object of names is a
// folder; { run } is a file the CLI itself writes, from the files above it, for an example naming it.
const FILES = {
  'guide.json': GUIDE,
  'notes.json': GUIDE,
  'old.json': PLAIN('Old', 'The quick brown fox.'),
  'new.json': PLAIN('New', 'The quick red fox.'),
  'old.yaml': 'port: 8080\nhost: localhost\n',
  'new.yaml': 'port: 9090\nhost: localhost\n',
  'release-1.json': PLAIN('Release 1', 'What changed.'),
  'intro.json': PLAIN('Intro', 'Hello.'),
  'usage.json': PLAIN('Usage', 'Run it.'),
  'pasted.json': { blocks: [para('a', 'One.'), para('a', 'Two.')] },
  'notes-ids.json': { blocks: [{ id: 'setup', type: 'heading', level: 2, text: 'Setup' }] },
  'broken.json': { blocks: [{ type: 'nope' }] },
  'prices.json': { title: 'Prices', blocks: [para('p', 'What the shop sells.'), { id: 'prices', type: 'table', cols: [{}, { type: 'num' }], head: [[{ type: 'text', value: 'Item' }], [{ type: 'text', value: 'Price' }]], rows: [[[{ type: 'text', value: 'Rope' }], [{ type: 'text', value: '12' }]], [[{ type: 'text', value: 'Anchor' }], [{ type: 'text', value: '140' }]]] }] },
  'block.json': para('new', 'A new block.'),
  'ops.json': [{ op: 'set-text', id: 'p1', text: 'Moor at the fuel dock.' }],
  'bad.json': [{ op: 'set-text', id: 'intro-paragrap', text: 'No such block.' }],
  'templates/meeting.json': PLAIN('Meeting', 'Agenda.'),
  'notes.md': NOTE,
  'install.md': '## Install\n\nRun the installer.\n',
  'page.html': '<h1>Page</h1><p>The fox jumps.</p>',
  'analysis.ipynb': { cells: [{ cell_type: 'markdown', metadata: {}, source: ['# Analysis\n'] }], metadata: {}, nbformat: 4, nbformat_minor: 5 },
  'words.txt': 'fuel\ndock\n',
  'faq.csv': 'question,answer\nHow do I book a berth?,Use the [booking page](https://example.com/berths).\nWhen is the fuel dock open?,Weekdays 8 to 18.\n',
  'moves.txt': './tides.json ./harbour/tides.json\n',
  'map.json': [{ doc: 'guide.json', from: 'install', to: 'installation' }],
  'cover.png': Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
  'content/': TWO_DOCS,
  'docs/': { ...TWO_DOCS, 'index.json': { title: 'Index', blocks: [{ id: 'toc', type: 'toc' }, ...PLAIN('Index', 'Start here.').blocks] } },
  'posts/': TWO_DOCS,
  'old/': { 'a.json': PLAIN('A', 'The quick brown fox.'), 'c.json': PLAIN('C', 'Gone.') },
  'new/': { 'a.json': PLAIN('A', 'The quick red fox.'), 'd.json': PLAIN('D', 'Added.') },
  'notes/': { 'a.md': NOTE, 'b.md': NOTE.replace('jumps', 'leaps'), 'standup.json': { title: 'Standup', blocks: [{ type: 'list', task: true, items: [{ content: [{ type: 'text', value: 'Book the room' }] }] }] } },
  'guide/': { 'setup.json': PLAIN('Setup', 'Set it up.') },
  'guide.nb.xlf': { run: ['strings', 'export', 'guide.json', '--to', 'nb', '-o', 'guide.nb.xlf'] },
  'book.epub': { run: ['book', 'guide.json', '-o', 'book.epub'] },
  'note.textbundle/': { 'text.md': NOTE, 'info.json': '{"version":2,"type":"net.daringfireball.markdown"}' },
  'papers/': { 'intro.json': { blocks: [{ type: 'paragraph', content: [{ type: 'text', value: 'As in ' }, { type: 'code', value: '[@knuth1984]' }] }] }, 'method.json': { blocks: [{ type: 'paragraph', content: [{ type: 'code', value: '[@knuth1984; @lamprt1994]' }] }] } },
  'refs.json': { title: 'References', blocks: ['knuth1984', 'lamport1994', 'unused2001'].map((id) => para(id, id)) },
  'notes.enex': '<?xml version="1.0" encoding="UTF-8"?>\n<en-export><note><title>Notes</title><content><![CDATA[<en-note><div>The fox jumps.</div></en-note>]]></content></note></en-export>\n',
};

// What a synopsis line's placeholders stand for, in the order they come (a list gives one per
// use, the last one again after that). A placeholder after a flag in FLAG_VALUES takes that value.
const PLACEHOLDERS = {
  '<file>': 'notes.json',
  '<file...>': 'notes.json',
  'file...': 'notes.json',
  file: 'notes.json',
  '<file-or-folder>...': 'content/',
  '<folder>': ['notes/', 'site/'],
  '<old-folder>': 'old/',
  '<new-folder>': 'new/',
  '<doc>': 'guide.json',
  '<translation>': 'guide.nb.xlf',
  '<book.epub>': 'book.epub',
  '<notebook.enex>': 'notes.enex',
  '<note.textbundle>': 'note.textbundle',
  '<path-or-id>': '/blocks/1',
  '<type>': 'heading',
  '<pattern>': 'fu.l',
  words: 'fuel',
  '<key=value>...': 'level=3',
  '<old>': 'setup',
  '<new>': 'getting-ready',
  '<format>': 'markdown',
  '<rule>': 'table-head',
};
const FLAG_VALUES = { '-o': (p) => (/folder/.test(p) ? 'out/' : 'out.json'), '--block': () => 'block.json', '--map': () => 'moves.txt', '--redirects': () => 'map.json' };

// Examples that cannot run here, by their line, with why. Each must still be an example.
const SKIP = {
  'portable-doc validate --staged [-- pathspec...] [--json | --github] [--summary]': 'needs a git repo with staged docs',
  'portable-doc validate --since <ref> [-- pathspec...] [--json | --github] [--summary]': 'needs git history',
  'portable-doc validate --staged -- \'docs/*.json\'': 'needs a git repo with staged docs',
  'portable-doc validate --github --since origin/main -- \'docs/*.json\'': 'needs git history',
  'portable-doc check --staged [-- pathspec...] [options]': 'needs a git repo with staged docs',
  'portable-doc check --since <ref> [-- pathspec...] [options]': 'needs git history',
  'portable-doc check --new-since <ref> [-- pathspec...] [options]': 'needs git history',
  'portable-doc check --new-since origin/main -- \'docs/*.json\'': 'needs git history',
  'portable-doc check --github --since origin/main -- \'docs/*.json\'': 'needs git history',
  'portable-doc check content/ --baseline check-baseline.json': 'needs the baseline the --write-baseline line before it writes',
  'portable-doc format --check | --write --staged [-- pathspec...]': 'needs a git repo with staged docs',
  'portable-doc format --check | --write --since <ref> [-- pathspec...]': 'needs git history',
  'portable-doc format --check --staged': 'needs a git repo with staged docs',
  'portable-doc format --write --staged': 'needs a git repo with staged docs',
  'portable-doc toc --check | --write --staged [-- pathspec...]': 'needs a git repo with staged docs',
  'portable-doc toc --check | --write --since <ref> [-- pathspec...]': 'needs git history',
  'portable-doc toc --check --since origin/main': 'needs git history',
  'portable-doc diff <file> --rev <ref> [--json | --markdown | --stat | --text | --html [-o out]] [--ignore-ids] [--outputs] [--verbose]': 'needs git history',
  'portable-doc diff guide.json --rev HEAD~1': 'needs git history',
  'portable-doc diff <file> --since-approval [--json | --markdown | --stat | --text | --html [-o out]] [--ignore-ids] [--verbose]': 'needs git history with an approval',
  'portable-doc diff --as-block <old> <new> [--language <lang>] [--into <doc> --after <block-id>]': 'its placeholders name no code blocks; the README line below runs it',
  'portable-doc diff --git <path> <old-file> <old-hex> <old-mode> <new-file> <new-hex> <new-mode>': 'git runs it, with blobs',
  'portable-doc changelog docs --since v1.0 --format markdown': 'needs git history',
  'portable-doc history guide.json --limit 3': 'needs git history',
  "portable-doc history guide.json --section '#installation'": 'needs git history',
  'portable-doc anchors docs/ --since main --check': 'needs git history',
  'portable-doc anchors <file-or-folder>... --since <ref> --redirects <file> [--redirects-format json|js] [--merge]': 'needs git history',
  'portable-doc blame guide.json': 'needs git history',
  'portable-doc init': 'sets up a git repo and its hook',
  'portable-doc hook install': 'writes a git hook',
  'portable-doc hook status': 'reads a git hook',
  'portable-doc hook install --merge-driver': 'writes git config',
  'portable-doc import <https address> -o <file> [--json] [--ids]': 'needs the network',
  'portable-doc import https://github.com/owner/repo/blob/main/README.md -o readme.json': 'needs the network',
  'portable-doc post notes.json --to discord': 'needs the network and a webhook',
  'portable-doc import <file.docx> -o <file> [--json] [--ids]': 'needs a Word file',
  'portable-doc import <book.xlsx> [-o <file>] [--sheet <name> | --all-sheets] [--no-head] [--json] [--ids]': 'needs an Excel workbook',
  'portable-doc import <folder> -o <folder> --watch [--prune] [--ids] [--keep-links]': 'watches until stopped',
  'portable-doc watch docs/': 'watches until stopped',
  'portable-doc preview notes.json --open': 'serves until stopped and opens a browser',
  'portable-doc new failover.json --template runbook --title "DB failover"': 'needs a portable-doc.json naming a templates folder',
  'portable-doc format writes it (--canonical when portable-doc.json\'s format.canonical is true),': 'a line of prose, not an example',
};

const LIMIT = 5000;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-help-examples-'));
const home = process.cwd();
after(() => {
  process.chdir(home);
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** The examples of one command: [{ source, line }], each line once, "$ " and "npx " taken off. */
function examples(command) {
  const found = new Map();
  const take = (source, raw) => {
    const line = raw.trim().replace(/^\$ /, '').replace(/^((?:cat \S+ \| )?)npx /, '$1');
    if (/^(cat \S+ \| )?portable-doc /.test(line) && !found.has(line)) found.set(line, source);
  };
  for (const raw of command.usage.split('\n')) take('usage', raw);
  for (const raw of command.readme.split('\n')) take('readme', raw);
  for (const [, body] of command.readme.matchAll(/```sh\n([\s\S]*?)```/g)) for (const raw of body.split('\n')) take('readme sh', raw);
  return [...found].map(([line, source]) => ({ source, line }));
}

/** A shell line as words, quotes taken off: a "cat file |" before it as `from`, a "> file" after it as `to`. */
function words(line) {
  let out = [];
  for (const [, single, double, bare] of line.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)) out.push(single ?? double ?? bare);
  const from = out[0] === 'cat' ? out[1] : undefined;
  if (from) out = out.slice(3);
  const at = out.indexOf('>');
  return { argv: at === -1 ? out : out.slice(0, at), from, to: at === -1 ? undefined : out[at + 1] };
}

/** A synopsis line made concrete: optional flag groups left out, placeholders filled in. */
function concrete(line) {
  let text = line;
  // Innermost first: [file...] and the other bare placeholders stay, every other group goes.
  for (let was; was !== text; ) {
    was = text;
    text = text.replace(/\[([^[\]]*)\]/g, (_, inner) => (inner in PLACEHOLDERS ? inner : ''));
  }
  const used = new Map();
  const argv = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const flag = FLAG_VALUES[argv.at(-1)];
    if (flag && /^<.*>$/.test(word)) argv.push(flag(word));
    else if (word in PLACEHOLDERS) {
      const values = [PLACEHOLDERS[word]].flat();
      const n = used.get(word) ?? 0;
      used.set(word, n + 1);
      argv.push(values[Math.min(n, values.length - 1)]);
    } else if (/^<.*>$/.test(word)) throw new Error(`no value for ${word}: add it to PLACEHOLDERS`);
    else argv.push(word);
  }
  return argv;
}

async function call(argv, input = '') {
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => input, stdinIsTTY: false, stdoutIsTTY: false };
  let timer;
  const late = new Promise((resolve, reject) => (timer = setTimeout(() => reject(new Error(`still running after ${LIMIT / 1000} s`)), LIMIT)));
  try {
    r.status = await Promise.race([main(argv, io), late]);
  } finally {
    clearTimeout(timer);
  }
  return r;
}

/** A fresh folder holding every sample file but `absent`, made the working folder; a { run } file only when `argv` names it. */
async function samples(argv, absent) {
  const dir = fs.mkdtempSync(path.join(tmp, 'run-'));
  process.chdir(dir);
  const put = (name, value) => {
    if (absent.has(name)) return;
    fs.mkdirSync(path.dirname(name), { recursive: true });
    fs.writeFileSync(name, Buffer.isBuffer(value) || typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  };
  for (const [name, value] of Object.entries(FILES)) {
    if (name.endsWith('/')) for (const [file, doc] of Object.entries(value)) put(name + file, doc);
    else if (value.run) {
      if (absent.has(name) || !argv.includes(name)) continue;
      const made = await call(value.run);
      assert.equal(made.status, 0, `sample ${name}: portable-doc ${value.run.join(' ')}\n${made.stderr}`);
    } else put(name, value);
  }
}

const commands = await loadCommands();
const all = [...commands.values()].flatMap((c) => examples(c).map((e) => ({ ...e, name: c.name })));

test('the commands give examples, and each skipped one is still among them', () => {
  assert.ok(all.length > 50, `only ${all.length} examples found`);
  const lines = new Set(all.map((e) => e.line));
  assert.deepEqual(Object.keys(SKIP).filter((line) => !lines.has(line)), [], 'SKIP names a line no command gives any more');
});

for (const { name, source, line } of all) {
  if (line in SKIP) continue;
  test(`${name} (${source}): ${line}`, async () => {
    const shown = /[<[]/.test(line) ? { argv: concrete(line) } : words(line);
    const argv = shown.argv.slice(1);
    // The files an example writes are not there first: -o's value, and a new doc's name.
    const absent = new Set(argv.flatMap((a, i) => (a === '-o' ? [argv[i + 1]] : [])));
    if (argv[0] === 'new') absent.add(argv[1]);
    await samples(argv, absent);
    const r = await call(argv, shown.from === undefined ? '' : fs.readFileSync(shown.from, 'utf8'));
    const where = `portable-doc ${name}, ${source} example: ${line}\nran: portable-doc ${argv.join(' ')}\n${r.stderr}`;
    assert.ok(!r.stderr.includes(`\n\n${commands.get(name).usage}`), `usage error\n${where}`);
    assert.doesNotMatch(r.stderr, /unknown (option|flag)/, `unknown flag\n${where}`);
    assert.notEqual(r.status, 2, `exit 2\n${where}`);
    if (shown.to) fs.writeFileSync(shown.to, r.stdout);
  });
}
