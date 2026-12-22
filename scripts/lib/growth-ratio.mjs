// How much more CPU a larger input costs, as a ratio, for the scaling tests (decision 0020). Each test keeps its
// own bar (6x for a 4x larger input: linear reads 4x, quadratic 16x); this only reads the ratio.
//
// A runner's noise lives in time, not in the input: a slow spell, a busy neighbour on the same core, a
// collection. So the two sizes are timed in pairs, a run at each size back to back, and each pair gives its own
// ratio: a spell that lasts the pair slows both runs and cancels out. The order alternates pair by pair, so a
// drift inside a pair counts once each way, and the median of the pairs drops a pair that a spell split.
//
// The reading before took each size on its own (the median of 5, or the fastest of 7) and divided the two. The
// small runs and the large runs then met different moments of the runner, and nothing cancelled: on GitHub's
// ubuntu runners, on importer shapes that are linear, the median of 5 read up to 6.23x and the fastest of 7 up
// to 7.44x. 7 pairs read at most 5.16x on the same runs.
//
// measure(n) runs the work at size n once and returns the CPU it took (scripts/lib/thread-cpu.mjs's clock).

/** The median of an odd-length list. */
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

/** Pairs per reading. Decision 0020 measured 5, 7 and 9 on GitHub's ubuntu runners: 7 never read 6x on linear code. */
export const PAIRS = 7;

/**
 * The CPU of `measure(large)` over that of `measure(small)`: the median of `pairs` ratios, each of one run at
 * `small` and one at `large` back to back, the order alternating. `pairs` is odd, so the median is one pair's.
 */
export function growthRatio(measure, small, large, pairs = PAIRS) {
  if (!(small > 0) || !(large > small)) throw new RangeError(`growthRatio: ${large} is not larger than ${small}`);
  if (!Number.isInteger(pairs) || pairs < 1 || pairs % 2 === 0) throw new RangeError(`growthRatio: pairs must be an odd whole number, not ${pairs}`);
  const ratios = [];
  inPairs(() => measure(small), () => measure(large), pairs, ({ first: smallRun, second: largeRun }) => {
    // A run that measured no CPU checked nothing (Z8): it fails rather than reading as 0x or Infinity.
    if (!(smallRun > 0) || !(largeRun > 0)) throw new RangeError(`growthRatio: a run measured ${smallRun > 0 ? largeRun : smallRun} CPU`);
    ratios.push(largeRun / smallRun);
  });
  return median(ratios);
}

/** Pairs in the second reading growthOver takes. */
export const AGAIN = 21;

/**
 * growthRatio's reading, judged against a test's own `bar`: under it, that is the answer. At the bar or over, a
 * fresh reading of AGAIN pairs is the answer, whatever the first was, so one odd reading is not taken for growth and
 * growth is read twice. Both are given to `say`, which prints them. The bar is the test's own and does not move.
 *
 * 7 pairs do read 6x on linear code, now and then, on any shape: on GitHub's ubuntu runners 3 of 2,656 readings in
 * fresh processes did, so a test of 15 shapes failed about once in 60 runs. After the 34 first readings of 5x or
 * more there, 21 fresh pairs read at most 4.41x.
 */
export function growthOver(bar, measure, small, large, say = console.log) {
  if (!(bar > 0)) throw new RangeError(`growthOver: ${bar} is no bar`);
  const ratio = growthRatio(measure, small, large);
  if (ratio < bar) return ratio;
  const again = growthRatio(measure, small, large, AGAIN);
  say(`growthOver: ${ratio.toFixed(2)}x from ${PAIRS} pairs, at the bar of ${bar}x or over; ${again.toFixed(2)}x from ${AGAIN} fresh ones, which counts`);
  return again;
}

/**
 * `pairs` pairs of runs, `first()` and `second()` back to back, the order alternating: first then second in the
 * 1st, 3rd, 5th… pair, second then first in the others, so a drift inside a pair counts once each way. Returns
 * [{ first, second }], what each returned, in pair order; `each`, when given, sees each pair as it ends.
 * growthRatio pairs a small and a large input with it; scripts/rerun-guard.mjs pairs a test's run on a change's
 * base and on its head (decision 0024).
 */
export function inPairs(first, second, pairs = PAIRS, each = () => {}) {
  if (!Number.isInteger(pairs) || pairs < 1 || pairs % 2 === 0) throw new RangeError(`inPairs: pairs must be an odd whole number, not ${pairs}`);
  const out = [];
  for (let pair = 0; pair < pairs; pair++) {
    let a;
    let b;
    if (pair % 2 === 0) {
      a = first();
      b = second();
    } else {
      b = second();
      a = first();
    }
    out.push({ first: a, second: b });
    each(out[pair], pair);
  }
  return out;
}
