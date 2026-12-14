// THROWAWAY (measurement only, never merged): synthetic linear, 3x-linear and quadratic shapes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { threadMicros } from '../../scripts/lib/thread-cpu.mjs';
import { build, copies, noise, sinkValue, spin } from './test/growth-diag.mjs';

const shapes = [
  ['linear', (n) => threadMicros(() => spin(n * 20000))],
  ['linear x3', (n) => threadMicros(() => spin(n * 60000))],
  ['quadratic', (n) => threadMicros(() => spin(n * n * 40))],
  ['linear alloc', (n) => threadMicros(() => build(n * 400))],
  ['quadratic alloc', (n) => threadMicros(() => copies(n, 40))],
];
test('NOISE synthetic shapes', (t) => {
  for (const [label, measure] of shapes) noise(t, label, measure, 500, 2000, 15);
  assert.ok(Number.isFinite(sinkValue()));
});
