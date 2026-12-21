// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'acorn';
import { runProbes } from './lib/url-mask-child.mjs';

let checked = 0;
await test('the parent rejects unexpected bytes on either pipe and a failed exit', () => {
  const file = new URL('./fixtures/url-mask-output.mjs', import.meta.url);
  runProbes(file, 'clean');
  for (const mode of ['bound', 'named', 'native', 'async', 'exit', 'incomplete']) {
    assert.throws(() => runProbes(file, mode), /^AssertionError .*seed 0x3653 probe failed/);
    checked++;
  }
  for (const mode of ['I1', 'I2', 'threw']) {
    assert.throws(() => runProbes(file, mode), new RegExp('seed 0x3653 ' + mode + ' case 0 production 1, shrunk'));
    checked++;
  }
});

// Scan every shipped text module, including helpers reached through imports.
// AST identifiers avoid treating a Markdown "console" fence as an API call.
function quiet(source) {
  const literal = ref => ref?.type === 'TemplateLiteral' && !ref.expressions.length
    ? ref.quasis[0].value.cooked : ref?.value;
  const stack = [parse(source, { ecmaVersion: 'latest', sourceType: 'module' })];
  while (stack.length) {
    const node = stack.pop();
    if (node.type === 'Identifier' && ['process', 'console'].includes(node.name)) return false;
    const path = literal(node.source ?? (node.callee?.name === 'require' ? node.arguments[0] : null));
    if (typeof literal(node) === 'string' && /^node:(?:fs(?:\/.*)?|process|console)$/.test(literal(node))) return false;
    if (typeof path === 'string' && /^(?:node:)?(?:fs(?:\/.*)?|process|console)$/.test(path)) return false;
    if (node.type === 'MemberExpression' && node.computed && ['process', 'console'].includes(literal(node.property))) return false;
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) { for (const child of value) if (child?.type) stack.push(child); }
      else if (value?.type) stack.push(value);
    }
  }
  return true;
}

await test('text readers have no process, console or filesystem access', () => {
  const root = new URL('../packages/text/', import.meta.url);
  const files = readdirSync(root, { recursive: true }).filter(path => path.endsWith('.js'));
  for (const file of ['url-mask-readers.js', 'url-mask-map.js', 'url-secret.js', 'shell-secrets.js', 'postman-import.js']) assert.ok(files.includes(file));
  for (const file of files) assert.ok(quiet(readFileSync(new URL(file, root), 'utf8')), file);
  assert.ok(quiet("const lang = 'console'; // process"));
  for (const bad of ['process.stderr.write(x)', 'console.error(x)', "globalThis['console'].log(x)",
    'import(`node:fs`)', "import { error } from 'console'", "import { writeSync } from 'node:fs'", "import('fs/promises')", "import { emitWarning } from 'node:process'"])
    assert.ok(!quiet(bad));
  checked++;
});
assert.equal(checked, 10, 'skipped isolation checks');
