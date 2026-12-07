// Every writing command writes only its output and the files it documents it rewrites: each row runs
// in-process in a sealed temp folder, with HOME and TMPDIR pointed inside it, and any file created,
// changed or removed anywhere else in that folder (beside the input, in HOME, left in TMPDIR) fails,
// naming the command and the file. A command that looks like it writes and has no row fails too.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from './index.js';
import { loadCommands } from './registry.js';

// The writing commands: [command, args (run from the work folder), the paths it may touch there
// (a trailing / is everything under that folder), options]. `out/` is made empty before each run.
const ROWS = [
  ['anchors', ['anchors', 'guide.json', '--since', 'HEAD', '--redirects', 'out/map.json'], ['out/', '.git/'], { git: 'commit' }],
  ['apply', ['apply', 'guide.json', '--ops', 'ops.txt', '-o', 'out/a.json'], ['out/']],
  ['apply', ['apply', 'guide.json', '--ops', 'ops.txt', '--write'], ['guide.json']],
  ['approve', ['approve', 'guide.json', '--by', 'Ana'], ['guide.json']],
  ['badge', ['badge', 'guide.json', '--metric', 'problems', '-o', 'out/problems.svg'], ['out/']],
  ['badge', ['badge', 'guide.json', '--metric', 'docs,a11y', '-o', 'out/badges'], ['out/']],
  ['book', ['book', 'guide.json', '-o', 'out/guide.epub', '--force'], ['out/']],
  ['bundle', ['bundle', 'guide.json', '-o', 'out/guide.pdoc.zip'], ['out/']],
  ['cards', ['cards', '.', '-o', 'out/index.json'], ['out/']],
  ['faq', ['faq', '--from', 'faq.csv', '-o', 'out/faq.json'], ['out/']],
  ['meta', ['meta', 'guide.json', '--suggest-summary', '--write'], ['guide.json']],
  ['changelog', ['changelog', '.', '--since', 'HEAD', '-o', 'out/changes.json'], ['out/', '.git/'], { git: 'commit' }],
  ['check', ['check', 'messy.json', '--fix'], ['messy.json']],
  ['check', ['check', 'messy.json', '--sarif', '-o', 'out/check.sarif'], ['out/']],
  ['check', ['check', 'messy.json', '--write-baseline', 'out/baseline.json'], ['out/']],
  ['check', ['check', 'messy.json', '--cache'], ['.portable-doc-cache.json']],
  ['check', ['check', 'messy.json', '--cache', '--cache-file', 'out/cache.json'], ['out/']],
  ['convert', ['convert', 'page.md', 'out/page.md'], ['out/']],
  ['diff', ['diff', 'guide.json', 'notes.json', '--html', '-o', 'out/diff.html'], ['out/']],
  ['diff', ['diff', '--as-block', 'swap.md', 'mail.md', '--into', 'guide.json', '--after', 'step'], ['guide.json']],
  ['digest', ['digest', '.', '--since', '2026-01-01', '--base-url', 'https://example.org/', '-o', 'out/digest.eml'], ['out/']],
  ['doctor', ['doctor', '.', '--fix'], ['portable-doc.json', 'portable-doc.schema.json', '.vscode/', 'docs/', '.git/hooks/pre-commit'], { git: true }],
  ['excerpt', ['excerpt', 'guide.json', 'notes.json', '--index', 'out/index.json'], ['out/']],
  ['feed', ['feed', '.', '--base-url', 'https://example.org/', '-o', 'out/feed.xml'], ['out/']],
  ['format', ['format', 'guide.json', '--write'], ['guide.json']],
  ['graph', ['graph', 'guide.json', 'notes.json', '--doc', '-o', 'out/map.json'], ['out/']],
  ['graph', ['graph', 'guide.json', 'notes.json', '--html', 'out/graph.html'], ['out/']],
  ['hook', ['hook', 'install'], ['.git/hooks/pre-commit'], { git: true }],
  ['ids', ['ids', 'guide.json', '-o', 'out/ids.json'], ['out/']],
  ['ids', ['ids', 'guide.json', '--write'], ['guide.json']],
  ['images', ['images', '--sizes', '--write', 'guide.json'], ['guide.json']],
  ['import', ['import', 'page.md', '-o', 'out/page.json'], ['out/']],
  ['index', ['index', 'guide.json', 'notes.json', '-o', 'out/search.json'], ['out/']],
  ['inventory', ['inventory', 'guide.json', 'notes.json', '-o', 'out/inventory.csv', '--no-config'], ['out/']],
  ['init', ['init', '.', '--yes'], ['portable-doc.json', 'portable-doc.schema.json', '.vscode/', 'docs/', '.git/hooks/pre-commit'], { git: true }],
  ['links', ['links', '--check', '--fix', 'guide.json'], ['guide.json']],
  ['lint', ['lint', 'messy.json', '--fix', '-o', 'out/lint.json'], ['out/']],
  ['lock', ['lock', 'guide.json#install', '--section', '--reason', 'approved', '--date', '2026-12-01'], ['guide.json']],
  ['unlock', ['unlock', 'guide.json', 'install'], ['guide.json']],
  ['merge', ['merge', 'guide.json', 'notes.json', '-o', 'out/merged.json'], ['out/']],
  ['merge-file', ['merge-file', 'guide.json', 'guide.json', 'notes.json', '-o', 'out/merged.json'], ['out/']],
  ['move-section', ['move-section', 'guide.json', '#install', 'notes.json', '--root', '.'], ['guide.json', 'notes.json']],
  ['new', ['new', 'out/new.json'], ['out/']],
  ['publish', ['publish', '.', '--to', 'mkdocs', '-o', 'out/site'], ['out/']],
  ['publish', ['publish', '.', '--to', 'mkdocs', '-o', 'out/site', '--tag-pages'], ['out/']],
  ['relink', ['relink', './notes.json', './notes-2.json', 'guide.json', '--write'], ['guide.json']],
  ['rename', ['rename', 'notes.json', 'out/notes.json', '--root', '.'], ['notes.json', 'guide.json', 'out/']],
  ['append', ['append', 'guide.json', '--from', 'swap.md', '--under', '#install', '--write'], ['guide.json']],
  ['render', ['render', 'guide.json', '--format', 'markdown', '-o', 'out/guide.md'], ['out/']],
  ['replace', ['replace', 'tide', 'river', 'guide.json', '--write'], ['guide.json']],
  ['report', ['report', 'guide.json', 'notes.json', '-o', 'out/report.html', '--no-config'], ['out/']],
  ['report', ['report', 'guide.json', 'notes.json', '--save', 'out/saved.json', '--no-config'], ['out/']],
  ['schema', ['schema', '-o', 'out/schema.json'], ['out/']],
  ['search', ['search', 'tide', 'guide.json', 'notes.json', '--index', 'out/search.json', '--update-index'], ['out/']],
  ['section', ['section', 'guide.json', '#install', '--replace', 'swap.md', '--write'], ['guide.json']],
  ['set', ['set', 'guide.json', 'intro', 'level=2', '--write'], ['guide.json']],
  ['split', ['split', 'guide.json', '-o', 'out/parts'], ['out/']],
  ['strings', ['strings', 'export', 'guide.json', '--to', 'nb', '-o', 'out/guide.xlf'], ['out/']],
  ['table', ['table', 'prices.json', 'prices', 'sort', 'Price', '--write'], ['prices.json']],
  ['related', ['related', 'guide.json', 'notes.json', '--write'], ['guide.json', 'notes.json']],
  ['redact', ['redact', 'guide.json', '-o', 'out/guide.json'], ['out/']],
  ['tags', ['tags', '--rename', 'harbour', 'port', 'notes.json', '--write'], ['notes.json']],
  ['tags', ['tags', '.', '--index', '--out', 'out'], ['out/']],
  ['tasks', ['tasks', 'guide.json', '--ics', '-o', 'out/tasks.ics'], ['out/']],
  ['terms', ['terms', '--suggest', 'mail.md', '--write'], ['portable-doc.json']],
  ['toc', ['toc', 'guide.json', '--write'], ['guide.json']],
  ['upgrade', ['upgrade', 'old.json', '--write'], ['old.json']],
  ['words', ['words', '.', '--unknown', '--write', 'known.txt'], ['known.txt'], { files: { 'portable-doc.json': JSON.stringify({ lint: { dictionaries: [['the', 'tide']] } }) } }],
];

// The commands that write nothing: they print, serve or post.
const READ_ONLY = ['accessibility', 'preflight', 'blame', 'cite', 'codes', 'completion', 'config', 'duplicates', 'email-audit', 'explain', 'find', 'formats', 'get', 'history', 'lsp', 'outline', 'post', 'preview', 'stats', 'translations', 'tree', 'tui-surface', 'types', 'validate', 'vars', 'versions', 'web-audit', 'which'];

// Writing commands that run until stopped, so `main` never returns for a row: each has its own sealed
// test that drives it with a fake watcher and clock and checks the files it wrote.
const DRIVEN = { watch: 'watch-fix.test.mjs' };

// A command looks like it writes when its --help has an output, --write or --fix flag line, or its file writes.
const WRITES_FLAG = /^\s+(-o\b|--output\b|--write\b|--fix\b)/m;
const WRITES_CALL = /\b(writeFile|writeFileSync|mkdirSync|mkdtempSync|renameSync|copyFileSync|cpSync|appendFileSync|rmSync|unlinkSync|symlinkSync)\b/;

const text = (value, href) => [{ type: 'text', value, ...(href ? { marks: [{ type: 'link', href }] } : {}) }];
const heading = (id, level, value) => ({ type: 'heading', id, level, content: text(value) });
const para = (id, value, href) => ({ type: 'paragraph', id, content: text(value, href) });
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...u32(13), 0x49, 0x48, 0x44, 0x52, ...u32(4), ...u32(3), 8, 6, 0, 0, 0, 0, 0, 0, 0]);

// The sample inputs every row starts from; synthetic.
const FILES = {
  'guide.json': JSON.stringify({
    title: 'Guide',
    blocks: [
      heading('intro', 1, 'Guide'),
      para('tide', 'The tide turns at noon.'),
      para('see', 'See the notes', './notes.json'),
      para('typo', 'Jump to install', '#instal'),
      heading('install', 2, 'Install'),
      para('step', 'Run the tide tool.'),
      { type: 'image', id: 'map', src: './img/a.png', alt: 'A map' },
      heading('use', 2, 'Use'),
      { type: 'paragraph', content: text('Use it daily.') },
    ],
  }),
  'notes.json': JSON.stringify({ title: 'Notes', meta: { date: '2026-11-01', tags: ['harbour'] }, blocks: [heading('more', 2, 'More'), para('back', 'Back to install', './guide.json#install')] }),
  'messy.json': JSON.stringify({ title: 'Messy', blocks: [heading('top', 1, 'Top'), heading('deep', 3, 'Too deep'), para('p', 'Words.')] }),
  'old.json': JSON.stringify({ blocks: [{ type: 'heading', level: 2, text: 'Harbour notes' }, { type: 'code', code: 'echo moor' }] }),
  'ops.txt': JSON.stringify([{ op: 'patch-block', id: 'tide', patch: { content: text('The tide turns at one.') } }]),
  'page.md': `# Page\n\nHello [guide](./guide.json).\n\n![dot](data:image/png;base64,${png.toString('base64')})\n`,
  'prices.json': JSON.stringify({ blocks: [{ type: 'table', id: 'prices', head: [text('Item'), text('Price')], rows: [[text('Rope'), text('12')], [text('Buoy'), text('9')]] }] }),
  'swap.md': 'Run the river tool instead.\n',
  'faq.csv': 'question,answer\nHow do I book a berth?,Use the [booking page](https://example.com/berths).\nWhen is the fuel dock open?,Weekdays 8 to 18.\n',
  'mail.md': 'Send an email. Read the email. Answer the email. Skip the e-mail.\n',
  'img/a.png': png,
};

/** Every path under `root` (relative, / separated): 'dir', 'link:<target>' or '<size>:<sha256>'. */
function snapshot(root) {
  const seen = new Map();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(root, full).split(path.sep).join('/');
      if (entry.isSymbolicLink()) seen.set(rel, `link:${fs.readlinkSync(full)}`);
      else if (entry.isDirectory()) seen.set(rel, 'dir'), walk(full);
      else {
        const bytes = fs.readFileSync(full);
        seen.set(rel, `${bytes.length}:${crypto.createHash('sha256').update(bytes).digest('hex')}`);
      }
    }
  };
  walk(root);
  return seen;
}

/** Each path added, changed or removed between two snapshots, as "+ p", "~ p" or "- p". */
function changes(before, after) {
  const out = [];
  for (const [p, v] of after) if (!before.has(p)) out.push(`+ ${p}`);
  else if (before.get(p) !== v) out.push(`~ ${p}`);
  for (const p of before.keys()) if (!after.has(p)) out.push(`- ${p}`);
  return out.sort((a, b) => (a.slice(2) < b.slice(2) ? -1 : 1));
}

const allowedBy = (may) => (p) => p.startsWith('work/') && may.some((m) => (m.endsWith('/') ? p === `work/${m.slice(0, -1)}` || p.startsWith(`work/${m}`) : p === `work/${m}`));

// Every git run here, the row's own and the command's, with auto maintenance and auto gc off: a
// background `git maintenance` would outlive the command and add or drop .git/objects/maintenance.lock
// while the folder is read.
const GIT_QUIET = { GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'maintenance.auto', GIT_CONFIG_VALUE_0: 'false', GIT_CONFIG_KEY_1: 'gc.auto', GIT_CONFIG_VALUE_1: '0' };

/**
 * Run `act` with the cwd in a fresh work folder holding FILES, and HOME and TMPDIR in folders beside it,
 * and return { strays, wrote, status }: the changes outside `may`, and those inside it.
 */
async function sealed(may, act, { git = false, files = {} } = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'writes-only-')));
  const work = path.join(base, 'work');
  // A row's own `files` go beside the samples, such as a portable-doc.json only it reads.
  for (const [name, body] of Object.entries({ ...FILES, ...files })) {
    fs.mkdirSync(path.dirname(path.join(work, name)), { recursive: true });
    fs.writeFileSync(path.join(work, name), body);
  }
  fs.mkdirSync(path.join(work, 'out'));
  fs.mkdirSync(path.join(base, 'home'));
  fs.mkdirSync(path.join(base, 'tmp'));
  const env = { HOME: path.join(base, 'home'), USERPROFILE: path.join(base, 'home'), TMPDIR: path.join(base, 'tmp'), TMP: path.join(base, 'tmp'), TEMP: path.join(base, 'tmp'), ...GIT_QUIET };
  const saved = Object.fromEntries([...Object.keys(env), 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME'].map((k) => [k, process.env[k]]));
  const cwd = process.cwd();
  try {
    Object.assign(process.env, env);
    for (const k of ['XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME']) delete process.env[k];
    if (git) assert.equal(spawnSync('git', ['init', '-q', work], { encoding: 'utf8' }).status, 0, 'git init');
    // git: 'commit' commits the sample files too, for a row that reads them at HEAD.
    for (const args of git === 'commit' ? [['add', '-A'], ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'Add the samples']] : []) {
      assert.equal(spawnSync('git', ['-C', work, ...args], { encoding: 'utf8' }).status, 0, `git ${args.join(' ')}`);
    }
    process.chdir(work);
    const before = snapshot(base);
    const status = await act();
    const all = changes(before, snapshot(base));
    const ok = allowedBy(may);
    return { strays: all.filter((c) => !ok(c.slice(2))), wrote: all.filter((c) => ok(c.slice(2))), status };
  } finally {
    process.chdir(cwd);
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k];
    else process.env[k] = v;
    fs.rmSync(base, { recursive: true, force: true });
  }
}

for (const [name, args, may, options] of ROWS) {
  test(`${args.join(' ')} touches only ${may.join(', ')}`, async () => {
    const io = { out: '', err: '' };
    const { strays, wrote, status } = await sealed(
      may,
      () => main(args, { stdout: (t) => void (io.out += t), stderr: (t) => void (io.err += t), readStdin: async () => '', stdinIsTTY: false }),
      options,
    );
    assert.deepEqual(strays, [], `${name} wrote outside its output (exit ${status}): ${strays.join(', ')}\n${io.err}`);
    // No skip-pass: a row whose command wrote nothing checks nothing.
    assert.ok(wrote.length > 0, `${name} wrote nothing (exit ${status}); its row checks nothing\n${io.out}${io.err}`);
  });
}

test('a file left in TMPDIR, in HOME or beside the input is named as a stray', async () => {
  const { strays, wrote } = await sealed(['out/'], async () => {
    fs.writeFileSync(path.join(os.tmpdir(), 'left.tmp'), 'x');
    fs.writeFileSync(path.join(os.homedir(), '.cache-file'), 'x');
    fs.writeFileSync('img/b.png', png);
    fs.writeFileSync('guide.json', '{}');
    fs.writeFileSync('out/ok.json', '{}');
    return 0;
  });
  assert.deepEqual(strays, ['+ home/.cache-file', '+ tmp/left.tmp', '~ work/guide.json', '+ work/img/b.png']);
  assert.deepEqual(wrote, ['+ work/out/ok.json']);
});

test('git in a sealed folder runs with auto maintenance and auto gc off, and the env is put back after', async () => {
  const before = process.env.GIT_CONFIG_COUNT;
  let seen;
  await sealed(['out/'], async () => {
    const get = (key) => spawnSync('git', ['config', '--get', key], { encoding: 'utf8' }).stdout.trim();
    seen = { maintenance: get('maintenance.auto'), gc: get('gc.auto') };
    return 0;
  }, { git: 'commit' });
  assert.deepEqual(seen, { maintenance: 'false', gc: '0' });
  assert.equal(process.env.GIT_CONFIG_COUNT, before);
});

test('every command has a row, and none that looks like it writes is listed as read-only', async () => {
  const commands = await loadCommands();
  const rowed = new Set(ROWS.map(([name]) => name));
  for (const name of rowed) assert.ok(commands.has(name), `row for ${name}, which is not a command`);
  for (const name of READ_ONLY) assert.ok(!rowed.has(name), `${name} is both a writing row and read-only`);
  for (const [name, file] of Object.entries(DRIVEN)) {
    assert.ok(commands.has(name) && !rowed.has(name) && !READ_ONLY.includes(name), `DRIVEN names ${name}: a command with no row, not read-only`);
    assert.ok(fs.existsSync(new URL(`./${file}`, import.meta.url)), `DRIVEN ${name}: its test ${file} is not there`);
  }
  for (const [name, command] of commands) {
    const source = fs.readFileSync(new URL(`./commands/${name}.js`, import.meta.url), 'utf8');
    const writes = WRITES_FLAG.test(command.usage) || WRITES_CALL.test(source);
    if (READ_ONLY.includes(name)) assert.ok(!writes, `${name} is listed read-only but looks like it writes: give it a row in ROWS`);
    else assert.ok(rowed.has(name) || Object.hasOwn(DRIVEN, name), `${name} has no row: add it to ROWS with the files it may touch${writes ? '' : ', or to READ_ONLY'}`);
  }
});
