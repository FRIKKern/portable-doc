// SPDX-License-Identifier: Apache-2.0
// The human output of each read-only command, the text people read in a terminal, is pinned by a
// snapshot in __snapshots__/<command>.txt. Each runs in-process on the same sample folder, colours
// off and the terminal 80 wide, and a change to its words fails naming the command with a line
// diff. A change meant to be: UPDATE_SNAPSHOTS=1 node --test packages/cli/output-snapshots.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { main } from './index.js';
import { loadCommands } from './registry.js';

const SNAPSHOTS = new URL('./__snapshots__/', import.meta.url);
const UPDATE = process.env.UPDATE_SNAPSHOTS === '1';
const raw = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-output-snapshots-'));
const tmp = fs.realpathSync(raw);
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

// The sample folder: two docs that link each other, one with a lint problem of each common kind
// and a dead link, and an older copy of the guide (outside docs/) for diff.
const t = (value) => ({ type: 'text', value });
const a = (href, value) => ({ type: 'link', href, children: [t(value)] });
const h = (level, value, id) => ({ type: 'heading', level, ...(id ? { id } : {}), content: [t(value)] });
const p = (...parts) => ({ type: 'paragraph', content: parts.map((x) => (typeof x === 'string' ? t(x) : x)) });
const SAMPLES = {
  'docs/guide.json': { title: 'Harbour guide', blocks: [
    h(1, 'Harbour guide', 'top'),
    p('Boats come in at the the north pier. See ', a('./tides.json', 'the tide table'), ' and ', a('./missing.json', 'the fuel dock'), '.'),
    h(3, 'Moorings'),
    p('Ask at the office. ', a('https://example.com/rates', 'click here'), ' for rates.'),
    { type: 'image', src: './img/pier.png' },
    { type: 'list', task: true, items: [{ checked: true, content: [t('Book a berth')] }, { checked: false, content: [t('Pay the harbour fee')] }] },
  ] },
  'docs/tides.json': { title: 'Tide table', blocks: [
    h(1, 'Tide table'),
    p('High water is near noon. Back to ', a('./guide.json', 'the harbour guide'), '.'),
    h(2, 'Spring tides'),
    p('Twice a month the range is widest.'),
  ] },
  'old/guide.json': { title: 'Harbour guide', blocks: [h(1, 'Harbour guide', 'top'), p('Boats come in at the south pier.'), h(2, 'Moorings'), p('Ask at the office.')] },
};
for (const [name, doc] of Object.entries(SAMPLES)) {
  fs.mkdirSync(path.join(tmp, path.dirname(name)), { recursive: true });
  fs.writeFileSync(path.join(tmp, name), `${JSON.stringify(doc, null, 2)}\n`);
}
// Relative arguments, so the output names docs/guide.json as a reader in that folder sees it.
process.chdir(tmp);
Object.assign(process.env, { NO_COLOR: '1', COLUMNS: '80' });
delete process.env.FORCE_COLOR;

// Each read-only command, as someone would run it on the folder. report's page is pinned from its
// <h1> on: the words and table; its stylesheet is styling, not text.
const RUNS = {
  anchors: ['anchors', 'docs/guide.json'],
  check: ['check', 'docs', '--no-config'],
  diff: ['diff', 'old/guide.json', 'docs/guide.json'],
  excerpt: ['excerpt', 'docs'],
  explain: ['explain', 'docs'],
  find: ['find', 'pier', 'docs'],
  graph: ['graph', 'docs'],
  images: ['images', 'docs'],
  links: ['links', 'docs'],
  lint: ['lint', 'docs', '--no-config'],
  outline: ['outline', 'docs'],
  report: ['report', 'docs', '--no-config'],
  search: ['search', 'tide', 'docs'],
  section: ['section', 'docs/guide.json', '--list'],
  stats: ['stats', 'docs', '--no-config'],
  tasks: ['tasks', 'docs', '--all'],
  validate: ['validate', 'docs/guide.json', 'docs/tides.json'],
  words: ['words', 'docs', '--min', '2'],
};
// Read-only commands left out, and why. links runs without --check --external, which goes to the network.
const LEFT_OUT = {
  blame: 'reads git history',
  history: 'reads git history',
  codes: 'prints the format\'s reference, the same for any folder',
  types: 'prints the format\'s reference, the same for any folder',
};
const part = { report: (out) => out.slice(out.indexOf('<h1>')) };

/** Only what changes between machines: the temp folder and timings. */
const normalise = (text) =>
  [tmp, raw]
    .reduce((s, dir) => s.split(dir).join('<tmp>'), text)
    .replace(/\b\d+(?:\.\d+)?\s?ms\b/g, '<ms>');

async function snapshotOf(name) {
  const argv = RUNS[name];
  let stdout = '';
  const io = { stdout: (x) => void (stdout += x), stderr: () => {}, readStdin: async () => '', stdinIsTTY: false, stdoutIsTTY: false };
  const status = await main(argv, io);
  return `$ portable-doc ${argv.join(' ')}\n${normalise((part[name] ?? String)(stdout))}[exit ${status}]\n`;
}

/** A line diff of two texts (- snapshot, + now), the common lines around a change kept as context. */
function lineDiff(was, now) {
  const x = was.split('\n');
  const y = now.split('\n');
  const lcs = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const rows = [];
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      rows.push(`  ${x[i++]}`);
      j++;
    } else if (i < x.length && (j === y.length || lcs[i + 1][j] >= lcs[i][j + 1])) rows.push(`- ${x[i++]}`);
    else rows.push(`+ ${y[j++]}`);
  }
  const near = (k) => rows.slice(Math.max(0, k - 2), k + 3).some((r) => r[0] !== ' ');
  return rows.filter((r, k) => near(k)).join('\n');
}

for (const name of Object.keys(RUNS)) {
  test(`${name}'s terminal output matches __snapshots__/${name}.txt`, async () => {
    const file = new URL(`${name}.txt`, SNAPSHOTS);
    const now = await snapshotOf(name);
    if (UPDATE) {
      fs.mkdirSync(SNAPSHOTS, { recursive: true });
      fs.writeFileSync(file, now);
      return;
    }
    const again = 'If the change is meant, rewrite the snapshots: UPDATE_SNAPSHOTS=1 node --test packages/cli/output-snapshots.test.mjs';
    assert.ok(fs.existsSync(file), `${name}: no snapshot at packages/cli/__snapshots__/${name}.txt. ${again}`);
    const was = fs.readFileSync(file, 'utf8');
    if (was !== now) assert.fail(`${name}: its terminal output differs from packages/cli/__snapshots__/${name}.txt (- snapshot, + now):\n${lineDiff(was, now)}\n${again}`);
  });
}

test('every snapshot file is a listed command, and every listed or left-out name is a command', async () => {
  const commands = await loadCommands();
  for (const name of [...Object.keys(RUNS), ...Object.keys(LEFT_OUT)]) assert.ok(commands.has(name), `${name} is not a command`);
  assert.deepEqual(Object.keys(RUNS).filter((n) => n in LEFT_OUT), []);
  const files = fs.existsSync(SNAPSHOTS) ? fs.readdirSync(SNAPSHOTS) : [];
  assert.deepEqual(files.filter((f) => !(f.replace(/\.txt$/, '') in RUNS)), [], 'a snapshot with no command in RUNS; remove it');
});

test('lineDiff marks a changed word line - and + and keeps the lines around it', () => {
  assert.equal(lineDiff('a\nb\nc', 'a\nB\nc'), '  a\n- b\n+ B\n  c');
  assert.equal(lineDiff('a\nb', 'a\nb'), '');
});
