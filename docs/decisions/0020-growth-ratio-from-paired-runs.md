# 0020 Scaling tests read the ratio from paired runs

Date: 2026-12-14 · Status: accepted · Builds on [0019](0019-cpu-budgets-in-reference-runs.md)

```
before                                         after
5 runs at 1x, 5 runs at 4x                      7 pairs: a 1x run and a 4x run, back to back
ratio = median(4x runs) / median(1x runs)       ratio = median over the pairs of (4x run / 1x run)
bar: under 6x (linear 4x, quadratic 16x)        bar: under 6x (unchanged), same 4x step
ubuntu, linear code: up to 6.23x  ─► red        ubuntu, linear code: at most 5.16x  ─► green
```

## Context

The importer's scaling tests time an input and one 4 times larger, and fail at 6 times the CPU: linear work reads 4x, a square 16x. On GitHub's ubuntu runners they read close to 6x, and sometimes over it, on code with no slowdown. #3142 changed the reading to the fastest of 7 runs of each size; that read higher still, and was reverted with the rest of #3142 (#3147).

Both readings take each size on its own and divide the two. The 1x runs and the 4x runs then meet different moments of the runner (a slow spell, a busy neighbour on the same core, a collection), and nothing cancels. One quiet 1x run or one slow 4x run is enough to move the ratio.

## Decision

- **The ratio comes from pairs** (`scripts/lib/growth-ratio.mjs`, `growthRatio`): a run at the small size and one at the large size, back to back, give one ratio. A spell long enough to slow both runs cancels out. The order alternates pair by pair, so a drift inside a pair counts once each way. The reading is the median of 7 pairs, so one split pair does not move it.
- **The bar does not change.** Every test keeps its own bar (6x, and 8x where it already was), its sizes and its 4x step. Only the reading of the ratio changes.
- **Every importer scaling test uses it**: `inline-html`, `raw-html-fuzz`, `raw-text-blocks`, `raw-text-foreign`, `self-closed-raw`, `table-import` and `template-content` call `growthRatio` instead of their own loops.
- **`scripts/growth-ratio.test.mjs` pins it**, wherever the check runs: the arithmetic on made-up times, then real CPU on synthetic work of a known shape. Linear work and the same work 3 times slower read under 6x; quadratic work reads over 10x.
- It costs about 1.4 times the CPU of the median of 5 (7 pairs against 5 runs of each size).

## Measured

Two runs of the check on GitHub's ubuntu runners, on main after #3147 (no slowdown in the importer): [run 49275303536](https://github.com/FRIKKern/portable-doc/actions/runs/49275303536) and [run 49279689741](https://github.com/FRIKKern/portable-doc/actions/runs/49279689741), from draft #3148. In each repetition every method read the same shape in the same job, one after another in rotated order, so all of them met the same runner. The full suite ran alongside, as in any check.

| shape (test window) | method | n | min | median | p90 | max |
|---|---|---|---|---|---|---|
| all six importer shapes | median of 5 (main) | 212 | 2.43 | 4.05 | 4.66 | **6.23** |
| | fastest of 7 (#3142) | 212 | 2.86 | 4.21 | 5.00 | **7.44** |
| | **7 pairs (this)** | 212 | 2.81 | 4.10 | 4.56 | **5.16** |
| synthetic linear | 7 pairs | 40 | 3.85 | 3.92 | 4.17 | 4.22 |
| synthetic linear, 3x slower | 7 pairs | 40 | 3.95 | 4.00 | 4.03 | 4.05 |
| synthetic quadratic | 7 pairs | 40 | **15.53** | 15.64 | 15.92 | 16.82 |

Over the 212 readings of linear importer shapes, the median of 5 read 6x or more twice and 5x or more 5 times; the fastest of 7 read 6x or more 6 times and 5x or more 23 times; 7 pairs never read 6x and read 5x or more 4 times. The spread from p10 to p90 is 0.78 with 7 pairs, 1.11 with the median of 5 and 1.07 with the fastest of 7. The six shapes are `template-content`'s 1, 4, 7 and 9 (500 to 2000 repetitions times their scale) and `raw-html-fuzz`'s split shapes 1 and 7 (2000 to 8000). The per-shape table is in the PR that made this decision.

5 and 9 pairs were measured too (run 49279689741, 122 readings each): 5 pairs read at most 5.15x with a wider spread, and 9 pairs at most 5.74x at 1.8 times the median of 5's CPU. Neither did better than 7 for the cost.

## Why this is not loosening (0013)

No bar, size or step changes, and no red run is excused. A square still reads about 16x (at least 15.53x in 40 readings) and a constant-factor slowdown still reads about 4x, as it should: it is the same shape. What changes is that a 4x input is timed against a 1x input at the same moment, so the runner's noise lands on both.

## Considered

- **More runs of each size, read the old way.** Rejected: the two sizes still meet different moments. The fastest of 7 was the widest of all.
- **A window of 4 small runs against one large run, so both last as long; with or without a forced collection before each window.** Measured in run 49275303536 and rejected: max 5.61x and 5.39x, both wider than plain pairs.
- **Scaling by 0019's reference work.** Rejected: both sizes run on the same machine moments apart, so the machine's speed already cancels in the ratio. The noise is within the run, and a reference timed apart from the pair would not see it.
