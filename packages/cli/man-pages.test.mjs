import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { manPages, readUsage, writeManPages } from '../../scripts/generate-cli-man.mjs';
import { loadCommands } from './registry.js';

// The pages are built by npm pack (prepack), never kept in git, so these tests check the generator.
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SCRIPT = path.join(ROOT, 'scripts/generate-cli-man.mjs');
const commands = await loadCommands();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'man-pages-'));
const generate = (dir) => execFileSync(process.execPath, [SCRIPT, 'man'], { cwd: dir, encoding: 'utf8' });
const readDir = (dir) => new Map(fs.readdirSync(dir).sort().map((f) => [f, fs.readFileSync(path.join(dir, f))]));

const out = tmp();
generate(out);
const written = readDir(path.join(out, 'man'));
const text = (f) => written.get(f).toString('utf8');
const heads = (roff) => [...roff.matchAll(/^\.SH "?([^"\n]*)"?$/gm)].map((m) => m[1]);

// The page as man shows it, roughly: macros dropped or read as headings and bullets, fonts and escapes undone.
const shown = (roff) =>
  roff
    .split('\n')
    .filter((l) => !/^\.(\\"|TH|PP|EX|EE|nf|fi|RS|RE)\b/.test(l))
    .map((l) => l.replace(/^\.SH "?([^"]*)"?$/, '$1').replace(/^\.IP "\\\[bu\]" 4$/, '•'))
    .join('\n')
    .replace(/\\f\[[BIR]\]/g, '')
    .replace(/\\-/g, '-')
    .replace(/\\\[rs\]/g, '\\')
    .replace(/\\&/g, '');

test('the generator writes portable-doc.1 and one page per command into the folder it is given, and nothing else', () => {
  const want = ['portable-doc.1', ...[...commands.keys()].map((n) => `portable-doc-${n}.1`)].sort();
  assert.deepEqual([...written.keys()], want);
});

test('every page has NAME, SYNOPSIS, OPTIONS and EXIT STATUS, with words in each', () => {
  for (const f of written.keys()) {
    const h = heads(text(f));
    for (const want of ['NAME', 'SYNOPSIS', 'OPTIONS', 'EXIT STATUS']) assert.ok(h.includes(want), `${f}: no ${want}`);
    for (const part of text(f).split(/^\.SH .*$/m).slice(1)) assert.match(shown(part), /\w/, `${f}: an empty section`);
  }
});

test('portable-doc.1 names every command', () => {
  const top = shown(text('portable-doc.1'));
  for (const name of commands.keys()) assert.ok(top.includes(`portable-doc-${name}(1)`), `portable-doc.1 does not name ${name}`);
});

test('two runs write the same bytes, and a run takes out a page no command writes', () => {
  const again = tmp();
  fs.mkdirSync(path.join(again, 'man'));
  fs.writeFileSync(path.join(again, 'man', 'portable-doc-gone.1'), '.TH "GONE" "1"\n');
  generate(again);
  assert.deepEqual(readDir(path.join(again, 'man')), written);
});

test('a usage line opening with a dot or holding a backslash is escaped for roff', async () => {
  const usage = 'Usage: portable-doc dot <file>\n\n.hidden files are read too.\nA path like C:\\docs works.\n  --flag   a flag\nExit: 0 done';
  const dot = { name: 'dot', order: 1, synopsis: '<file>', summary: 'read dot files', usage };
  const dir = tmp();
  writeManPages(dir, await manPages(new Map([['dot', dot]])));
  const page = fs.readFileSync(path.join(dir, 'portable-doc-dot.1'), 'utf8');
  assert.match(page, /^\\&\.hidden files are read too\.$/m);
  assert.ok(page.includes('C:\\[rs]docs'), page);
  assert.doesNotMatch(page, /^\.hidden/m);
});

test("check's page, read as man shows it, gives its synopsis, its options with their words, and its exit codes", () => {
  const page = shown(text('portable-doc-check.1'));
  assert.match(page, /^NAME\nportable-doc-check - run validate, lint/m);
  assert.match(page, /^SYNOPSIS\nportable-doc check <file\.\.\.> \[--json/m);
  const options = page.slice(page.indexOf('\nOPTIONS\n'), page.indexOf('\nEXIT STATUS\n'));
  assert.match(options, /^•\n--json print the problems as a JSON list/m);
  assert.match(options, /^•\n--help, -h print this page's usage text/m);
  assert.match(page, /^EXIT STATUS\n0 no problems, 1 a problem listed, 2 usage error/m);
});

test('a usage splits at its option lines: text to DESCRIPTION, steps as a list there, flags to OPTIONS, the Exit: lines to EXIT STATUS', () => {
  const usage = 'Usage: tool a [--x]\n         [--y]\n       tool b\n\nDoes a thing.\n  step   one step\n  --x    the x\n         flag\nMore text.\nExit: 0 done,\n2 usage error.';
  const read = readUsage(usage);
  assert.equal(read.synopsis, 'tool a [--x]\n  [--y]\ntool b');
  assert.deepEqual(read.options, [{ term: '--x', text: ['the x', 'flag'] }]);
  assert.deepEqual(read.description.map((b) => b.type), ['paragraph', 'list', 'paragraph']);
  assert.equal(read.exit, '0 done, 2 usage error.');
});

test('npm pack builds the pages: prepack runs the generator, directories.man installs them, files packs them, git keeps none', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts?.prepack, 'node ../../scripts/generate-cli-man.mjs man');
  assert.deepEqual(pkg.directories, { man: 'man' });
  assert.ok(pkg.files?.includes('man'), 'files does not list man');
  assert.equal(pkg.man, undefined, 'a listed man field goes stale when a command is added');
  assert.ok(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split('\n').includes('packages/cli/man/'));
  const tracked = execFileSync('git', ['ls-files', '--', 'packages/cli'], { cwd: ROOT, encoding: 'utf8' }).split('\n');
  assert.deepEqual(tracked.filter((f) => f.endsWith('.1')), []);
});
