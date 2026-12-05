// SPDX-License-Identifier: Apache-2.0
// portable-doc.json is JSONC: comments and trailing commas are read, a // in a string is kept, an error after a
// comment names the file's own line and column, a shared file reached by extends may have comments, a doc stays
// strict JSON, and a writer adds keys in place so the file's comments stay.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { readConfig } from './config.js';
import { blankJsonc, parseJsonc, withEntries } from './config-jsonc.js';
import { main } from './index.js';
import { writeSuggestion } from './lint-suggest-config.js';

/** A temp git root holding `files`, each name to its text; its real path. */
function repo(files) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'config-jsonc-')));
  fs.mkdirSync(path.join(dir, '.git'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

const commented = `{
  // off until the glossary lands
  "lint": {
    /* the team's limit */
    "maxWords": 120,
    "ignore": ["bare-url",],
  },
}
`;

test('a portable-doc.json with // and /* */ comments and trailing commas is read', () => {
  const config = readConfig(repo({ 'portable-doc.json': commented }));
  assert.deepEqual(config.lint, { maxWords: 120, ignore: ['bare-url'] });
});

test('a string holding // or /* is not cut, and blanking keeps every offset', () => {
  const text = '{ "baseline": "a//b /* c */.json", // note\n "x": "\\" // y" }';
  assert.deepEqual(parseJsonc(text), { baseline: 'a//b /* c */.json', x: '" // y' });
  assert.equal(blankJsonc(text).length, text.length);
  assert.equal(blankJsonc('{ "a": 1 /* x\ny */ }').split('\n').length, 2);
  // A comma after nothing is not a trailing comma, and an unclosed /* is left for the parser to name.
  assert.throws(() => parseJsonc('[,]'), /unexpected "," at line 1, column 2/);
  assert.throws(() => parseJsonc('{ "a": 1 /* open'), /line 1, column 10/);
});

test('a syntax error after a comment names the original line and column', () => {
  const dir = repo({ 'portable-doc.json': '{\n  // a note, then /* more */\n  "lint": { "maxWords": }\n}\n' });
  assert.throws(() => readConfig(dir), (error) => /portable-doc\.json: cannot be read as JSON \(unexpected "\}" at line 3, column 25\)$/.test(error.message));
});

test('a shared file reached by extends may have comments', () => {
  const dir = repo({
    'shared/docs.json': '{\n  // the team default\n  "lint": { "maxWords": 50, "headingCase": "sentence", },\n}\n',
    'site/portable-doc.json': '{ "extends": "../shared/docs.json", /* ours */ "lint": { "maxWords": 20 } }',
  });
  assert.deepEqual(readConfig(path.join(dir, 'site')).lint, { maxWords: 20, headingCase: 'sentence' });
});

test('a doc with a comment still fails as JSON', async () => {
  const dir = repo({ 'portable-doc.json': commented, 'notes.json': '{\n  // a note\n  "blocks": []\n}\n' });
  const r = { stdout: '', stderr: '' };
  const io = { stdout: (t) => void (r.stdout += t), stderr: (t) => void (r.stderr += t), readStdin: async () => '', stdinIsTTY: false };
  const back = process.cwd();
  process.chdir(dir);
  try {
    r.status = await main(['validate', 'notes.json'], io);
  } finally {
    process.chdir(back);
  }
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /JSON/);
});

test('a writer adds its keys in place, so a comment on an untouched key stays', () => {
  const dir = repo({ 'portable-doc.json': commented });
  const file = path.join(dir, 'portable-doc.json');
  const out = writeSuggestion(file, [{ rule: 'heading-jump', level: 'warning', problems: 2 }], dir);
  assert.deepEqual(out, { added: 1, kept: 0 });
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /\/\/ off until the glossary lands\n/);
  assert.match(text, /\/\* the team's limit \*\/\n    "maxWords": 120,/);
  assert.deepEqual(readConfig(dir).lint, { maxWords: 120, ignore: ['bare-url'], severity: { 'heading-jump': 'warning' } });
  // A comment after the last member stays on its line; an empty object gets the key inside it.
  assert.equal(withEntries('{\n  "a": 1 // why a\n}\n', [], [['b', 2]]), '{\n  "a": 1, // why a\n  "b": 2\n}\n');
  assert.equal(withEntries('{ "lint": {} } // end', ['lint', 'terms'], [['colour', 'color']]), '{ "lint": {\n  "terms": {\n    "colour": "color"\n  }\n} } // end');
  assert.equal(withEntries('{ "lint": 1 }', ['lint', 'terms'], [['a', 'b']]), null);
});
