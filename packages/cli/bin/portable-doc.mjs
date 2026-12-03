#!/usr/bin/env node
import { main } from '../index.js';

// shared.js loads the doc tools; --version and --help never need it, so it loads on first use.
const shared = () => import('../shared.js');
// Stdin is read up to validate's limit and refused past it, not held whole.
const readStdin = async () => {
  const { MAX_STDIN_BYTES, utf8Text } = await shared();
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_STDIN_BYTES) throw Object.assign(new Error('too big'), { code: 'TOO_BIG' });
    chunks.push(chunk);
  }
  return utf8Text(Buffer.concat(chunks));
};
// A reader that stops early (`| head`, a pager quit) closes stdout. The rest of
// the output is dropped, quietly, and the command still exits with its own code:
// a doc that fails validate exits 1 under `| head` too. Any other error on stdout
// is a failure.
let stdoutClosed = false;
process.stdout.on('error', async (error) => {
  if (error.code === 'EPIPE') {
    stdoutClosed = true;
    return;
  }
  process.stderr.write(`portable-doc: cannot write to stdout: ${(await shared()).writeWords(error)}\n`);
  process.exit(2);
});
const write = (stream) => (text) => void (stream === process.stdout && stdoutClosed ? null : stream.write(text));

try {
  process.exitCode = await main(process.argv.slice(2), {
    stdout: write(process.stdout),
    stderr: write(process.stderr),
    readStdin,
    stdinIsTTY: Boolean(process.stdin.isTTY),
    stdoutIsTTY: Boolean(process.stdout.isTTY),
  });
} catch (error) {
  process.stderr.write(`portable-doc: ${error?.message ?? error}\n`);
  process.exitCode = 2;
}
