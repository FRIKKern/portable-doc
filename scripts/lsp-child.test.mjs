// A test that starts `portable-doc lsp --stdio` does it through lspChild (scripts/lib/lsp-child.mjs), which kills the
// server when the test ends, and gives each of its tests { timeout: LSP_TIMEOUT_MS }. A server left running by a
// failed assertion kept its test file alive, and the check workflow hung until the runner's 6 h limit.
// packages/editor is a synced copy of Barkpark's editor and is checked there.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as acorn from 'acorn';

const root = fileURLToPath(new URL('..', import.meta.url));
const SPAWNS = new Set(['spawn', 'spawnSync', 'execFile', 'execFileSync', 'fork']);

function walk(node, visit) {
  if (!node || typeof node.type !== 'string') return;
  visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) for (const child of value) walk(child, visit);
    else if (value && typeof value.type === 'string') walk(value, visit);
  }
}

/** What `source` does wrong: a child_process call that starts `lsp --stdio`, or, once it uses lspChild, a test with no timeout. */
export function lspProblems(source) {
  const ast = acorn.parse(source, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  const problems = [];
  let usesChild = false;
  walk(ast, (node) => {
    if (node.type !== 'CallExpression') return;
    const name = node.callee.type === 'Identifier' ? node.callee.name : node.callee.type === 'MemberExpression' ? node.callee.property.name : null;
    if (name === 'lspChild') usesChild = true;
    if (!SPAWNS.has(name)) return;
    const args = node.arguments.find((a) => a.type === 'ArrayExpression');
    const words = args ? args.elements.map((e) => e?.value) : [];
    if (words.includes('lsp') && words.includes('--stdio')) problems.push(`line ${node.loc.start.line}: ${name} starts lsp --stdio itself; use lspChild`);
  });
  if (!usesChild) return problems;
  for (const statement of ast.body) {
    const call = statement.type === 'ExpressionStatement' ? statement.expression : null;
    if (call?.type !== 'CallExpression' || call.callee.name !== 'test') continue;
    const options = call.arguments.length === 3 ? call.arguments[1] : null;
    if (options?.type !== 'ObjectExpression' || !options.properties.some((p) => p.key?.name === 'timeout')) problems.push(`line ${call.loc.start.line}: a test with no { timeout: LSP_TIMEOUT_MS }`);
  }
  return problems;
}

/** Test files outside packages/editor, node_modules and build output that name lsp and --stdio. */
function lspTestFiles() {
  const out = [];
  const walkDir = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!['node_modules', 'dist'].includes(entry.name) && !entry.name.startsWith('.') && path.relative(root, full) !== path.join('packages', 'editor')) walkDir(full);
      } else if (entry.name.endsWith('.test.mjs') && /'--stdio'/.test(fs.readFileSync(full, 'utf8'))) out.push(path.relative(root, full));
    }
  };
  walkDir(path.join(root, 'packages'));
  walkDir(path.join(root, 'scripts'));
  return out.sort();
}

test('the guard finds a spawn of lsp --stdio, and a test with no timeout once lspChild is in use', () => {
  assert.deepEqual(lspProblems("spawn(process.execPath, [BIN, 'lsp', '--stdio'], {});"), ["line 1: spawn starts lsp --stdio itself; use lspChild"]);
  assert.deepEqual(lspProblems("cp.spawnSync(process.execPath, ['--import', x, BIN, 'lsp', '--stdio']);"), ['line 1: spawnSync starts lsp --stdio itself; use lspChild']);
  assert.deepEqual(lspProblems("spawn(process.execPath, [BIN, 'lsp', '--help']);"), []);
  const child = "const child = () => lspChild([BIN, 'lsp', '--stdio'], {});\n";
  assert.deepEqual(lspProblems(`${child}test('a', async () => {});\ntest('b', { skip: true }, () => {});`), ['line 2: a test with no { timeout: LSP_TIMEOUT_MS }', 'line 3: a test with no { timeout: LSP_TIMEOUT_MS }']);
  assert.deepEqual(lspProblems(`${child}test('a', { timeout: LSP_TIMEOUT_MS }, async () => {});`), []);
});

test('every test that starts lsp --stdio does it through lspChild, with a timeout on each test', () => {
  const files = lspTestFiles();
  assert.ok(files.includes(path.join('packages', 'cli', 'lsp.test.mjs')), 'the walk reaches the lsp tests');
  const found = files.flatMap((file) => lspProblems(fs.readFileSync(path.join(root, file), 'utf8')).map((problem) => `${file} ${problem}`));
  assert.deepEqual(found, [], `Fix: start the server with lspChild from scripts/lib/lsp-child.mjs and give each test { timeout: LSP_TIMEOUT_MS }\n${found.join('\n')}`);
});

test('a test that fails with its server still running ends, and its file ends with it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsp-child-'));
  try {
    const file = path.join(dir, 'stuck.test.mjs');
    // A child that, like the server, waits on stdin until it closes.
    fs.writeFileSync(
      file,
      [
        "import assert from 'node:assert/strict';",
        "import { test } from 'node:test';",
        `import { lspChild } from ${JSON.stringify(pathToFileURL(path.join(root, 'scripts', 'lib', 'lsp-child.mjs')).href)};`,
        "test('fails with the child running', () => { lspChild(['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'pipe', 'inherit'] }); assert.fail('as an assertion would'); });",
        "test('times out with the child running', { timeout: 200 }, async () => { lspChild(['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'pipe', 'inherit'] }); await new Promise(() => {}); });",
        '',
      ].join('\n'),
    );
    // Without lspChild's kill this run never ends; the timeout only stops a hang. NODE_TEST_CONTEXT would make the
    // inner run report to this one instead of printing its own results and exit code.
    const { NODE_TEST_CONTEXT, ...env } = process.env;
    const r = spawnSync(process.execPath, ['--test', file], { encoding: 'utf8', env, timeout: 30_000, killSignal: 'SIGKILL' });
    assert.equal(r.error?.code, undefined, `the run hung:\n${r.stdout}`);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /not ok 1 - fails with the child running/);
    assert.match(r.stdout, /not ok 2 - times out with the child running/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
