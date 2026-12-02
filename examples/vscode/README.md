# VS Code example

VS Code completes block types and field names in a `.pdoc.json` file, and underlines a block
type or field it does not know, while you type. Open this folder in VS Code and edit
[sample.pdoc.json](sample.pdoc.json) to see it.

[.vscode/settings.json](.vscode/settings.json) maps every `*.pdoc.json` file to
[portable-doc.schema.json](portable-doc.schema.json) beside it:

```json
{
  "json.schemas": [
    { "fileMatch": ["**/*.pdoc.json"], "url": "./portable-doc.schema.json" }
  ]
}
```

That schema is what `portable-doc schema` prints. To use it in your own project, copy both
files, keeping `.vscode/settings.json` at the folder you open. Or write the schema from the
version you run and point `url` at it:

```console
$ npx portable-doc schema -o portable-doc.schema.json
```

[scripts/example-vscode.test.mjs](../../scripts/example-vscode.test.mjs) checks the committed
schema equals what the command prints, so it cannot drift, and that the sample validates.

The schema catches shapes only. For validate's reason codes and lint's warnings as you type,
at the block's line, run `portable-doc lsp` as a language server. In an editor with an LSP
client, such as Helix (`languages.toml`):

```toml
[language-server.portable-doc]
command = "npx"
args = ["portable-doc", "lsp", "--stdio"]

[[language]]
name = "json"
language-servers = ["vscode-json-language-server", "portable-doc"]
```

VS Code needs a generic LSP client extension; give it the same command, `npx portable-doc lsp --stdio`,
for JSON files. See [`lsp`](../../packages/cli/README.md#lsp).

The server also fixes and writes. On a heading that jumps a level, an empty paragraph or a word
the team's terms replace, the editor's quick fix rewrites that block as `lint --fix` would, and
"fix all" does the whole doc. In a `"type"` value it completes every block type with its tier; at
a key of a block, the fields that type has and the block lacks, required ones first. The editor's
outline lists the headings, nested by level.
