// SPDX-License-Identifier: Apache-2.0
// packages/cli/man/ holds a man page per command and one for portable-doc itself, written from the
// usage texts by scripts/generate-cli-man.mjs and listed in package.json's man field for npm to install.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { HEADER, MAN_DIR, PACKAGE, manField, manPages, stalePages, usageParts, withManField } from '../../scripts/generate-cli-man.mjs';
import { loadCommands } from './registry.js';

const FIX = 'Fix: run node scripts/generate-cli-man.mjs and commit packages/cli/man/ and packages/cli/package.json';
const commands = await loadCommands();
const pages = manPages(commands);
const onDisk = fs.readdirSync(MAN_DIR).filter((f) => f.endsWith('.1')).sort();

// A page as man shows it, roughly: each .SH section's text lines, the fonts and escapes read back to plain words.
const plain = (s) => s.replace(/\\f\[[BIR]\]/g, '').replace(/\\&/g, '').replace(/\\-/g, '-').replace(/\\\[rs\]/g, '\\').replace(/\\\[dq\]/g, '"');
function sections(roff) {
  const out = new Map();
  let at = null;
  for (const line of roff.split('\n')) {
    const sh = /^\.SH "?([^"]*)"?$/.exec(line);
    if (sh) out.set((at = sh[1]), '');
    else if (at !== null && !/^[.']/.test(line)) out.set(at, `${out.get(at)}${plain(line)}\n`);
  }
  return out;
}

test('every command has a current man page, and portable-doc.1 is the top-level usage', () => {
  assert.equal(pages.size, commands.size + 1);
  assert.deepEqual([...pages.keys()], ['portable-doc.1', ...[...commands.keys()].map((n) => `portable-doc-${n}.1`)]);
  const stale = stalePages(pages);
  assert.deepEqual(stale, [], `packages/cli/man/ is stale: ${stale.join(', ')}. ${FIX}`);
});

test('a command whose usage changes without regenerating fails, naming its page', () => {
  const changed = new Map([...commands].map(([name, c]) => [name, name === 'check' ? { ...c, usage: c.usage.replace(/^Usage: .*/, (l) => `${l} [--new-flag]`) } : c]));
  assert.deepEqual(stalePages(manPages(changed)), ['portable-doc-check.1']);
});

test('each page is marked generated and has NAME, SYNOPSIS, OPTIONS and EXIT STATUS', () => {
  for (const file of onDisk) {
    const text = fs.readFileSync(new URL(file, MAN_DIR), 'utf8');
    assert.equal(text.split('\n')[0], HEADER, `${file}: the first line says it is generated`);
    const has = sections(text);
    for (const name of ['NAME', 'SYNOPSIS', 'OPTIONS', 'EXIT STATUS', 'SEE ALSO']) assert.ok(has.get(name)?.trim(), `${file} has a ${name} section with words in it`);
    assert.match(has.get('NAME'), new RegExp(`^${file.slice(0, -2)} - \\S`), `${file}: NAME is the page's name, then its summary`);
  }
});

test("package.json's man field lists every page, as the generator writes it", () => {
  const source = fs.readFileSync(PACKAGE, 'utf8');
  assert.deepEqual(JSON.parse(source).man, manField(pages), FIX);
  assert.deepEqual(onDisk.map((f) => `./man/${f}`), manField(pages));
  assert.equal(withManField(source, manField(pages)), source, FIX);
});

test('each page, read back as man shows it, lists every option of its usage under OPTIONS and its Exit: words under EXIT STATUS', () => {
  for (const command of commands.values()) {
    const shown = sections(pages.get(`portable-doc-${command.name}.1`));
    const { options, exit } = usageParts(command.usage);
    const flags = options.map((l) => /^ {2}(-[^\s,]+)/.exec(l)?.[1]).filter(Boolean);
    for (const flag of [...flags, '--help']) assert.ok(shown.get('OPTIONS').includes(flag), `${command.name}: OPTIONS shows ${flag}`);
    assert.equal(shown.get('EXIT STATUS').replace(/\s+/g, ' ').trim(), exit, `${command.name}: EXIT STATUS is its Exit: line`);
    assert.match(shown.get('SYNOPSIS'), new RegExp(`^portable-doc ${command.name}\\b`), `${command.name}: SYNOPSIS opens with the command`);
  }
  const top = sections(pages.get('portable-doc.1'));
  for (const name of commands.keys()) assert.match(top.get('COMMANDS'), new RegExp(`^${name}\\b`, 'm'), `portable-doc.1 lists ${name} under COMMANDS`);
});
