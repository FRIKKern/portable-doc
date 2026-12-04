# AGENTS.md

Lead with a picture, then the fewest words that carry the point.

## Where things live

```
work + status ─► Barkpark tasks (bp)      goal: task-88d88a6e15e5a2eb, milestones R0–R7
plan + steps  ─► Paper /papers/portabledoc-plan
why           ─► docs/decisions/NNNN-*.md (supersede, never edit)
what "works"  ─► JOURNEYS.md (F01–F05, E01–E12)
how good      ─► QUALITY.md (the bar, Z1–Z10)
the format    ─► SPEC.md; until R4.2 the source is Barkpark api/lib/barkpark/portable_doc/
```

## Loop

1. `bp task next <worker>`, or claim the step you were given.
2. Work in a git worktree; the main checkout stays on `main`.
3. One step per branch, named in the commit: `R1.3: …`.
4. `npm run check` before every commit. The [check workflow](.github/workflows/check.yml) runs it again on every push to `main` and every PR; a red `main` is fixed first.
5. Before you push, run `npm run fences`; it runs the repo-wide scans CI runs.
6. Close with evidence: what ran, where to see it, screenshots for anything visible.

## Rules

- **Unrun means unrun.** Never report a check you didn't run.
- **Nobody signs off their own journey.**
- **No skip-pass.** A check with nothing to check fails (Z8).
- **Barkpark stays the source** of each piece until its flip (Z9). Change it there first.
- **`spec/`, `goldens/`, `conformance/` and `packages/editor/` are written only by the sync** (`sync/barkpark` PRs, [0003](docs/decisions/0003-pull-sync.md), [0012](docs/decisions/0012-editor-copy-by-sync.md)). `npm run check` fails on a hand edit.
- **A new import format is one new file**, `packages/text/formats/<id>.js` (a `@portable-doc/text` reader) or `packages/cli/import-formats/<id>.js`, exporting `format` with its `help` and `sample` ([CONTRIBUTING](CONTRIBUTING.md#adding-an-import-format)), beside its reader and tests. Never list it by hand: not in `import-formats.js`, not as a root export or `index.d.ts` entry of `@portable-doc/text` (so no NOT_A_WRITER pin), not in import `--help`, not in the MCP or text README format lists (generated on main). `import-formats-folder.test.mjs` fails on a format listed by hand.
- **A new writer is one new file**, `packages/text/writers/<name>.js` (a `@portable-doc/text` writer: its render `format` and its `registry` writers) or `packages/cli/render-formats/<name>.js`, exporting `writer` ([CONTRIBUTING](CONTRIBUTING.md#adding-a-writer)). Never list it by hand: not in `formats.js`, `text-formats.js` or `scripts/lib/writers.mjs`, not as a root export or `index.d.ts` entry of `@portable-doc/text`, not in render's README section or the text README's formats table (generated on main), and not in a writers-keep test's tables: its losses (`unread`, `excused`, …) go in the `keeps` its own file exports. `writers-folder.test.mjs` fails on a writer listed by hand.
- **No secrets** in prompts, files or output. **Fixtures are synthetic.**
- **Ask before pushing** or anything destructive.
- **Trial until 2026-11-09 overrides these rules:** [0008](docs/decisions/0008-review-trial.md).
