# 0024 A rerun measures a timing failure on base and head

Date: 2026-12-20 · Status: accepted · Builds on [0020](0020-growth-ratio-from-paired-runs.md)

```
before                                         after
attempt 1: a growth test reads 6.20x  ─► red    attempt 1: a growth test reads 6.20x  ─► red
Re-run failed jobs                              Re-run failed jobs
attempt 2: it reads 5.4x  ─► green              attempt 2: the guard times that test on base and head,
                                                  7 pairs back to back on one runner
                                                  head fails more than base, or most runs   ─► red
                                                  head takes 1.2x base's time or more       ─► red
                                                  else                                       ─► goes on
```

## Context

A speed or growth test that reads over its bar is measured on both commits, never rerun away. That rule has stood since 14 December, when a rerun of #3142's 6.07x let a real slowdown onto `main`: a constant cost of 35 to 72 % per HTML block, not a square, and `main` stayed red for 2 h 35 min. It was only words. From 15 to 18 December, 22 runs of the check went green on a rerun after a timing test failed in their first attempt (17 without the CPU-reference test). In [run 50139923076](https://github.com/FRIKKern/portable-doc/actions/runs/50139923076), [run 50192577310](https://github.com/FRIKKern/portable-doc/actions/runs/50192577310) and [run 50234096474](https://github.com/FRIKKern/portable-doc/actions/runs/50234096474), one shard failed and its rerun passed; in the first, `raw-text-blocks`' census v2 F test read 6.20x against its 6x bar. Each green rerun hid a reading nobody measured: either the change was slower, or the test read over its bar on unchanged code and needed fixing (as #3706 later did for one census v2 F shape).

A test near its bar passes some runs and fails others. One more pass says nothing about which commit is slower.

## Decision

- **Every test shard runs `scripts/rerun-guard.mjs` before its tests.** On a first attempt it prints one line and stops: no API call, no install. Normal runs pay nothing more.
- **On a rerun it reads what failed before.** Through the Actions API (`actions: read`), it reads the logs of the same shard in every earlier attempt of the run, and takes each top-level test that failed there. An attempt whose job started no step (cancelled before it had a runner) ran no test and has no log, so it is passed over.
- **A timing test is one in a timing test file**: a file that imports `scripts/lib/growth-ratio.mjs`, `cpu-budget.mjs`, `thread-cpu.mjs` or `cpu-reference.mjs`, itself or through a helper module. These are the libraries the CPU budgets ([0019](0019-cpu-budgets-in-reference-runs.md)) and the growth ratios ([0020](0020-growth-ratio-from-paired-runs.md)) already use, so a new timing test is covered on the day it lands. No other failure is touched: a browser timeout or a failed download reruns as before.
- **Each failed timing test runs on base and on head**, by its own name, in 7 pairs back to back on the same runner, the order alternating. This is `inPairs` from `scripts/lib/growth-ratio.mjs`, the pairing `growthRatio` reads its ratio with. Base is the pull request's base, the commit before the push to `main`, or `origin/main` for a dispatched run (the sync's branch, whose parent may be an earlier sync). It is checked out beside the tree, installed with `npm ci`, and gets the React build the shard has.
- **Each run gives two readings**: the test's own pass or fail at its own bar, and the time it took (node's `duration_ms`). The log prints both for base and head in every pair, with head's time over base's.
- **The rerun fails when**
  - head fails more runs than base, or more than half of its runs; or
  - head's time over base's, the median over at least 7 pairs, is **1.2 or more**. A constant slowdown keeps a growth ratio where it was, so it passes every bar; only the time shows it. #3142's 35 to 72 % reads 1.35 or more on a test that is mostly that work. 1.2 sits well above what two runs of the same code read back to back on one runner (see Measured) and well below #3142's cost.
- **From 1.1 to 1.2 it goes on with a warning** that names the test. Below 1.1 the log says head is no slower; with no base reading (a test new on head) it says the two cannot be compared for speed, and any failure on head fails.
- **Pairs pool across reruns.** A rerun of a red guard reads the pairs the earlier reruns printed for the same test and judges them with its own, so rerunning cannot dilute a red reading away.
- **It fails rather than pass unmeasured** (Z8): a log it cannot read, a base it cannot install, a test that does not run on head, or a test on base with fewer than 7 pairs timed on both fails the rerun and names why.

## Limits

- Within one run. A new run, from a new push or even an empty commit, starts again at attempt 1, where the first attempt is judged as before. That run then shows in the pull request's history.
- Time is wall time from `duration_ms`, not thread CPU. The runs are alone on the runner and back to back, so a busy spell slows both sides of a pair, but a test that waits on something other than its own work reads that wait too.
- Only the tests that failed are measured. A slowdown in a test that passed its bar in every attempt is not looked for.

## Cost

Nothing on a first attempt, or on a rerun after a failure that is not a timing test. A rerun after a timing failure pays for one `npm ci` and React build of base, then 14 runs of each failed test, alone on the runner: about 3 minutes for a 9-second growth test. The guard's step stops at 40 minutes; on a rerun the job's limit grows from 30 to 70 minutes for that step alone, and the tests' own step still stops at 30.

## Measured

On GitHub's ubuntu runners, on throwaway drafts that were closed unmerged:

| draft, run | head against base | pairs | head/base time | verdict |
|---|---|---|---|---|
| #3713, [run 50677303015](https://github.com/FRIKKern/portable-doc/actions/runs/50677303015), attempts 2 and 3 | census v2 F with 1.5 times the work: the same shape at half the size, parsed once more. Its growth ratio does not move, and it passes its bar on both | 14 | 1.44x to 1.50x, median 1.46x | red (time) |
| same run | the week 51 test, the same code on both | 14 | 0.97x to 1.09x, median 1.00x | goes on |
| #3710, [run 50671702895](https://github.com/FRIKKern/portable-doc/actions/runs/50671702895), attempt 2 | census v2 F with a square in its measured work | 7 | (head failed 7 of 7 at 6.39x to 9.09x, base 0) | red (bar) |

So the same code read at most 1.09 apart, under the 1.1 warning, and 1.5 times the work read at least 1.44, well over 1.2. The pooled 14 pairs on #3713 came from two reruns of one red guard: the second read the first one's pairs back from its log.

## Why this is not loosening (0013)

No bar, size or step changes. A first attempt is judged exactly as before, and a rerun now has to pass more than it did.

## Considered

- **Fail every rerun of a shard that failed a timing test.** Rejected: a slow runner on unchanged code would block the change, and nothing would show whether the code or the runner was slow. Base and head on one runner answer that.
- **Pass and fail only.** Rejected after review: a constant slowdown, the #3142 case, passes the bar on both commits and would read as "no slower".
- **Red only when every pair reads 1.2 or more.** Rejected for the median: one quiet pair would excuse a real slowdown, and pooled pairs from several reruns would excuse it more often.
- **Measure every timing test on every rerun.** Rejected: hundreds of files use a CPU budget, so every rerun would cost several times a shard.
- **Upload the failed tests as an artifact.** Rejected: the log already names each failed test and its file, and an artifact would cost every red run an upload.
