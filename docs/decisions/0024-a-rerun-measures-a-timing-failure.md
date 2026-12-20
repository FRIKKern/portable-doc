# 0024 A rerun measures a timing failure on base and head

Date: 2026-12-20 · Status: accepted · Builds on [0020](0020-growth-ratio-from-paired-runs.md)

```
before                                         after
attempt 1: a growth test reads 6.20x  ─► red    attempt 1: a growth test reads 6.20x  ─► red
Re-run failed jobs                              Re-run failed jobs
attempt 2: it reads 5.4x  ─► green              attempt 2: the guard times that test on base and head,
                                                  7 pairs back to back on one runner
                                                  head fails more than base, or most runs  ─► red
                                                  head no worse than base                    ─► goes on
```

## Context

A speed or growth test that reads over its bar is measured on both commits, never rerun away. That rule has stood since 14 December, when a rerun let a real per-block slowdown onto `main` and kept it red for 2 h 35 min. It was only words. From 15 to 18 December, by the fleet's own count, 15 runs of the check went green on a rerun after a speed or growth test failed in the first attempt. In [run 50139923076](https://github.com/FRIKKern/portable-doc/actions/runs/50139923076), [run 50192577310](https://github.com/FRIKKern/portable-doc/actions/runs/50192577310) and [run 50234096474](https://github.com/FRIKKern/portable-doc/actions/runs/50234096474), one shard failed and its rerun passed; in the first, `raw-text-blocks`' census v2 F test read 6.20x against its 6x bar. Each green rerun hid a reading nobody measured: either the change was slower, or the test read over its bar on unchanged code and needed fixing (as #3706 later did for one census v2 F shape).

A test near its bar passes some runs and fails others. One more pass says nothing about which commit is slower.

## Decision

- **Every test shard runs `scripts/rerun-guard.mjs` before its tests.** On a first attempt it prints one line and stops: no API call, no install. Normal runs pay nothing more.
- **On a rerun it reads what failed before.** Through the Actions API (`actions: read`), it reads the logs of the same shard in every earlier attempt of the run, and takes each top-level test that failed there.
- **A timing test is one in a timing test file**: a file that imports `scripts/lib/growth-ratio.mjs`, `cpu-budget.mjs`, `thread-cpu.mjs` or `cpu-reference.mjs`, itself or through a helper module. These are the libraries the CPU budgets ([0019](0019-cpu-budgets-in-reference-runs.md)) and the growth ratios ([0020](0020-growth-ratio-from-paired-runs.md)) already use, so a new timing test is covered on the day it lands. No other failure is touched: a browser timeout or a failed download reruns as before.
- **Each failed timing test runs on base and on head**, by its own name, in 7 pairs back to back on the same runner, the order alternating. This is `inPairs` from `scripts/lib/growth-ratio.mjs`, the pairing `growthRatio` reads its ratio with. Base is the pull request's base, or the commit before the push to `main`, or else the first parent of the commit under test. It is checked out beside the tree, installed with `npm ci`, and gets the React build the shard has.
- **Each run is the test's own verdict at its own bar.** The rerun fails when head fails more runs than base, or more than half of its 7. Base failing as often as head means the runner is slow, not the change: the log says so, and the rerun goes on to the tests. A test new on head has no base reading, so any failure on head fails.
- **It fails rather than pass unmeasured** (Z8): a log it cannot read, a base it cannot install, or a test that does not run on head fails the rerun and names why.
- A third attempt reads the first two, so rerunning a red guard measures again. It cannot skip the measurement.

## Cost

Nothing on a first attempt, or on a rerun after a failure that is not a timing test. A rerun after a timing failure pays for one `npm ci` and React build of base, then 14 runs of each failed test, alone on the runner: about 3 minutes for a 9-second growth test. The step stops at 40 minutes, and a rerun's job at 70 instead of 30.

## Why this is not loosening (0013)

No bar, size or step changes. A first attempt is judged exactly as before, and a rerun now has to pass more than it did.

## Considered

- **Fail every rerun of a shard that failed a timing test.** Rejected: a slow runner on unchanged code would block the change, and nothing would show whether the code or the runner was slow. Base and head on one runner answer that.
- **Measure every timing test on every rerun.** Rejected: hundreds of files use a CPU budget, so every rerun would cost several times a shard.
- **Upload the failed tests as an artifact.** Rejected: the log already names each failed test and its file, and an artifact would cost every red run an upload.
