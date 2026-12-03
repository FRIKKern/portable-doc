import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { PACKAGE, commandPage, manPages, pageName, stalePages } from '../../scripts/generate-cli-man.mjs';
import { loadCommands } from './registry.js';

const REGENERATE = 'run node scripts/generate-cli-man.mjs';
const pages = await manPages();
const commands = await loadCommands();

// A page read as man shows it, roughly: the request lines dropped, the escapes the writer uses read back.
const shown = (page) =>
  page.split('\n').filter((l) => !/^[.']/.test(l)).join('\n').replace(/\\f\[[BIR]\]/g, '').replace(/\\-/g, '-').replace(/\\\[rs\]/g, '\\').replace(/\\\[dq\]/g, '"').replace(/\\&/g, '');
// The lines of one section: from its .SH to the next.
const section = (page, name) => {
  const lines = page.split('\n');
  const at = lines.findIndex((l) => l === `.SH ${name}` || l === `.SH "${name}"`);
  if (at === -1) return null;
  const end = lines.findIndex((l, i) => i > at && l.startsWith('.SH '));
  return lines.slice(at + 1, end === -1 ? undefined : end).join('\n');
};

test('packages/cli/man holds one current page per command and the top-level one', () => {
  assert.deepEqual([...pages.keys()].sort(), [pageName(''), ...[...commands.keys()].map(pageName)].sort());
  assert.deepEqual(stalePages(pages), [], `stale or extra man pages; ${REGENERATE}`);
});

test('each page is marked generated and has NAME, SYNOPSIS, OPTIONS and EXIT STATUS', () => {
  for (const [file, page] of pages) {
    assert.match(page.split('\n')[0], /^\.\\" Generated from .* by node scripts\/generate-cli-man\.mjs; do not edit\.$/, file);
    for (const name of ['NAME', 'SYNOPSIS', 'OPTIONS', 'EXIT STATUS']) assert.ok(section(page, name)?.trim(), `${file} has no ${name} section`);
  }
});

test("a command's usage changed without regenerating leaves its page stale, by name", () => {
  const words = commands.get('words');
  const changed = new Map(pages).set(pageName('words'), commandPage({ ...words, usage: words.usage.replace('  --min N ', '  --least N') }, [...commands.keys()]));
  assert.deepEqual(stalePages(changed), ['portable-doc-words.1']);
});

test("package.json's man field lists every page", () => {
  const { man } = JSON.parse(fs.readFileSync(PACKAGE, 'utf8'));
  assert.deepEqual(man, [...pages.keys()].map((f) => `./man/${f}`), REGENERATE);
});

test('a page read as man shows its synopsis, options and exit status from the usage', () => {
  const page = pages.get(pageName('words'));
  assert.match(shown(section(page, 'NAME')), /^portable-doc-words - list every distinct word/);
  assert.match(shown(section(page, 'SYNOPSIS')), /^portable-doc words \[file\.\.\.\] \[--not-in <file>\]/m);
  const options = shown(section(page, 'OPTIONS'));
  for (const flag of ['--not-in <file>', '--skip-type T', '--min N', '--json']) assert.match(options, new RegExp(`^ {2}${flag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} `, 'm'));
  assert.match(shown(section(page, 'EXIT STATUS')), /^0 listed, 1 --not-in listed a word, 2 usage error/m);
  assert.match(shown(section(pages.get(pageName('')), 'SEE ALSO')), /portable-doc-words\(1\)/);
});
