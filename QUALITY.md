# Quality

## The bar

| Rule | Check |
|---|---|
| A journey is done only when someone other than its builder signs it off, naming the sha | task criteria |
| Every renderer passes the goldens for every block type it claims | conformance heatmap |
| No check skips and passes; an empty corpus fails (Z8) | each runner counts its cases |
| A stale golden stamp fails, on both sides | stamp check |
| Predict, then run: unit tests and the real app are two oracles; both must pass | layer 1 + layer 2 |

## Zero downtime

| # | Rule |
|---|---|
| Z1 | Names and bytes never change in the same step |
| Z2 | Every app pins before Barkpark changes how it serves |
| Z3 | The first swap is byte-identical; behavior changes come later |
| Z4 | Rollout: workbench → host pages → guerrilla → one fleet box → fleet → app releases |
| Z5 | Every step has a one-line rollback, written before it ships |
| Z6 | `"format": "portableDoc"` never changes; `/v1/embed/canvas`, `/assets/bp-paper-*` and `<bp-paper-*>` keep their names until R7 |
| Z7 | Minor versions only add; an old-client replay test guards saves |
| Z8 | No check skips and passes |
| Z9 | Barkpark stays the source of each piece until that piece's flip |
| Z10 | No milestone without a reward you can see |

## Docs

- Picture first: README, docs and decisions open with a diagram, a table or a screenshot.
- README stays at or under 80 lines; `npm run check` enforces it and checks links. The timeline block holds at most `TIMELINE_LINES` lines (`scripts/lib/timeline.mjs`), the News block at most what `docs/news/limits.json` allows, and `scripts/timeline.test.mjs` keeps README within the cap with both blocks full.
- One fact, one home. Status lives on the board, never in docs.
- Generated files are never edited by hand; rerun the command that writes them:

  | File | Command |
  |---|---|
  | `docs/images/roadmap.svg` | `npm run roadmap` |
  | README wordmarks, milestone strips and hero in `docs/images/brand/` and `docs/images/hero.svg` | `npm run hero` after a roadmap or artwork change. Housekeeping refreshes the strips with the roadmap. |
  | [Five-line demo](docs/images/ten-lines.gif) | `uv run scripts/record-ten-lines.py` uses the public npm release in a temporary folder. The tests check the recording offline. |
  | `docs/images/conformance.svg` | `npm run heatmap` |
  | README timeline block | `npm run timeline`, by housekeeping on the day's `routine/<date>` batch ([0017](docs/decisions/0017-bots-land-through-the-routine-batch.md)): `npm run check` fails any other branch whose block differs from main's |
  | README News block | the news tool, within `docs/news/limits.json` |
  | `packages/text/alias-types.js` | `npm run alias-types` |
  | the alias rule in `packages/text/README.md` and `fixtures/aliases/README.md` | `node scripts/write-readme.mjs` |
  | the round-trip types section of `packages/text/README.md` | `node packages/text/scripts/write-readme.mjs` |
  | the command sections of `packages/cli/README.md` | `node packages/cli/readme.mjs` |
  | `packages/cli/commands/manifest.json` | `node packages/cli/manifest.mjs` |
  | `packages/mcp/TRANSCRIPT.md` | `node packages/mcp/transcript.mjs` |
  | `packages/mcp/LIVE.md` | `BARKPARK_URL=… BARKPARK_TOKEN=… node packages/mcp/transcript.mjs --live` |
  | `packages/mcp/test/patch-elixir.json` | `node packages/mcp/differential.mjs ../barkpark 5000 11 packages/mcp/test/patch-elixir.json` |
  | `packages/mcp/test/batch-elixir.json` | `node packages/mcp/differential.mjs ../barkpark 5000 11 packages/mcp/test/batch-elixir.json --batch` |
  | `packages/mcp/test/intents-elixir.json` | `node packages/mcp/differential.mjs ../barkpark 5000 11 packages/mcp/test/intents-elixir.json --intents` |
  | `packages/mcp/test/normalize-elixir.json` | `node packages/mcp/differential.mjs ../barkpark 5000 11 packages/mcp/test/normalize-elixir.json --normalize` |
  | `packages/mcp/test/batch-vectors.json` | `node packages/mcp/vectors.mjs ../barkpark` |
  | the kept shared cases under `fixtures/` | `node scripts/write-shared-cases.mjs` |
