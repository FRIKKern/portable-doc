import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { MAN_DIR, manField, manPages, readUsage, stalePages } from '../../scripts/generate-cli-man.mjs';
import { loadCommands } from './registry.js';

const FIX = 'Fix: run node scripts/generate-cli-man.mjs and commit packages/cli/man and packages/cli/package.json';
const commands = await loadCommands();
const pages = await manPages(commands);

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

test('packages/cli/man holds a current page for every command and the top-level one, and nothing else', () => {
  assert.deepEqual([...pages.keys()].sort(), ['portable-doc.1', ...[...commands.keys()].map((n) => `portable-doc-${n}.1`)].sort());
  assert.deepEqual(stalePages(pages), [], `stale or stray man pages. ${FIX}`);
});

test('every page is marked generated and has NAME, SYNOPSIS, DESCRIPTION, OPTIONS, EXIT STATUS and SEE ALSO, with words in each', () => {
  for (const [file, text] of pages) {
    assert.match(text.split('\n')[0], /^\.\\" Generated from \S+ by node scripts\/generate-cli-man\.mjs; do not edit\.$/, file);
    const heads = [...text.matchAll(/^\.SH "?([^"\n]*)"?$/gm)].map((m) => m[1]);
    assert.deepEqual(heads, ['NAME', 'SYNOPSIS', 'DESCRIPTION', 'OPTIONS', 'EXIT STATUS', 'SEE ALSO'], file);
    for (const part of text.split(/^\.SH .*$/m).slice(1)) assert.match(shown(part), /\w/, `${file}: an empty section`);
  }
});

test('a command whose usage changes without regenerating fails, naming its page', async () => {
  const changed = new Map(commands);
  const check = changed.get('check');
  changed.set('check', { ...check, usage: check.usage.replace('\nExit:', '\n  --brand-new   a flag no page has yet\nExit:') });
  assert.deepEqual(stalePages(await manPages(changed)), ['portable-doc-check.1']);
});

test('a page in the folder that no command writes is stale, and a missing one is too', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'man-pages-'));
  for (const [file, text] of pages) if (file !== 'portable-doc-tree.1') fs.writeFileSync(path.join(dir, file), text);
  fs.writeFileSync(path.join(dir, 'portable-doc-gone.1'), '.TH "GONE" "1"\n');
  assert.deepEqual(stalePages(pages, dir), ['portable-doc-gone.1', 'portable-doc-tree.1']);
});

test("package.json's man field lists every page under ./man/, and each is there", () => {
  const { man } = JSON.parse(fs.readFileSync(new URL('package.json', import.meta.url), 'utf8'));
  assert.deepEqual(man, manField(pages), FIX);
  for (const f of man) assert.ok(fs.existsSync(path.join(MAN_DIR, path.basename(f))), f);
});

test("check's page, read as man shows it, gives its synopsis, its options with their words, and its exit codes", () => {
  const page = shown(fs.readFileSync(path.join(MAN_DIR, 'portable-doc-check.1'), 'utf8'));
  assert.match(page, /^NAME\nportable-doc-check - run validate, lint/m);
  assert.match(page, /^SYNOPSIS\nportable-doc check <file\.\.\.> \[--json/m);
  const options = page.slice(page.indexOf('\nOPTIONS\n'), page.indexOf('\nEXIT STATUS\n'));
  assert.match(options, /^•\n--json print the problems as a JSON list/m);
  assert.match(options, /^•\n-o, --output <file> with --sarif, --junit or --gitlab/m);
  assert.match(options, /^•\n--help, -h print this page's usage text/m);
  assert.match(page, /^EXIT STATUS\n0 no problems, 1 a problem listed, 2 usage error/m);
  assert.match(page, /^SEE ALSO\nportable-doc\(1\), .*portable-doc-lint\(1\)/m);
});

test('a usage splits at its option lines: text to DESCRIPTION, steps as a list there, flags to OPTIONS, the Exit: lines to EXIT STATUS', () => {
  const usage = 'Usage: tool a [--x]\n         [--y]\n       tool b\n\nDoes a thing.\n  step   one step\n  --x    the x\n         flag\nMore text.\nExit: 0 done,\n2 usage error.';
  const read = readUsage(usage);
  assert.equal(read.synopsis, 'tool a [--x]\n  [--y]\ntool b');
  assert.deepEqual(read.options, [{ term: '--x', text: ['the x', 'flag'] }]);
  assert.deepEqual(read.description.map((b) => b.type), ['paragraph', 'list', 'paragraph']);
  assert.equal(read.exit, '0 done, 2 usage error.');
});
