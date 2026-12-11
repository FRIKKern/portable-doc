# 0018 The sync's check runs where main's does

Date: 2026-12-11 · Status: accepted · Amends [0017](0017-bots-land-through-the-routine-batch.md) · Plan v2 step 1.5

```
before                                            after
sync ─► dispatch check.yml on sync/barkpark        sync ─► dispatch check.yml on sync/barkpark
          │ workflow_dispatch: not push/PR,                  │ workflow_dispatch on refs/heads/sync/barkpark,
          ▼ so ubuntu-latest                                 ▼ USE_STUDIO_RUNNER on: the Studio, as main and PRs
        CPU-budget tests over budget ─► red ─► no merge    green ─► merge
```

## Context

From 2026-12-09 17:19Z to 2026-12-11 every sync run failed, and nothing landed for two days. Each red run failed the same way: the CPU-budget tests in `packages/text` (`inline-html`, `template-content`, `self-closed-raw`) and `packages/validate` went over budget. None of them reads a synced file. The bytes in sync PR #3131 are the ones #3133 carries at Barkpark `0b088c3b754b`, and `npm run check` passes on them with the official Node 22.23.5 (7891 tests, none failed).

The difference is the runner. `check.yml` sends a push to main, or a PR from this repo, to the Studio when `USE_STUDIO_RUNNER` is true, and sends everything else to `ubuntu-latest`. The sync's check always ran on GitHub's runners: first as `npm run check` inside the sync job, and since 0017 as a `workflow_dispatch` of `check.yml`. The budgets are tuned and watched on the Studio, where every other run of `check` happens.

#3131 also showed no checks on the PR. Its three check runs (`check`, `test 1/2`, `test 2/2`) are on its head commit, yet the PR's and the commit's status rollup were both empty. The bot's PR also started a `pull_request` run of `check.yml`, two seconds after the dispatch. That run waits for approval and has no jobs (`action_required`). The likely reading is that this newer, empty suite for `check.yml` hides the dispatched one. The sync never read that list: it waits on the dispatched run by head sha.

## Decision

- **A `workflow_dispatch` on `refs/heads/sync/barkpark` runs on the Studio** under the same switch as main and PRs. Every other dispatch, and every fork PR, still runs on `ubuntu-latest`.
- This makes red runs rarer, not impossible. A budget test can still go over on a busy Studio: one did on #3133's first run, at a load near 40. The remedy stays 0017's: rerun the failed jobs, and the next hourly sync merges.
- Nothing new can reach the Studio. Only a writer can push `sync/barkpark` or dispatch a workflow, and a writer's own PR already runs there. The Studio's job-started hook already allows `workflow_dispatch`.
- `scripts/check-workflow.test.mjs` pins the new `runs-on` whole, as before. `docs-site.yml` has no `workflow_dispatch` trigger and stays as it was. `scripts/docs-site-workflow.test.mjs` now holds it to `check.yml`'s expression without the new clause.

## Considered

- **Loosen the budgets on GitHub's runners.** Rejected: it excuses a red check (0013 forbids that), and fork PRs would still differ from main.
- **Approve the waiting `pull_request` run.** Rejected: a person would have to do it for every sync, and it would be a second check on the same head.
