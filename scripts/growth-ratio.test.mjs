// Pins how the scaling tests read a larger input's CPU (scripts/lib/growth-ratio.mjs, decision 0020): the
// arithmetic on made-up times, then real CPU on synthetic work of known shape, wherever the check runs. A
// linear shape reads under the tests' 6x bar, a constant-factor slowdown too (it is no worse a shape), and a
// quadratic one reads far over it, so the reading hides no square.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AGAIN, PAIRS, growthOver, growthRatio, inPairs } from './lib/growth-ratio.mjs';
import { threadMicros } from './lib/thread-cpu.mjs';

test('the ratio is the median, over the pairs, of the large run over the small one', () => {
  assert.equal(growthRatio((n) => 3 * n, 500, 2000), 4);
  assert.equal(growthRatio((n) => n * n, 500, 2000), 16);
  assert.equal(growthRatio((n) => n * n, 1000, 2000, 3), 4);
  // One run caught in a slow spell (the 3rd: the second pair's large run) moves that pair only.
  let calls = 0;
  assert.equal(growthRatio((n) => (++calls === 3 ? 30 * n : n), 500, 2000), 4);
  // Pairs alternate: small then large, then large then small.
  const order = [];
  growthRatio((n) => (order.push(n), n), 1, 2, 3);
  assert.deepEqual(order, [1, 2, 2, 1, 1, 2]);
});

test('growthOver reads again, from more pairs, only when the first reading is at the bar or over, and that one counts', () => {
  // `first` is what the large run costs over the small in the first reading, `then` in every run after it.
  const read = (first, then) => {
    let runs = 0;
    const said = [];
    const ratio = growthOver(6, (n) => (++runs, n === 1 ? 1 : runs <= 2 * PAIRS ? first : then), 1, 4, (line) => said.push(line));
    return { ratio, runs, said };
  };
  assert.deepEqual(read(4, 99), { ratio: 4, runs: 2 * PAIRS, said: [] });
  assert.deepEqual(read(5.99, 99), { ratio: 5.99, runs: 2 * PAIRS, said: [] });
  assert.deepEqual(read(6, 4.1), { ratio: 4.1, runs: 2 * (PAIRS + AGAIN), said: ['growthOver: 6.00x from 7 pairs, at the bar of 6x or over; 4.10x from 21 fresh ones, which counts'] });
  assert.equal(read(6.8, 6.1).ratio, 6.1);
  assert.match(read(6.8, 6.1).said[0], /6\.80x from 7 pairs.*6\.10x from 21/);
  // Growth is read twice and stays over: a square, n to the power of 1.5, and linear work with a square in it.
  assert.equal(growthOver(6, (n) => n * n, 500, 2000), 16);
  assert.equal(growthOver(6, (n) => n ** 1.5, 500, 2000), 8);
  assert.ok(growthOver(6, (n) => n + (n * n) / 1000, 500, 2000) > 7);
  assert.throws(() => growthOver(0, (n) => n, 500, 2000), /is no bar/);
});

test('inPairs runs the two back to back, the order alternating, and returns each pair in order', () => {
  const order = [];
  let n = 0;
  const seen = [];
  const out = inPairs(() => (order.push('a'), ++n), () => (order.push('b'), ++n), 3, (pair, i) => seen.push([i, pair.first, pair.second]));
  assert.deepEqual(order, ['a', 'b', 'b', 'a', 'a', 'b']);
  assert.deepEqual(out, [{ first: 1, second: 2 }, { first: 4, second: 3 }, { first: 5, second: 6 }]);
  assert.deepEqual(seen, [[0, 1, 2], [1, 4, 3], [2, 5, 6]]);
  assert.equal(inPairs(() => 0, () => 0).length, 7);
  assert.throws(() => inPairs(() => 0, () => 0, 2), /pairs must be an odd/);
});

test('a large size no larger than the small, an even count of pairs, or a run of no CPU is refused', () => {
  assert.throws(() => growthRatio((n) => n, 500, 500), /not larger/);
  assert.throws(() => growthRatio((n) => n, 0, 2000), /not larger/);
  assert.throws(() => growthRatio((n) => n, 500, 2000, 4), /pairs must be an odd/);
  assert.throws(() => growthRatio(() => 0, 500, 2000), /measured 0 CPU/);
});

// Synthetic work of a known shape: a chain of multiplications. It allocates nothing, so no collection blurs the shape.
let sink = 0;
function spin(iterations) {
  let x = sink | 0;
  for (let i = 0; i < iterations; i++) x = (Math.imul(x, 1103515245) + 12345) | 0;
  sink = x;
}
const timed = (work) => (n) => threadMicros(() => work(n));

test('linear work and a constant-factor slowdown read under 6x; quadratic work reads over 10x', (t) => {
  const shapes = [
    ['linear', timed((n) => spin(20000 * n)), 'under'],
    ['linear, 3x slower', timed((n) => spin(60000 * n)), 'under'],
    ['quadratic', timed((n) => spin(40 * n * n)), 'over'],
  ];
  for (const [name, measure, side] of shapes) {
    measure(500);
    const ratio = growthOver(6, measure, 500, 2000);
    t.diagnostic(`${ratio.toFixed(2)}x: ${name}`);
    if (side === 'under') assert.ok(ratio < 6, `${name}: 4x input read ${ratio.toFixed(2)}x CPU`);
    else assert.ok(ratio > 10, `${name}: 4x input read only ${ratio.toFixed(2)}x CPU`);
  }
  assert.ok(Number.isFinite(sink));
});
