// `portable-doc lsp --stdio` as a test's child process, killed when the test that started it ends, pass or fail.
// A test that fails an assertion mid-session never sends shutdown and exit, so the server it started waits on stdin
// for ever; its pipes keep the test file's process alive, and `node --test` (and the check workflow with it) hung
// until the runner's 6 h limit. So every test that starts the server does it through lspChild, and gives itself
// { timeout: LSP_TIMEOUT_MS }, so a server that never answers fails that test in a minute instead of hanging it.
// scripts/lsp-child.test.mjs fails on a test file that spawns `lsp --stdio` itself or leaves a test without the timeout.
import { spawn } from 'node:child_process';
import { after } from 'node:test';

/** Each lsp test's limit: a session that takes longer is stuck, not slow (the slowest takes a few seconds). */
export const LSP_TIMEOUT_MS = 60_000;

/**
 * spawn(process.execPath, args, options), with the child killed when the running test ends. node:test's after(),
 * called while a test runs, is that test's own after hook (as t.after); called outside one, it runs when the file's
 * tests end. Killing a child that already exited does nothing, so a test that stops its server cleanly is unchanged.
 */
export function lspChild(args, options) {
  const child = spawn(process.execPath, args, options);
  after(() => child.kill());
  return child;
}
