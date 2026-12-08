import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scaleOptions } from './form-scale.js';

test('omitted scale bounds use the defaults even when a prototype has bounds', () => {
  const scale = Object.assign(Object.create({ min: 4, max: 4 }), { max: 3 });
  assert.deepEqual(scaleOptions(scale), [1, 2, 3]);
  assert.deepEqual(scaleOptions(Object.create({ min: -1, max: 2 })), [1, 2, 3, 4, 5]);
});

test('scale strings read signed leading decimal digits and non-finite bounds use defaults', () => {
  assert.deepEqual(scaleOptions({ min: ' \u00a0-2,5', max: '+1.9' }), [-2, -1, 0, 1]);
  for (const min of [NaN, Infinity, -Infinity, '9'.repeat(400), 1.5]) {
    assert.deepEqual(scaleOptions({ min, max: 2 }), [1, 2]);
  }
});
