#!/usr/bin/env node
import { main } from '../index.js';
import { utf8Text, writeWords } from '../shared.js';

// With `max` (--stdin-filename), reading stops and is refused once stdin holds more bytes than that.
const readStdin = async (max = Infinity) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    if ((size += chunk.length) > max) throw Object.assign(new Error('too big'), { code: 'TOO_BIG' });
    chunks.push(chunk);
  }
  return utf8Text(Buffer.concat(chunks));
};
// A reader that stops early (`| head`, a pager quit) closes stdout. The rest of
// the output is dropped, quietly, and the command still exits with its own code:
// a doc that fails validate exits 1 under `| head` too. Any other error on stdout
// is a failure.
let stdoutClosed = false;
process.stdout.on('error', (error) => {
  if (error.code === 'EPIPE') {
    stdoutClosed = true;
    return;
  }
  process.stderr.write(`portable-doc: cannot write to stdout: ${writeWords(error)}\n`);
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
