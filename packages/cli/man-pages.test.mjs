import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { commandPage, pageName, writeManPages } from '../../scripts/generate-cli-man.mjs';
import { loadCommands } from './registry.js';

// The pages are built by npm pack (prepack), never committed, so this checks the generator.
const ROOT = new URL('../../', import.meta.url);
const commands = await loadCommands();
const tmp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-man-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const read = (dir) => new Map(fs.readdirSync(dir).sort().map((f) => [f, fs.readFileSync(path.join(dir, f))]));
// The lines of one section: from its .SH to the next.
const section = (page, name) => {
  const lines = page.split('\n');
  const at = lines.findIndex((l) => l === `.SH ${name}` || l === `.SH "${name}"`);
  if (at === -1) return null;
  const end = lines.findIndex((l, i) => i > at && l.startsWith('.SH '));
  return lines.slice(at + 1, end === -1 ? undefined : end).join('\n');
};

test('the generator writes portable-doc.1 and one page per command, each with its sections', async (t) => {
  const dir = tmp(t);
  await writeManPages(dir);
  const pages = read(dir);
  assert.deepEqual([...pages.keys()], [pageName(''), ...[...commands.keys()].map(pageName)].sort());
  for (const [file, bytes] of pages) {
    const page = bytes.toString('utf8');
    for (const name of ['NAME', 'SYNOPSIS', 'EXIT STATUS']) assert.ok(section(page, name)?.trim(), `${file} has no ${name} section`);
  }
  for (const [name, command] of commands) {
    if (/^ {2,}-/m.test(command.usage)) assert.ok(section(pages.get(pageName(name)).toString('utf8'), 'OPTIONS')?.trim(), `${pageName(name)} has no OPTIONS section`);
  }
  const top = pages.get(pageName('')).toString('utf8');
  // Each command's page named in bold, with roff's \- for each hyphen.
  for (const name of commands.keys()) assert.ok(top.includes(`\\f[B]${`portable-doc-${name}`.replace(/-/g, '\\-')}\\f[R](1)`), `portable-doc.1 does not name ${name}`);
});

test('two runs write identical bytes, and a rerun drops a page that is no command', async (t) => {
  const a = tmp(t);
  const b = tmp(t);
  fs.writeFileSync(path.join(b, 'portable-doc-gone.1'), 'old');
  await writeManPages(a);
  await writeManPages(b);
  assert.deepEqual(read(b), read(a));
});

test('a usage line opening with a dot or holding a backslash is escaped for roff', () => {
  const usage = 'Usage: portable-doc odd [file]\n\n.hidden is read as a doc\nC:\\docs is a folder\n  --dot   .x stays text\n\nExit: 0 ok';
  const page = commandPage({ name: 'odd', summary: 'an odd command', usage }, ['odd']);
  const lines = page.split('\n');
  assert.ok(!lines.some((l) => /^\.(hidden|x)\b/.test(l)), 'a usage line reached roff as a request');
  assert.ok(lines.some((l) => l.startsWith('\\&.hidden')), page);
  assert.ok(page.includes('C:\\[rs]docs'), page);
  assert.ok(!/C:\\d/.test(page), page);
});

test('npm pack builds the pages: prepack, directories.man, man in files; no page is tracked', (t) => {
  const pkg = JSON.parse(fs.readFileSync(new URL('package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts?.prepack, 'node ../../scripts/generate-cli-man.mjs man');
  assert.deepEqual(pkg.directories, { man: 'man' });
  assert.ok(pkg.files?.includes('man'), 'files lists man');
  assert.equal(pkg.man, undefined, 'a listed man field would need an edit per command');
  assert.match(fs.readFileSync(new URL('.gitignore', ROOT), 'utf8'), /^packages\/cli\/man\/$/m);
  let tracked;
  try {
    tracked = execFileSync('git', ['ls-files', '--', 'packages/cli/man', 'packages/cli/*.1'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return t.skip('not a git checkout');
  }
  assert.equal(tracked, '', 'a man page is committed');
});
