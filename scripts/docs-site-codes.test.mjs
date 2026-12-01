import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { CODES } from '@portable-doc/validate';
import { codesBody, generateDocsSite } from './generate-docs-site.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-codes-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const codesMd = fs.readFileSync(new URL('../packages/validate/CODES.md', import.meta.url), 'utf8');

test('codes.html has an anchored section for every validator code, and the nav links to it', () => {
  assert.ok(CODES.length > 0);
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  const codes = fs.readFileSync(path.join(out, 'codes.html'), 'utf8');
  for (const code of CODES) assert.match(codes, new RegExp(`<section class="code" id="${code}"[ >]`), `${code}: no section`);
  assert.match(codes, /fixtures\/broken\/unknown_block_type-/, 'a code with a broken fixture shows it');
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /<nav>.*<a href="codes\.html">Reason codes<\/a>/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'build-manifest.json'), 'utf8')).codes.codes, [...CODES]);
});

test('a CODES.md missing a code makes the build throw, naming it', () => {
  const without = codesMd.split('\n').filter((line) => !line.startsWith('| `too_deep`')).join('\n');
  assert.throws(() => codesBody(without, CODES), /no row for too_deep/);
});
