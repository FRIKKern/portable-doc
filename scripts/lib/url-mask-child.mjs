// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// The only accepted stdout is one passing node:test dot. Wait for exit and
// EOF on both pipes. Never echo child output, errors, warnings or stacks.
// fd 3 carries only completion or the numeric reproduction record, never a caught value.
export function runProbes(file, ...args) {
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const child = spawnSync(process.execPath, ['--test-reporter=dot', fileURLToPath(file), '--mask-worker', ...args],
    { env, stdio: ['ignore', 'pipe', 'pipe', 'pipe'], timeout: 60000 });
  const record = child.output?.[3];
  if (child.status === 0 && child.stdout?.equals(Buffer.from('.\n')) && child.stderr?.length === 0 && record?.equals(Buffer.from('complete'))) return;
  if (record?.equals(Buffer.from('zero reach'))) assert.fail('seed 0x3653 zero reach: empty URL grammar');
  const safe = record?.toString().match(/^(I1|I2|threw) (\d{1,6}) (\d{1,2}) (shrunk|last safe selection) ([\d,;]{1,48})$/);
  if (safe?.[3] === '91')
    assert.fail('seed 0x3653 reader CPU growth for 512 to 2048 fields: ' + Number(safe[2]) / 1000 + 'x (limit 6x)');
  const detail = safe ? `${safe[1]} case ${safe[2]} production ${safe[3]}, ${safe[4]} [hidden] ${safe[5]}`
    : 'probe failed, incomplete or unexpected output';
  const seed = { 72: '0x3673cafe', 76: '0xd3a71b6c', 77: '0xdec20a57', 78: '0x7a11b00c', 79: '0xd1ff0b17', 81: '0x5e173673', 82: '0xadd53673', 84: '0x3687c0de', 85: '0xa176c0de', 86: '0x3687f17e', 87: '0x7a50cafe', 88: '0x701dbeef', 89: '0x6a3687e1' }[safe?.[3]] ?? '0x3653';
  assert.fail('seed ' + (safe?.[3] === '90' ? '0x71b3687e' : seed) + ' ' + detail);
}
