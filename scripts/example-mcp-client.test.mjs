import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BIN, checkDoc } from '../examples/mcp-client/src/client.mjs';
import { HANG_MS } from './lib/hang.mjs';

// The MCP client example, run against the workspace server so the example cannot rot. The
// client's own 5 s limit is for people; here a reply may take as long as the hang deadline.

const CLIENT = fileURLToPath(new URL('../examples/mcp-client/src/client.mjs', import.meta.url));
const starter = JSON.parse(fs.readFileSync(new URL('./playground/starter.json', import.meta.url), 'utf8'));
const broken = JSON.parse(fs.readFileSync(new URL('../fixtures/broken/mixed-three-codes.json', import.meta.url), 'utf8'));
const gone = (pid) => assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' }, `the server ${pid} is still running`);

test('the client starts the workspace server', () => {
  assert.equal(fs.realpathSync(BIN), fs.realpathSync(fileURLToPath(new URL('../packages/mcp/bin/portable-doc-mcp.mjs', import.meta.url))));
});

test('the starter validates over stdio, tools/list names validate and lint, and the server is gone after', async () => {
  const { tools, errors, problems, pid } = await checkDoc(starter, { timeout: HANG_MS });
  assert.ok(tools.includes('validate') && tools.includes('lint'), `tools: ${tools.join(', ')}`);
  assert.deepEqual(errors, []);
  assert.ok(Array.isArray(problems), 'a valid doc is linted');
  gone(pid);
});

test('a broken doc gives its three codes with their pointers, and is not linted', async () => {
  const { errors, problems, pid } = await checkDoc(broken.doc, { timeout: HANG_MS });
  assert.deepEqual(errors.map(({ code, path }) => ({ code, path })), broken.expect);
  assert.deepEqual(problems, []);
  gone(pid);
});

test('npm start prints each error with its pointer and exits 1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-client-'));
  const file = path.join(dir, 'broken.json');
  fs.writeFileSync(file, JSON.stringify(broken.doc));
  try {
    const run = spawnSync(process.execPath, [CLIENT, file], { encoding: 'utf8', env: { ...process.env, MCP_CLIENT_TIMEOUT_MS: String(HANG_MS) }, timeout: HANG_MS });
    assert.equal(run.status, 1, run.stderr);
    for (const { code, path: at } of broken.expect) assert.match(run.stdout, new RegExp(`^error ${at} ${code}: `, 'm'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
