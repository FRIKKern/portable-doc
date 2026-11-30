# Third-party code

| Code | From | License | Where here |
|---|---|---|---|
| Patch ops (`Barkpark.PortableDoc.Patch`, `FieldNumber`), editor-intent lowering (`BlockOps.lower_editor_op/2`), `TableEditing`, `BlockIds` id walk | `FRIKKern/barkpark` `api/lib/barkpark/` at `4090b79`, ported to JS | Apache-2.0 | [`packages/mcp/ops/`](packages/mcp/ops/) ([0006](docs/decisions/0006-mcp.md)) |
| `PortableDoc.tsx` and its pure renderer graph, `paper-surface.css` | `FRIKKern/barkpark` `js/packages/react/` and `api/assets/paper-surface/` at `cbd5282`, copied | Apache-2.0 | [`packages/react/`](packages/react/) ([`SOURCE.json`](packages/react/SOURCE.json)) |
| Reader code highlighting, its tokenizer, reader-tab wiring (`reader-code.js`, `code-highlight.js`, `reader-tabs.js`, `bp-paper-code.js`) | `FRIKKern/barkpark` `api/assets/paper-editor/` at `c4e8f9a`, copied | Apache-2.0 | [`packages/code/`](packages/code/) ([`SOURCE.json`](packages/code/SOURCE.json)) |
| The paper editor (`@portable-doc/editor`) and its dependencies, listed in its own [`THIRD-PARTY-NOTICES.txt`](packages/editor/THIRD-PARTY-NOTICES.txt) | `FRIKKern/barkpark` `api/assets/paper-editor/`, copied by the sync at the commit in [`SOURCE.json`](SOURCE.json) | Apache-2.0 | [`packages/editor/`](packages/editor/) ([0012](docs/decisions/0012-editor-copy-by-sync.md)) |
| `@modelcontextprotocol/sdk` 1.32.1 and its dependencies (npm, not vendored) | npm | MIT | [`packages/mcp/package.json`](packages/mcp/package.json) |
| `markdown-it` 15.0.3 and its dependencies (npm, not vendored) | npm | MIT | [`packages/text/package.json`](packages/text/package.json); bundled into the docs-site playground bundle [`scripts/playground/build.mjs`](scripts/playground/build.mjs) |
| `highlight.js` 11.12.0 (npm, not vendored) | npm | BSD-3-Clause | [`packages/code/package.json`](packages/code/package.json) |
| `lowlight` 3.3.0 and its dependencies (npm, not vendored) | npm | MIT | [`packages/code/package.json`](packages/code/package.json) |
| `react` ^19.2.0 (npm, not vendored; a peer of `@portable-doc/react`) | npm | MIT | [`packages/cli/package.json`](packages/cli/package.json), [`packages/mcp/package.json`](packages/mcp/package.json); bundled into the docs-site playground bundle [`scripts/playground/build.mjs`](scripts/playground/build.mjs) |
| `react-dom` ^19.2.0 and its dependencies (npm, not vendored; a dev dependency of `@portable-doc/react`) | npm | MIT | [`packages/react/package.json`](packages/react/package.json); `react-dom/client` bundled into the docs-site playground bundle [`scripts/playground/build.mjs`](scripts/playground/build.mjs) |

`packages/editor/` is not a workspace here; its own notices file lists what its build bundles. The old 10-type version at tag `legacy-v0.4` is MIT and not part of `main` ([0002](docs/decisions/0002-reuse-this-repo.md)).
