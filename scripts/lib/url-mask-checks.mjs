// SPDX-License-Identifier: Apache-2.0
// Independent of the grammar and production. Each invocation checks ONE
// occurrence in original UTF-16 coordinates. Never pool equal fields.
import assert from 'node:assert/strict';
import { requireInvariant } from './url-mask-diagnostics.mjs';

function positions(size, spans) {
  const bits = new Uint8Array(size);
  let end = 0;
  for (const [a, b] of spans) {
    assert.ok(Number.isInteger(a) && Number.isInteger(b) && end <= a && a < b && b <= size, 'invalid span');
    bits.fill(1, a, b);
    end = b;
  }
  return bits;
}

export function protection(sample, before, candidate, complete = true) {
  const { source, owners, separators, neighbours } = sample;
  const prior = positions(source.length, before);
  const now = positions(source.length, candidate.hidden);
  const owner = new Uint32Array(source.length);
  positions(source.length, owners);
  for (const [i, [a, b]] of owners.entries()) owner.fill(i + 1, a, b);
  for (let i = 0; i < source.length; i++) requireInvariant(!prior[i] || now[i], 'I1');
  if (candidate.added) {
    const delta = positions(source.length, candidate.added);
    for (let i = 0; i < source.length; i++) requireInvariant(!!delta[i] === !!(now[i] && !prior[i]), 'I2');
    for (const [a, b, id] of candidate.added)
      for (let i = a; i < b; i++) requireInvariant(id > 0 && owner[i] === id, 'I2');
  }
  for (const [a, b] of candidate.hidden) {
    let token = 0;
    for (let i = a; i < b; i++) {
      if (prior[i]) token = 0; // Subtract old coverage, even across a field boundary.
      else {
        token ||= owner[i];
        requireInvariant(token && token === owner[i], 'I2');
      }
    }
  }
  for (const [a, b] of [...separators, ...neighbours])
    for (let i = a; i < b; i++) assert.ok(prior[i] || !now[i], 'visible neighbour lost');
  if (complete) for (const [a, b] of owners)
    for (let i = a; i < b; i++) assert.ok(now[i], 'planted secret visible');
  let text = '', from = 0;
  if (candidate.added) {
    const delta = positions(source.length, candidate.added);
    for (let i = 0; i < source.length; i++) requireInvariant(!!delta[i] === !!(now[i] && !prior[i]), 'I2');
    for (const [a, b, id] of candidate.added)
      for (let i = a; i < b; i++) requireInvariant(id > 0 && owner[i] === id, 'I2');
  }
  for (const [a, b] of candidate.hidden) {
    text += source.slice(from, a) + '(hidden)';
    from = b;
  }
  assert.ok(candidate.shown === text + source.slice(from), 'bytes disagree with spans');
}
