import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { configFor } from './client-config.js';

const BIN = fileURLToPath(new URL('bin/portable-doc-mcp.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { input: '', encoding: 'utf8', timeout: 10_000 });

test('--config claude and cursor print an mcpServers block starting this bin with node, and name the file on stderr', () => {
  for (const [client, file] of [['claude', /claude_desktop_config\.json/], ['cursor', /\.cursor\/mcp\.json/]]) {
    const { status, stdout, stderr } = run('--config', client);
    assert.equal(status, 0, client);
    const entry = JSON.parse(stdout).mcpServers['portable-doc'];
    assert.equal(entry.command, 'node', client);
    assert.match(entry.args.at(-1), /bin[\\/]portable-doc-mcp\.mjs$/, client);
    assert.equal(entry.args.length, 1, client);
    assert.match(stderr, file, client);
  }
});

test('--config vscode prints a servers block with type stdio', () => {
  const { status, stdout, stderr } = run('--config', 'vscode');
  assert.equal(status, 0);
  const json = JSON.parse(stdout);
  assert.equal(json.mcpServers, undefined);
  const entry = json.servers['portable-doc'];
  assert.equal(entry.type, 'stdio');
  assert.equal(entry.command, 'node');
  assert.match(entry.args.at(-1), /bin[\\/]portable-doc-mcp\.mjs$/);
  assert.match(stderr, /\.vscode\/mcp\.json/);
});

test('--config with another client, or none, exits 2 naming claude, cursor and vscode', () => {
  for (const args of [['--config', 'emacs'], ['--config'], ['--config', 'constructor']]) {
    const { status, stdout, stderr } = run(...args);
    assert.equal(status, 2, args.join(' '));
    assert.equal(stdout, '', args.join(' '));
    for (const name of ['claude', 'cursor', 'vscode']) assert.match(stderr, new RegExp(name), args.join(' '));
  }
});

test('configFor gives undefined for an unknown client', () => {
  assert.equal(configFor('emacs', '/x/bin/portable-doc-mcp.mjs'), undefined);
  assert.deepEqual(configFor('claude', '/x/b.mjs'), { mcpServers: { 'portable-doc': { command: 'node', args: ['/x/b.mjs'] } } });
});
