# 0025 A CPU budget reads once more before it fails

Date: 2026-12-24 · Status: accepted · Builds on [0019](0019-cpu-budgets-in-reference-runs.md) and [0020](0020-growth-ratio-from-paired-runs.md)

```
before                                        after
573 ms, allowed 570  ─► red                   573 ms, allowed 570  ─► run the work again, now
                                                over again                       ─► red, both readings named
                                                far less than the first (1/4)    ─► red: not the same work
                                                else                             ─► green, both readings printed
```

## Context

A budget scales with the machine: past 1.5 times its budget, a run is judged by how slow the fixed reference is at that moment (0019). The reference runs just after the work, not during it. When the machine is slow on the work and has recovered when the reference is read, the work looks slow and the machine does not.

In the night to 24 December, three checks went red that way, on code the changes had not touched:

| run of the check | test | read | allowed |
|---|---|---|---|
| [51482607025](https://github.com/FRIKKern/portable-doc/actions/runs/51482607025), attempt 1 | raw HTML labels, `inline-html` | 573 ms | 570 ms |
| [51496556544](https://github.com/FRIKKern/portable-doc/actions/runs/51496556544), `main` | the same | 577 ms | 576 ms |
| [51501814233](https://github.com/FRIKKern/portable-doc/actions/runs/51501814233), attempt 1 | percent-brace wrappers, `podfile-import` | 171 ms | 166 ms |

Growth tests already read again before they fail (`growthOver`), and #3759 gave the raw HTML label test its own second reading. About 1,200 other calls had none.

## Decision

- **One place reads twice**: `readTwice` in `scripts/lib/cpu-budget.mjs`. A reading over what is allowed is taken once more, at once, and fails only when that is over too. The second is judged by the machine's speed measured again then. The failure names both readings; a pass on the second prints both.
- **`underBudget` is built on it**, so every call has it with no change of its own. It returns what the last run returned. #3759's own loop is now one call to `readTwice`.
- **The second run must be the same work.** A fix that edits a doc in place finds nothing left to do the second time, and a square would pass. So `underBudget` takes `before`, which builds the input anew ahead of each run and is not timed. And a second reading under a quarter of the first fails, whatever the budget: a slow moment does not make the same work four times slower.
- **Work that returns a promise** is timed until it settles, and the second run starts only after the first is over. Before, only the part up to its first wait was timed.
- **`withinBudget` judges a number** and cannot read again. The tests that called it on work they can run once more now use `underBudget` or `readTwice`. `perf-budget`, which holds whole commands to a budget on a 2 MB doc, is left as it was and still reads once; `wall-clock` tests `withinBudget` itself.

No budget, `HEADROOM`, `MAX_SLOWDOWN` or `REFERENCE_MS` changes.

## Measured

On a rented 16-core Linux machine with other work on it, with a probe that is not merged:

- **Every call forced to a second reading.** The 384 test files that use the library, 4,520 readings. The second took 0.95 times the first in the middle, and 0.6 to 1.2 times for most (the first run also warms the code up). All of the 3,535 tests pass but two in `scripts/read-twice.test.mjs`, which count the runs and so see the probe.
- **What it found on the way.** Twelve timed fixes edit their doc in place; one read 136 ms and then 2 ms. One reader keeps what it read of the last text: 276 ms and then 36 ms. Two fuzz tests went on with other cases, one test filled a list twice, and four measured the heap around both runs. All are mended, so each run does the same.
- **A planted square is red on both readings.** In the raw HTML label test: 1,813 ms, then 1,670 ms, where 732 and 532 ms are allowed. In two Podfile tests: 416 and 355 ms (292 and 288 allowed), and 3,026 and 2,860 ms (608 and 621 allowed).

## Why this is not loosening (0013)

No bar moves, and no red run is excused: the same work has to fit the same budget, on a reading taken then and there. A square or a missing cut costs its time on every run, so it is over both times. What stops failing is work that fits its budget and met one slow moment.

It does let one thing through that failed before: work whose usual time sits so close to its bar that it is over half the time now fails a quarter of the time, if its readings are independent. Such a slowdown was never what a budget is for (0019), and the printed line shows it.

## Considered

- **Raise `HEADROOM`.** Rejected: every budget would loosen, all the time, for a moment that is rare.
- **Take the median of three every time**, as the raw HTML label test does. Rejected: three times the CPU on every run, and that test's median was over anyway: a slow moment lasts longer than one run.
- **Read the reference before the work too, and allow by the slower.** Rejected: it allows more on every run that is over, and still misses a moment that falls between the two.
- **Rerun the failed shard.** That is what a person does today, and [0024](0024-a-rerun-measures-a-timing-failure.md) then times the test on base and head. It stays for what is over twice.
