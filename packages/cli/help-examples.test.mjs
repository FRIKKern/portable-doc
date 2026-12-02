import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { longOptions } from './commands/completion.js';
import { main } from './index.js';
import { loadCommands } from './registry.js';

// Every example a command shows runs as shown. Each `$ portable-doc …` line in a ```console block
// of a command's readme, and each `portable-doc …` line in a ```sh block, runs through main() in a
// folder holding the sample files below, one folder per command with its examples in order (so
// install.md, written by one example, is there for the next). It fails, naming the command and
// the line, on a usage error, an unknown flag, a crash or a run over 5 s. Any other exit is the
// example's own outcome: a readme shows refusals too. The `portable-doc …` lines of each usage
// are synopses, with <placeholders>, so they are held to the flags their command lists instead.

const text = (value) => [{ type: 'text', value }];
const linked = (value, href) => [{ type: 'text', value, marks: [{ type: 'link', href }] }];
const doc = (title, ...blocks) => JSON.stringify({ title, blocks: [{ type: 'heading', level: 1, id: title.toLowerCase(), content: text(title) }, ...blocks] }, null, 2);
const para = (id, value) => ({ type: 'paragraph', id, content: text(value) });
const guide = doc(
  'Guide',
  para('intro', 'Read this guide before the harbour opens.'),
  { type: 'callout', id: 'old-note', tone: 'info', content: text('This note is old.') },
  { type: 'heading', level: 2, id: 'install', content: text('Install') },
  para('install-step', 'Run npm install portable-doc to add the cli to your project.'),
  { type: 'heading', level: 2, id: 'setup', content: text('Setup') },
  { type: 'paragraph', id: 'tides-link', content: linked('See the tides.', './tides.json') },
);
const notes = (title) => doc(title, para('fuel', 'The fuel dock opens at six. Harbor fees are due on Monday.'), { type: 'paragraph', content: linked('The guide', './guide.json') });

// The sample files, by the path an example names; a folder an example names gets each file under it.
const SAMPLES = {
  'guide.json': guide,
  'notes.json': notes('Notes'),
  'broken.json': JSON.stringify({ blocks: [{ type: 'nope' }] }),
  'old.json': notes('Old'),
  'new.json': notes('New'),
  'intro.json': notes('Intro'),
  'usage.json': notes('Usage'),
  'pasted.json': JSON.stringify({ blocks: [para('one', 'First.'), para('one', 'Second.')] }),
  'notes-ids.json': guide,
  'release-1.json': guide,
  'guide/setup.json': notes('Setup'),
  'templates/meeting.json': JSON.stringify({ title: '{{title}}', blocks: [{ type: 'heading', level: 1, content: text('{{title}}') }, para(undefined, 'Held on {{date}}.')] }),
  'content/guide.json': guide,
  'content/notes.json': notes('Notes'),
  'docs/index.json': doc('Index', { type: 'paragraph', content: linked('Notes', './notes.json') }),
  'docs/notes.json': notes('Notes'),
  'docs/tides.json': doc('Tides', { type: 'paragraph', content: linked('Notes', './notes.json') }),
  'posts/first.json': notes('First'),
  'posts/second.json': notes('Second'),
  'old/notes.json': notes('Notes'),
  'new/notes.json': notes('New notes'),
  'notes.md': '# Notes\n\nThe fuel dock opens at six.\n\n- [ ] book a berth\n- [x] pay the harbour fee\n',
  'notes/a.md': '# A\n\nThe fuel dock opens at six.\n\n- [ ] book a berth\n',
  'notes/b.md': '# B\n\nThe fuel dock opens at seven.\n',
  'page.html': '<h1>Page</h1><p>A page with <a href="https://example.org/">a link</a>.</p>',
  'analysis.ipynb': JSON.stringify({ cells: [{ cell_type: 'markdown', metadata: {}, source: ['# Analysis\n'] }], metadata: {}, nbformat: 4, nbformat_minor: 5 }),
  'ops.json': JSON.stringify([{ op: 'remove-block', id: 'old-note' }]),
  'bad.json': JSON.stringify([{ op: 'patch-block', id: 'intro-paragrap', patch: {} }]),
  'words.txt': '# allowed words\nharbour\n',
  'moves.txt': '# old            new\n./tides.json     ./harbour/tides.json\n',
  'cover.png': Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
};
// The commands whose first argument is the file they write, so no sample is put there.
const WRITES_ITS_FILE = new Set(['new']);
// Examples that need git, the network, a browser or a terminal left running: skipped, with why.
const SKIP = {
  'portable-doc validate --staged -- docs/*.json': 'git: reads the index',
  'portable-doc validate --github --since origin/main -- docs/*.json': 'git: needs origin/main',
  'portable-doc check --github --since origin/main -- docs/*.json': 'git: needs origin/main',
  'portable-doc diff guide.json --rev HEAD~1': 'git: needs commits',
  'portable-doc history guide.json --limit 3': 'git: needs commits',
  'portable-doc blame guide.json': 'git: needs commits',
  'portable-doc hook install': 'git: writes a hook into a repository',
  'portable-doc hook status': 'git: reads a repository',
  'portable-doc import https://github.com/owner/repo/blob/main/README.md -o readme.json': 'network',
  'portable-doc post notes.json --to discord': 'network: posts to a webhook',
  'portable-doc preview notes.json --open': 'serves until stopped and opens a browser',
  'portable-doc watch docs/': 'watches until stopped',
};
const LIMIT_MS = 5000;

/** A shell line's words: spaces split, single and double quotes group. */
const words = (line) => [...line.matchAll(/'([^']*)'|"((?:[^"\\]|\\.)*)"|(\S+)/g)].map((m) => m[1] ?? m[2]?.replace(/\\(.)/g, '$1') ?? m[3]);

/** A readme line as { shown, argv, stdin, out }, or null when it runs no portable-doc command. */
export function example(line) {
  let s = line.trim().replace(/^\$ /, '');
  s = s.match(/^eval "\$\((.*)\)"$/)?.[1] ?? s;
  s = s.replace(/^(?:[A-Z_][A-Z0-9_]*=\S*\s+)+/, '');
  const cat = s.match(/^cat (\S+) \| (.*)$/);
  if (cat) s = cat[2];
  s = s.replace(/^npx (?:--no )?/, '');
  if (!s.startsWith('portable-doc ')) return null;
  const redirect = s.match(/^(.*?) > (\S+)$/);
  if (redirect) s = redirect[1];
  const argv = words(s).slice(1);
  return { shown: ['portable-doc', ...argv].join(' '), argv, stdin: cat?.[1], out: redirect?.[2] };
}

/** The examples in a command's readme, in order. */
export function readmeExamples(readme) {
  const list = [];
  let fence = null;
  for (const line of readme.split('\n')) {
    if (line.startsWith('```')) {
      fence = fence === null ? line.slice(3).trim() : null;
      continue;
    }
    if ((fence === 'console' && line.startsWith('$ ')) || fence === 'sh') {
      const found = example(line);
      if (found) list.push(found);
    }
  }
  return list;
}

function putSamples(dir, command, { argv, stdin }) {
  const named = argv.filter((a, i) => i > 0 && !['-o', '--output'].includes(argv[i - 1]) && !(WRITES_ITS_FILE.has(command) && i === 1));
  if (stdin) named.push(stdin);
  for (const name of named) {
    const folder = `${name.replace(/^\.\//, '').replace(/\/$/, '')}/`;
    for (const [file, body] of Object.entries(SAMPLES)) {
      const at = path.join(dir, file);
      if ((file === name || file.startsWith(folder)) && !fs.existsSync(at)) {
        fs.mkdirSync(path.dirname(at), { recursive: true });
        fs.writeFileSync(at, body);
      }
    }
  }
}

/** Run one example in `dir`: undefined when it ran, else why it failed. */
export async function runExample(dir, command, ex) {
  putSamples(dir, command.name, ex);
  let out = '';
  let err = '';
  const io = {
    stdout: (t) => void (out += t),
    stderr: (t) => void (err += t),
    readStdin: async () => (ex.stdin ? fs.readFileSync(path.join(dir, ex.stdin), 'utf8') : ''),
    stdinIsTTY: !ex.stdin,
    stdoutIsTTY: false,
  };
  const home = process.cwd();
  let timer;
  try {
    process.chdir(dir);
    // hang deadline: an example that never returns fails, naming its line, instead of stalling the run
    const late = new Promise((resolve) => (timer = setTimeout(() => resolve('late'), LIMIT_MS)));
    const code = await Promise.race([main(ex.argv, io), late]);
    if (code === 'late') return `did not finish in ${LIMIT_MS / 1000} s`;
    if (ex.out) fs.writeFileSync(path.join(dir, ex.out), out);
    const first = err.split('\n')[0];
    if (/unknown option|unknown command/.test(err)) return `exit ${code}: ${first}`;
    if (code === 2 && err.includes(command.usage)) return `usage error: ${first}`;
    return undefined;
  } catch (error) {
    return `crashed: ${error?.stack ?? error}`;
  } finally {
    clearTimeout(timer);
    process.chdir(home);
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-examples-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('every example in every readme runs without a usage error, unknown flag or crash', async () => {
  const commands = await loadCommands();
  const failures = [];
  const skipped = new Set();
  let ran = 0;
  for (const [name, command] of commands) {
    const dir = fs.mkdtempSync(path.join(tmp, `${name}-`));
    for (const ex of readmeExamples(command.readme)) {
      if (Object.hasOwn(SKIP, ex.shown)) {
        skipped.add(ex.shown);
        continue;
      }
      const named = commands.get(ex.argv[0]);
      if (!named) {
        failures.push(`${name}: ${ex.shown}\n  no command ${ex.argv[0]}`);
        continue;
      }
      ran++;
      const why = await runExample(dir, named, ex);
      if (why) failures.push(`${name}: ${ex.shown}\n  ${why}`);
    }
  }
  assert.deepEqual(failures, [], `examples that do not run as shown:\n${failures.join('\n')}`);
  // No skip-pass: a skip no example needs is stale, and a run of nothing checks nothing.
  assert.deepEqual(Object.keys(SKIP).filter((line) => !skipped.has(line)), [], 'SKIP names a line no readme shows');
  assert.ok(ran >= 50, `only ${ran} examples ran`);
});

test("every portable-doc line of a usage names a command and only that command's flags", async () => {
  const commands = await loadCommands();
  const failures = [];
  let held = 0;
  for (const [name, command] of commands) {
    for (const line of command.usage.split('\n').map((l) => l.trim())) {
      if (!line.startsWith('portable-doc ')) continue;
      held++;
      const target = commands.get(line.split(' ')[1]);
      if (!target) failures.push(`${name}: ${line}\n  no command ${line.split(' ')[1]}`);
      else for (const [flag] of line.matchAll(/(?<![\w-])--[a-z][a-z0-9-]*/g)) if (!longOptions(target.usage).includes(flag)) failures.push(`${name}: ${line}\n  ${target.name} lists no ${flag}`);
    }
  }
  assert.deepEqual(failures, [], `usage lines with a stale flag:\n${failures.join('\n')}`);
  assert.ok(held > 0, 'no usage line was held');
});

test('a renamed flag in an example fails, naming the usage error', async () => {
  const commands = await loadCommands();
  const dir = fs.mkdtempSync(path.join(tmp, 'renamed-'));
  const why = await runExample(dir, commands.get('stats'), example('$ npx portable-doc stats notes.json --sectionz'));
  assert.match(why ?? '', /^exit 2: portable-doc stats: unknown option --sectionz/);
  assert.equal(await runExample(dir, commands.get('stats'), example('$ npx portable-doc stats notes.json --sections')), undefined);
});
