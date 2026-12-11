# 0017 Bots land through the routine batch, and the sync runs the required check

Date: 2026-12-11 · Status: accepted · Amends [0001](0001-one-home.md), [0009](0009-sync-merges-itself.md), [0011](0011-sync-merges-by-number.md) and [0013](0013-refused-sync-lands-as-a-careful-pr.md)

```
housekeeping (daily)                                   sync-from-barkpark (hourly)
  generate (read) ─► push job                            sync (read) ─► merge job
    pick the batch: routine/<yesterday> while its          patch checked blob for blob, pushed to sync/barkpark
      PR into main has not merged, else <today>            PR opened or edited
    no batch yet ─► create it from main                    gh workflow run check.yml --ref sync/barkpark
    commit on the batch head ─► bot/housekeeping-<date>    wait for that run at the pushed head
    PR into routine/<date>, label routine                    green ─► merge by number at that head
    never merges                                             red   ─► no merge, one note on the PR, run fails
          │
  morning routine, owner's token: merges the bot PR into the batch ─► the batch's check runs ─► batch merges on green
```

## Context

`main` gets a required status check, `check`. Rulesets on these personal repos cannot exempt GitHub Actions (HTTP 422), so a bot that pushes to `main` or merges without `check` would be blocked. And anything done with the Actions token starts no workflow: a push or PR it makes never gets `check`. Two bots wrote to `main` that way: the housekeeping job pushed its refresh with `[skip ci]`, and the sync merged its own PR on a check it ran inside its own workflow.

## Decision

- **Housekeeping opens a PR into the day's routine batch, `routine/<date>`, with the label `routine`, from `bot/housekeeping-<date>`.** It never pushes to `main` and never merges. The batch is yesterday's (Oslo) while its PR into `main` has not merged, otherwise today's; a missing batch is created from `main`. Only the routine opens the batch PR, with the owner's token, so that PR's check runs.
- **The refresh commit goes on the batch head**, so the PR into the batch holds only the refresh, and a second refresh for the same batch builds on the first. README.md is shared with the routine's news block, so only its timeline block is replaced; the other generated files are copied whole.
- **No `[skip ci]`.** The refresh commit can be the batch's head, and a skip there would skip the batch's check.
- **The README timeline rule in check-docs allows `routine/*` branches of this repo**, and still refuses every other branch.
- **The sync starts `check.yml` on `sync/barkpark` with `workflow_dispatch`**, the one event the Actions token may start a run with, waits for that run at the head it pushed, and merges by number at that head only when it succeeded. The run checks out the branch head, so the required check lands on the very commit the PR merges. The sync's own in-workflow check job is gone: `check.yml` is the check.
- **On red, the sync PR stays open** with one note per head, and the run fails, as before (0009, 0013). A run already at the head is waited for, not started again; to retry a flaky one, rerun its failed jobs and the next hourly sync merges it.
- **The sync keeps the branch head when it already holds the same tree on the same base** (amends 0011's "every run pushes"). The tree is the one checked blob for blob against Barkpark, so the merge still takes only a head whose check passed.

## Depends on

The routine change in barkpark-supervision: build on an existing day branch, merge the bot PRs labelled `routine` into the batch with the owner's token. Until it lands, housekeeping PRs wait unmerged in the batch.
