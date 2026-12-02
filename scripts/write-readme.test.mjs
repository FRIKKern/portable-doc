import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { READMES, ruleSentence, withRule } from './write-readme.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

test('each README that states the alias rule carries it as scripts/write-readme.mjs writes it from the table', () => {
  for (const readme of READMES) {
    const text = fs.readFileSync(`${root}/${readme}`, 'utf8');
    assert.equal(text, withRule(text), `Fix: run node scripts/write-readme.mjs, which writes ${readme}'s alias rule from the table`);
  }
});

test('every copy of the alias rule in the repo is byte-equal to the sentence in alias-table.js', () => {
  const sentence = ruleSentence();
  // Its first words, across any whitespace, so a copy wrapped onto several lines is found too.
  const head = /For\s+each\s+field,\s+read\s+the\s+names/g;
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' }).trim().split('\n');
  const copies = [];
  for (const file of files) {
    // The table is the source; write-readme.mjs names the sentence's first words to cut it out.
    if (file === 'packages/text/alias-table.js' || file === 'scripts/write-readme.mjs' || !/\.(?:m?js|ts|tsx|md|json)$/.test(file) || !fs.existsSync(`${root}/${file}`)) continue;
    const text = fs.readFileSync(`${root}/${file}`, 'utf8');
    for (const { index } of text.matchAll(head)) {
      copies.push(file);
      assert.equal(text.slice(index, index + sentence.length), sentence, `Fix: copy the alias rule into ${file} byte for byte from packages/text/alias-table.js, or run node scripts/write-readme.mjs for a README`);
    }
  }
  assert.deepEqual(copies.sort(), ['fixtures/aliases/README.md', 'packages/text/README.md', 'packages/text/read-aliases-rule.test.mjs']);
});

test('the rule is cut from the _comment only where it runs once from its first words to its last clause', () => {
  assert.throws(() => ruleSentence('no rule here'), /must run once/);
  const one = ruleSentence();
  assert.throws(() => ruleSentence(`${one} ${one}`), /must run once/);
  assert.equal(withRule('a\n  <!-- alias-rule:start -->\n  old\n  <!-- alias-rule:end -->\nb\n', 'S.'), 'a\n  <!-- alias-rule:start -->\n  S.\n  <!-- alias-rule:end -->\nb\n');
  for (const bad of ['a\n<!-- alias-rule:start -->\nold\n<!-- alias-rule:end -->\nstray\n<!-- alias-rule:end -->\n', 'a\n<!-- alias-rule:end -->\n<!-- alias-rule:start -->\n', 'a\n<!-- alias-rule:start -->\n<!-- alias-rule:start -->\n<!-- alias-rule:end -->\n', 'a\n<!-- alias-rule:start -->\n', 'a\n']) {
    assert.throws(() => withRule(bad, 'S.'), /needs exactly one <!-- alias-rule:start --> and one <!-- alias-rule:end -->, start first/);
  }
});

test('started through a symlinked repo folder, the script still runs and writes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'write-readme-link-'));
  const link = path.join(dir, 'repo');
  fs.symlinkSync(root, link, 'dir');
  try {
    // execFileSync throws on a non-zero exit, so reaching the assert means it exited 0.
    const out = execFileSync(process.execPath, [path.join(link, 'scripts/write-readme.mjs')], { encoding: 'utf8' });
    assert.match(out, /wrote the alias rule/);
  } finally {
    fs.unlinkSync(link);
    fs.rmdirSync(dir);
  }
});
