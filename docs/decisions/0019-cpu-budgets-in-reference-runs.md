# 0019 CPU budgets count in runs of a fixed reference, measured where the check runs

Date: 2026-12-13 · Status: accepted · Amends [0018](0018-sync-check-runs-where-main-does.md)

```
before                                               after
budget in Studio ms                                  budget in Studio ms
past 1.5x: slowdown = reference / 20 ms              past 1.5x: slowdown = reference / 9 ms
  20 ms = a JSON round trip on ubuntu                  9 ms = a frozen markdown parse on the Studio
  ubuntu reads 1.0x, its code runs 2.5x  ─► red        ubuntu reads ~2.5x, its code runs ~2.5x ─► green
cap: 4.5x the budget                                 cap: 4.5x the budget (unchanged)
```

## Context

0018 sent the sync's check to the Studio because the CPU-budget tests failed on GitHub's ubuntu runners. The Studio's runners now have to go: the stub executables the tests write fill its disk and keep macOS's code checks busy. On ubuntu the same tests go over budget, with no change to the code.

Every budget already scaled by the machine's speed (`scripts/lib/cpu-budget.mjs`): past 1.5 times its budget, a run measured a fixed reference and allowed more by how much slower than `REFERENCE_MS` the machine was. Two things were wrong with the yardstick:

- `REFERENCE_MS` was 20 ms, the reference's time on ubuntu, but the budgets were set on the Studio, where it takes 11 to 14 ms. So ubuntu read as "usual speed" and got the Studio's budget in milliseconds.
- The reference was a JSON round trip, which runs mostly inside V8's C++. It read ubuntu as 1.6 times slower than the Studio, while this repository's own code ran 2.53 times slower there (the median of 198 timed tests in the same two checks, `p10` 2.00, `p90` 3.05).

## Decision

- **The reference is a frozen markdown-like parse and render** in plain JavaScript (`scripts/lib/cpu-reference.mjs`). It reads none of the code under test, so a slower parser cannot slow the yardstick that judges it.
- **`REFERENCE_MS` is its time on the Studio**, so a budget means the same number of reference runs on every machine. On the Studio at its usual speed nothing changes: the slowdown reads 1 and the budget is the one it has today.
- **The cap stays 4.5 times the budget** (`HEADROOM` 1.5 times `MAX_SLOWDOWN` 3). A square or a missing cut costs tens to thousands of times its budget, and every scaling test also compares a 4x input with a 1x one on the same machine (16x for a square), so the cap is never the only line.
- **`scripts/cpu-budget.test.mjs` pins the yardstick.** The reference's bytes, what it returns and `REFERENCE_MS` change only together. A slice of the real code (markdown in, validate, markdown out) must cost the same number of reference runs on the machine at hand as on the Studio, within 1.35 times. That test runs wherever the check runs, so it checks both kinds of machine. The JSON round trip would have failed it (1.6 times).
- A slow machine measures the reference once per test file and reuses it; a run over the reused slowdown measures again before it fails.
- The scaling tests in `inline-html`, `template-content`, `self-closed-raw`, `raw-text-blocks` and `tui-surface`, which timed the whole process (its collector threads too), and `validate`'s budget now use the shared thread clock (`scripts/lib/thread-cpu.mjs`). Their bars do not change.

## Measured

| | the Studio | the Air (darwin) | GitHub's ubuntu |
|---|---|---|---|
| repository code, against the Studio | 1 | 1.55x | 2.53x |
| REFERENCE, ms of CPU | 9 (see below) | 12.7 to 14.7 | 18.4 and 25.7 (run 49108804270) |
| the code slice, in REFERENCE runs | 4.2 (pinned) | 3.9 to 4.5 | 4.52 |

The Studio's runners are held while this lands, so its REFERENCE time is not read on the Studio itself. 9 ms is what the other two give: the Air's time over the Air's 1.55, and ubuntu's over ubuntu's 2.53 (8.7 ms). The code ratios are the medians of 198 timed tests, from 9 recent Studio runs of main's check, a run on the Air and a run on ubuntu. Main's first check on the Studio prints the real time (`reference work:` in `scripts/cpu-budget.test.mjs`), and the slice test fails if it is off by more than 1.35 times.

One scaling test read over its bar on ubuntu with no change to the code, as it had before this decision: `template-content`'s long paragraph of `<template>` and `<img>` read 6.10x for a 4x input at 500 to 2000 repetitions (4x on the Air). Like the paragraph above it in that test, it is now measured past the young-heap step, at 8000 to 32000, with the same 6x bar.

## Why this is not loosening (0013)

0013 forbids excusing a red check. Nothing here is excused: every budget and every bar keeps its number, and the cap is the same 4.5 times. What changes is the unit: a budget is now counted in reference runs on the machine at hand, instead of in milliseconds of a machine that is not the one running. A run that is 2.5 times slower on a machine that is 2.5 times slower is the same run. A real regression costs more reference runs on every machine, and fails on every machine.

## Considered

- **Keep the JSON reference and set `REFERENCE_MS` to the Studio's time.** Rejected: it read ubuntu 1.6 times slower when the code ran 2.5 times slower, so tests near their budget still failed there.
- **Time the reference with the code under test** (a real parse). Rejected: a regression in that code would slow the reference too and hide itself.
- **A separate set of budgets for ubuntu.** Rejected: two numbers per test drift apart, and 0018 already rejected loosening per runner.
