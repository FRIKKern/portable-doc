# Contributing

```
bp task (one milestone step) ─► branch + PR here or in the app repo ─► checks green
        ▲                                                                   │
        └── close with evidence: sha, run, screenshot ◄── review by someone else
```

## How we work

- **Work is tracked in Barkpark**, under goal `task-88d88a6e15e5a2eb`. The Barkpark GitHub bridge mirrors it to [FRIKKern/barkpark#24888](https://github.com/FRIKKern/barkpark/issues/24888); the roadmap picture and the README timeline read from there.
- **One step per PR.** Name the step in the title: `R1.3: gen_spec writes blocks.schema.json`.
- **Steps that touch another repo** land there (Barkpark, Barkdown, Barkever, barkpark-studio) and link back to the step's task.
- **Every step has a rollback line** in its PR before it merges (Z5).
- **Evidence on close:** what ran, where to see it, screenshots for anything you can see.
- **`spec/`, `goldens/`, `conformance/` and `packages/editor/` arrive only through `sync/barkpark` PRs.** Fix them in Barkpark; the hourly sync brings them here ([0003](docs/decisions/0003-pull-sync.md), [0012](docs/decisions/0012-editor-copy-by-sync.md)). `npm run check` fails on a hand edit.
- **No squash of history you didn't write.** The editor's history arrives at R5 with its original commits.

## Before you push

Before you push, run `npm run fences`; it runs the repo-wide scans CI runs. It takes seconds and builds nothing; each red scan prints a `Fix:` line.

```sh
npm run fences
npm run check
```

GitHub runs `npm run check` on every push to `main` and every pull request ([check workflow](.github/workflows/check.yml)), split into two parallel jobs: one runs `npm run check:fast` and half the root tests, the other the rest. The job named `check` is green only when both are. A red run on `main` is fixed before anything else lands.

## Run it

```sh
npm run roadmap      # redraw docs/images/roadmap.svg from the board
npm run heatmap      # redraw docs/images/conformance.svg from conformance/
npm run timeline     # rewrite README's timeline block from main's commits and the board
npm run alias-types  # rewrite packages/text/alias-types.js from the alias table and spec/
npm run sync -- ../barkpark   # copy spec/, goldens/, conformance/ and packages/editor/ from a Barkpark checkout, write SOURCE.json
npm run test         # build React, run the root tests
npm run react:build  # build @portable-doc/react
npm run react:test   # run @portable-doc/react's vitest
npm run fences       # the repo-wide scans alone, in seconds, no React build: links, doc rules, source fences
npm run check        # check:fast, then the root tests
npm run check:fast   # links (no symlinks), doc rules, pack stamp, SOURCE.json and editor; build React, React typecheck and vitest
npm run docs:site    # build dist/docs-site (or --out <dir>); open playground.html to try the format
```

The editor is in `packages/editor/`, copied by the sync ([0012](docs/decisions/0012-editor-copy-by-sync.md)); the workbench and the host pages arrive with R2 and R5.

## Decisions

A decision gets its own page in `docs/decisions/NNNN-title.md`. Pages are superseded by a new page, never edited.
