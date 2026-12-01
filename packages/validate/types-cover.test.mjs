import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import * as validate from './index.js';

// A TypeScript caller sees only what index.d.ts declares, so an export it leaves out is
// "has no exported member" for them even though the code has it.
test('every export of index.js is declared in index.d.ts', () => {
  const dts = fs.readFileSync(new URL('./index.d.ts', import.meta.url), 'utf8');
  const declared = new Set([...dts.matchAll(/^export\s+(?:declare\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]));
  const exported = Object.keys(validate).sort();
  assert.ok(exported.length > 0, 'index.js exports nothing to check');
  assert.deepEqual(exported.filter((name) => !declared.has(name)), [], 'exported by index.js but not declared in index.d.ts');
  assert.deepEqual([...declared].filter((name) => !(name in validate)).sort(), [], 'declared in index.d.ts but not exported by index.js');
});
