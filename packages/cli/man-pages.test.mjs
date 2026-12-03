// SPDX-License-Identifier: Apache-2.0
// packages/cli/man/ holds a man page per command and a top-level one, written by
// `node scripts/generate-cli-man.mjs` from the usage texts; these tests hold them current.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { MAN_DIR, PACKAGE, manField, manPages, pageName, stale } from '../../scripts/generate-cli-man.mjs';
import { loadCommands } from './registry.js';

const commands = await loadCommands();
const pages = await manPages(commands);
const FIX = 'run node scripts/generate-cli-man.mjs and commit packages/cli/man/ and packages/cli/package.json';

// The page as man would show it, near enough: requests dropped, section names on their own line, escapes read.
const shownAsText = (page) =>
  page
    .split('\n')
    .filter((l) => !/^(?:\.\\"|'\\")/.test(l))
    .map((l) => (/^\.SH /.test(l) ? l.slice(4).replace(/^"|"$/g, '') : /^\.[A-Za-z]{2}\b/.test(l) ? null : l))
    .filter((l) => l !== null)
    .join('\n')
    .replace(/\\f\[[BIR]\]/g, '')
    .replace(/\\-/g, '-')
    .replace(/\\\[rs\]/g, '\\')
    .replace(/\\\[bu\]/g, '*')
    .replace(/\\&/g, '');

test('packages/cli/man/ holds a current page for every command and the top-level one, and nothing else', () => {
  assert.equal(pages.size, commands.size + 1);
  for (const name of [undefined, ...commands.keys()]) assert.ok(pages.has(pageName(name)), `no page for ${name ?? 'portable-doc'}`);
  const off = stale(pages);
  assert.deepEqual(off, [], `stale or missing man pages: ${off.join(', ')}; ${FIX}`);
});

test('each page has NAME, SYNOPSIS, DESCRIPTION, OPTIONS, EXIT STATUS and SEE ALSO, under a generated-file header', () => {
  for (const [file, page] of pages) {
    assert.match(page.split('\n')[0], /^\.\\" Generated from .* by node scripts\/generate-cli-man\.mjs; do not edit\.$/, file);
    for (const section of ['NAME', '"SYNOPSIS"', '"DESCRIPTION"', '"OPTIONS"', '"EXIT STATUS"', '"SEE ALSO"']) {
      assert.match(page, new RegExp(`^\\.SH ${section}$`, 'm'), `${file} has no ${section} section`);
    }
  }
});

test("a command whose usage changes without regenerating fails, naming that command's page", async () => {
  const changed = new Map(commands);
  changed.set('check', { ...commands.get('check'), usage: `${commands.get('check').usage}\n  --brand-new  a flag added since` });
  assert.deepEqual(stale(await manPages(changed)), ['portable-doc-check.1']);
  // A page whose command is gone is stale too.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'man-pages-'));
  for (const [file, page] of pages) fs.writeFileSync(path.join(dir, file), page);
  fs.writeFileSync(path.join(dir, 'portable-doc-gone.1'), '.TH "GONE" "1"\n');
  assert.deepEqual(stale(pages, pathToFileURL(`${dir}/`)), ['portable-doc-gone.1']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("package.json's man field lists every page, the top-level one first, and each file is there", () => {
  const { man } = JSON.parse(fs.readFileSync(PACKAGE, 'utf8'));
  assert.deepEqual(man, manField(pages), FIX);
  assert.equal(man[0], './man/portable-doc.1');
  for (const file of man) assert.ok(fs.existsSync(new URL(file.slice('./man/'.length), MAN_DIR)), `${file} is listed but not there`);
});

test("check's page, read as man shows it, names the command and lists its options and exit status", () => {
  const text = shownAsText(pages.get('portable-doc-check.1'));
  assert.match(text, /^NAME\nportable-doc-check - run validate, lint, links --check and size budgets/m);
  assert.match(text, /^SYNOPSIS\nportable-doc check <file\.\.\.>/m);
  const options = text.slice(text.indexOf('\nOPTIONS\n'), text.indexOf('\nEXIT STATUS\n'));
  for (const flag of ['--json', '--github', '--annotation-limit <n>', '--help, -h']) assert.ok(options.includes(`\n${flag} `), `OPTIONS shows no ${flag}`);
  assert.match(text, /^EXIT STATUS\n0 no problems, 1 a problem listed, 2 usage error/m);
  assert.match(text, /^SEE ALSO\nportable-doc\(1\), .*portable-doc-lint\(1\)/m);
});
