// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MaskingRefused, renderProtected } from '../packages/text/url-mask-map.js';
import { completeProbes, diagnose } from './lib/url-mask-diagnostics.mjs';
import { growthRatio } from './lib/growth-ratio.mjs';
import { threadMicros } from './lib/thread-cpu.mjs';

const copy = n => ['copy', n, n];
const plain = shown => ({ size: shown.length, shown, pieces: [copy(shown.length)] });
const token = (a, b) => ({ layers: [[[a, b]]], matches: [[0, b - a]] });
let reached = 0;
function expect(trace, tokens, shown, hidden, added, omitted = []) {
  const result = renderProtected(trace, tokens);
  assert.notEqual(result, trace);
  assert.deepEqual(result, { shown, hidden, added, omitted });
  reached++;
}

await test('source maps and bounded rendering', () => {
  diagnose('mapping', () => {
    // Decode %5C to backslash and then a JSON escape. Preserve raw spelling.
    const escaped = plain('L%5Cu0041R');
    const inner = { layers: [[[1, 9]], [[0, 3, 1], [3, 8]], [[0, 6, 1]]], matches: [[0, 1]] };
    expect(escaped, [inner], 'L(hidden)R', [[1, 9]], [[1, 9, 1]]);
    // A quoted shell word maps one local match to two owned fragments.
    const joined = { layers: [[[0, 1], [2, 3]]], matches: [[0, 2]] };
    expect(plain("a'b'"), [joined], "(hidden)'(hidden)'", [[0, 1], [2, 3]], [[0, 1, 1], [2, 3, 1]]);
    const shell = { size: 4, shown: 'ab', pieces: [copy(1), ['omit', 1, 0], copy(1), ['omit', 1, 0]] };
    expect(shell, [joined], '(hidden)(hidden)', [[0, 1], [2, 3]], [[0, 1, 1], [2, 3, 1]], [[1, 2], [3, 4]]);
    // The rendered key is all the renderer sees. A removed link stays absent.
    const key = { size: 5, shown: 'new:V', pieces: [['unit', 2, 3], ['insert', 0, 1], copy(1), ['omit', 2, 0]],
      marker: '[redacted secret]' };
    expect(key, [token(2, 5)], 'new:[redacted secret]', [[2, 3]], [[2, 3, 1]], [[3, 5]]);
    expect(key, [token(0, 2)], '[redacted secret]:V', [[0, 2]], [[0, 2, 1]], [[3, 5]]);
    const old = { size: 5, shown: 'a(hidden)b', pieces: [copy(1), ['mask', 3, 8], copy(1)] };
    expect(old, [token(0, 5)], '(hidden)', [[0, 5]], [[0, 1, 1], [4, 5, 1]]);
    expect(old, [token(0, 2), token(3, 5)], '(hidden)(hidden)(hidden)',
      [[0, 1], [1, 4], [4, 5]], [[0, 1, 1], [4, 5, 2]]);
    expect(plain('ab'), [token(0, 1), token(1, 2)], '(hidden)(hidden)', [[0, 1], [1, 2]], [[0, 1, 1], [1, 2, 2]]);
    expect(plain('abcd'), [{ ...token(0, 4), matches: [[1, 4], [0, 2], [1, 4]] }], '(hidden)', [[0, 4]], [[0, 4, 1]]);
    expect(plain('(hidden)'), [], '(hidden)', [], []);
    expect({ size: 7, shown: '', pieces: [['omit', 7, 0]] }, [token(0, 7)], '', [], [], [[0, 7]]);
  });

  diagnose('refusal', () => {
    const refusal = code => e => e instanceof MaskingRefused && e.code === code &&
      e.message === 'URL masking could not finish' && !('cause' in e);
    const pair = plain('\\ud83e\\udd5d');
    expect(pair, [{ layers: [[[0, 12, 2]]], matches: [[0, 2]] }], '(hidden)', [[0, 12]], [[0, 12, 1]]);
    for (const invalid of [
      [pair, [{ layers: [[[0, 12, 2]], [[0, 1]]], matches: [] }]],
      [pair, [{ layers: [[[0, 12, 2]]], matches: [[0, 1]] }]],
      [pair, [token(0, 2), token(1, 3)]], [pair, [token(0, 13)]],
      [pair, [{ layers: [[[0, 3], [2, 4]]], matches: [] }]],
      [pair, [{ layers: [[[0, 1]]], matches: [[0, 2]] }]],
      [{ ...pair, marker: 'arbitrary' }, []], [{ ...pair, pieces: [['mask', 12, 12]] }, []],
      [{ ...pair, pieces: [copy(11)] }, []], [{ ...pair, pieces: [['unit', 12, 12]] }, [token(0, 1)]],
    ]) {
      assert.throws(() => renderProtected(...invalid), refusal('masking_boundary'));
      reached++;
    }
    assert.throws(() => renderProtected({ size: 2_000_001, shown: '', pieces: [] }, []), refusal('masking_limit'));
    assert.throws(() => renderProtected(pair, [token(0, 12)], 1), refusal('masking_limit'));
    assert.throws(() => renderProtected(pair, [{ layers: Array(33).fill([[0, 1]]), matches: [] }]), refusal('masking_limit'));
  });

  // Warm both sizes and amortize short CPU disturbances over equal batches.
  // Keep the seven alternating pairs, 4× step and 6× bar (decision 0020).
  const ratio = diagnose('map work row 201', () => {
    const measure = n => {
      const value = plain('x'.repeat(n));
      const tokens = [{ layers: [[[0, n]]], matches: Array(n).fill([0, n]) }];
      return threadMicros(() => {
        for (let i = 0; i < 32; i++) assert.equal(renderProtected(value, tokens).shown, '(hidden)');
      });
    };
    measure(4096);
    measure(16384);
    return growthRatio(measure, 4096, 16384);
  });
  // A budget failure has its own numeric record, separate from data checks.
  diagnose('map growth row 202', () => {
    assert.ok(ratio > 0 && ratio <= 6);
    reached++;
  });
});
assert.equal(reached, 23, 'missing map probes');
completeProbes();
