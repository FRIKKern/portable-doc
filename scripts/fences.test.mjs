import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CHECKS, PIN, SCANS } from './fences.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('npm run fences runs scripts/fences.mjs, and CI runs everything it runs', () => {
  assert.equal(pkg.scripts.fences, 'node scripts/fences.mjs');
  // The checks are steps of npm run check:fast, which npm run check runs first; the scan files are root test files,
  // which it runs whole.
  assert.ok(pkg.scripts.check.startsWith('npm run check:fast && '), 'npm run check does not start with npm run check:fast');
  for (const check of CHECKS) assert.ok(pkg.scripts['check:fast'].includes(`node ${check}`), `${check} is not in npm run check:fast`);
  for (const file of [...SCANS, PIN.file]) {
    assert.match(file, /^scripts\/[^/]+\.test\.mjs$/, file);
    assert.ok(fs.existsSync(path.join(root, file)), `${file} is gone`);
  }
});

test('each scan names its fix when it is red, and the pin it runs by name is there', () => {
  for (const file of [...CHECKS, ...SCANS, PIN.file]) assert.match(fs.readFileSync(path.join(root, file), 'utf8'), /Fix: /, `${file} has no "Fix: " line`);
  assert.ok(fs.readFileSync(path.join(root, PIN.file), 'utf8').includes(`test('${PIN.name}'`), `${PIN.file} has no test named ${PIN.name}`);
});

test('the NOT_A_WRITER pin reads a list that imports nothing, so it runs with no React build', () => {
  const source = fs.readFileSync(path.join(root, 'scripts/lib/not-a-writer.mjs'), 'utf8');
  assert.doesNotMatch(source, /^\s*import\b|\bimport\(/m);
  assert.doesNotMatch(fs.readFileSync(path.join(root, PIN.file), 'utf8'), /^import .*'\.\/lib\/writers\.mjs'/m, `${PIN.file} imports the registry at its top, which needs React's build`);
});
