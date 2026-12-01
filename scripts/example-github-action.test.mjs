import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { main } from '../packages/cli/index.js';
import { loadCommands } from '../packages/cli/registry.js';
import { jsonText } from '../packages/cli/shared.js';

// The GitHub workflow example: a file a repo copies into .github/workflows/. Each
// `npx --no portable-doc ...` line in it (and in its README) must be a command and flags the CLI
// has, and the workflow's steps must pass a clean docs folder and fail a broken one.

const dir = new URL('../examples/github-action/', import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, dir), 'utf8');
const workflow = read('portable-doc.yml');
const readme = read('README.md');

/** The arguments of each `npx --no portable-doc ...` line in `text`, split on spaces. */
const commandLines = (text) => [...text.matchAll(/npx --no portable-doc ([^`\n]+)/g)].map((m) => m[1].trim().split(/\s+/));
const steps = commandLines(workflow);

const words = (value) => ({ type: 'paragraph', content: [{ type: 'text', value }] });
const linked = (value, href) => ({ type: 'paragraph', content: [{ type: 'text', value, marks: [{ type: 'link', href }] }] });

/** A temp docs folder holding `docs` (file name to file text). */
function folder(docs) {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'example-github-action-'));
  for (const [name, text] of Object.entries(docs)) fs.writeFileSync(path.join(at, name), text);
  return at;
}

/** Runs one step's arguments with docs/ standing for `docs`; resolves to { status, out }. */
async function run(args, docs) {
  let out = '';
  const io = { stdout: (t) => void (out += t), stderr: (t) => void (out += t), readStdin: async () => '', stdinIsTTY: false };
  const status = await main(args.map((a) => (a === 'docs/' ? docs : a)), io);
  return { status, out };
}

test('the workflow runs on pull requests that touch docs/**', () => {
  assert.match(workflow, /^on:\n {2}pull_request:\n {4}paths:\n {6}- '?docs\/\*\*'?\n/m);
});

test('the workflow installs the CLI before each step that runs it, and never a bare npx portable-doc', () => {
  const runs = [...workflow.matchAll(/^ +run: (.+)$/gm)].map((m) => m[1].trim());
  const installs = (r) => /^npm ci\b/.test(r) || /^npx --package[= ]@portable-doc\/cli\b/.test(r);
  const install = runs.findIndex(installs);
  const uses = runs.map((r, at) => ({ r, at })).filter(({ r }) => /\bportable-doc\b/.test(r) && !installs(r));
  assert.ok(uses.length >= 2, workflow);
  for (const { r, at } of uses) assert.ok(install >= 0 && install < at, `no step installs the CLI before: ${r}`);
  // A bare npx portable-doc downloads whatever the registry holds under that name.
  for (const text of [workflow, readme]) assert.doesNotMatch(text, /npx portable-doc\b/);
  assert.match(readme, /@portable-doc\/cli/);
});

test('the workflow runs check and format --check over docs/', () => {
  assert.deepEqual(
    steps.map((s) => s.filter((a) => !a.startsWith('-') || a === '--check').slice(0, 2).join(' ')),
    ['check docs/', 'format --check'],
  );
  assert.ok(steps.every((s) => s.includes('docs/')), workflow);
});

test('each npx --no portable-doc line names a command the CLI has, and each flag is in its usage', async () => {
  const commands = await loadCommands();
  const lines = [...steps, ...commandLines(readme)];
  assert.ok(lines.length >= 4, 'the workflow and README name the commands they run');
  for (const [name, ...args] of lines) {
    assert.ok(commands.has(name), `portable-doc has no command ${name}`);
    for (const flag of args.filter((a) => a.startsWith('-'))) assert.ok(commands.get(name).usage.includes(flag), `${name} --help names no ${flag}`);
  }
});

test("the workflow's steps exit 0 on a clean docs folder", async () => {
  const docs = folder({
    'a.json': jsonText({ blocks: [words('Boats leave at noon.'), linked('the fuel dock', './b.json')] }),
    'b.json': jsonText({ blocks: [words('The dock opens at six.')] }),
  });
  for (const step of steps) {
    const r = await run(step, docs);
    assert.equal(r.status, 0, `${step.join(' ')}\n${r.out}`);
  }
  fs.rmSync(docs, { recursive: true });
});

test('check fails a broken doc, and format --check a doc not laid out', async () => {
  const [check, format] = steps;
  const broken = folder({ 'a.json': jsonText({ blocks: [{ type: 'nope' }] }) });
  assert.equal((await run(check, broken)).status, 1);
  const unlaid = folder({ 'a.json': JSON.stringify({ blocks: [words('Boats leave at noon.')] }) });
  assert.equal((await run(check, unlaid)).status, 0);
  assert.equal((await run(format, unlaid)).status, 1);
  for (const at of [broken, unlaid]) fs.rmSync(at, { recursive: true });
});

test("the README's steps leave a lint rule out: a bare URL fails check, and passes them", async () => {
  const docs = folder({ 'a.json': jsonText({ blocks: [linked('https://example.com/', 'https://example.com/')] }) });
  assert.equal((await run(steps[0], docs)).status, 1);
  const alternative = commandLines(readme).filter((s) => s.includes('--skip') || s.includes('--ignore'));
  assert.equal(alternative.length, 2, readme);
  for (const step of alternative) {
    const r = await run(step, docs);
    assert.equal(r.status, 0, `${step.join(' ')}\n${r.out}`);
  }
  fs.rmSync(docs, { recursive: true });
});
