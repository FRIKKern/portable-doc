# AGENTS.md

Lead with a picture. Keep the words short.

| Need | Source |
|---|---|
| Work and status | Barkpark `bp` goal `task-88d88a6e15e5a2eb` (R0–R7) |
| Plan and steps | Paper `/papers/portabledoc-plan` |
| Decisions | `docs/decisions/NNNN-*.md` — supersede, never edit |
| Acceptance | [Journeys](JOURNEYS.md) F01–F05, E01–E12 · [Quality](QUALITY.md) Z1–Z10 |
| [Format](SPEC.md) | Barkpark `api/lib/barkpark/portable_doc/` until R4.2 |

## One step per branch

1. `bp task next <worker>` or claim the assigned step. Use a worktree. Leave the main checkout on `main`.
2. Run `npm run check` before every commit. Name the step in it (`R1.3: …`). [CI](.github/workflows/check.yml) checks every PR and push to `main`. Fix red `main` first.
3. Ask before pushing or doing anything destructive. Run `npm run fences` before pushing. [0008](docs/decisions/0008-review-trial.md) requires review for risky changes even during the trial (ends 2026-11-09 unless extended by the owner). Only the owner gives owner sign-off.
4. Check `git status --short` for changed and new files. Report each check’s own exit and evidence. Use `&&` so later commands can’t mask failures. Unrun, empty or skipped checks never pass (Z8). Include screenshots for visible changes. Never sign off your own journey.

## Change it at the source

- Barkpark owns each piece until its flip (Z9). Fix it there first. Only `sync/barkpark` PRs write `spec/`, `goldens/`, `conformance/`, `packages/editor/`, `SOURCE.json` and `examples/vscode/portable-doc.schema.json` ([0003](docs/decisions/0003-pull-sync.md), [0012](docs/decisions/0012-editor-copy-by-sync.md)). Hand edits fail the check.
- [Writers](CONTRIBUTING.md#adding-a-writer) export `writer` from `packages/text/writers/<name>.js` or `packages/cli/render-formats/<name>.js`. Keep losses in their own `keeps`.
- For writers and imports, never hand-edit registries, help lists, README tables, pins or `packages/text/index.js` and `index.d.ts`. No package-root exports.
- No secrets in prompts, files or output. Use synthetic fixtures only.

## [Adding an import format](CONTRIBUTING.md#adding-an-import-format)

- Register once in `packages/text/formats/<id>.js` (browser) or `packages/cli/import-formats/<id>.js` (Node). Export only `format` with `help` and `sample`. For required headers, define `root(text, end)` for selection and reject mismatches in the reader too.
- Each file format needs `packages/cli/fixtures/import-claims/<id>.<ending>`. Under `scripts/fixtures/import-secrets/`, add a planted fixture or explain literal input in `as-written.json`. A settings file also needs a line in `scripts/fixtures/import-table.mjs`: how it writes a setting, a value, a command and a note.
- Add focused tests in `packages/<name>/*.test.mjs`. Run them and the registration checks before the full suite.

```sh
node --test packages/cli/import-formats-folder.test.mjs packages/cli/import-formats-order.test.mjs packages/mcp/import-tool-any.test.mjs scripts/import-secrets.test.mjs scripts/import-table.test.mjs
```
