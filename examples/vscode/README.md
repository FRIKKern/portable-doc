# VS Code example

VS Code completes block types and field names in a `.pdoc.json` file, and underlines a block
type or field it does not know, while you type. Open this folder in VS Code and edit
[sample.pdoc.json](sample.pdoc.json) to see it.

[.vscode/settings.json](.vscode/settings.json) maps every `*.pdoc.json` file to
[portable-doc.schema.json](portable-doc.schema.json) beside it, and `portable-doc.json`, the
team's settings, to [portable-doc.config.schema.json](portable-doc.config.schema.json):

```json
{
  "json.schemas": [
    { "fileMatch": ["**/*.pdoc.json"], "url": "./portable-doc.schema.json" },
    { "fileMatch": ["**/portable-doc.json"], "url": "./portable-doc.config.schema.json" }
  ]
}
```

That schema is what `portable-doc schema` prints. To use it in your own project, copy both
files, keeping `.vscode/settings.json` at the folder you open. Or write the schema from the
version you run and point `url` at it:

```console
$ npx portable-doc schema -o portable-doc.schema.json
$ npx portable-doc schema --config -o portable-doc.config.schema.json
```

[scripts/example-vscode.test.mjs](../../scripts/example-vscode.test.mjs) checks both committed
schemas equal what the command prints, so they cannot drift, and that the sample validates.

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

The server also fixes and writes: each problem of a lint rule `lint --fix` repairs (a heading
jump, an empty paragraph, a word the terms list replaces and the rest) gets a quick fix on its block, and a fix-all
action fixes the whole doc; completion offers every block type and alias inside a `"type"`
value and, at a block's key, the fields its type has and the block lacks; and the document
outline lists the headings, nested by level. An open `portable-doc.json` gets the config reader's
error at the key it names, such as an unknown key with the closest one.

VS Code needs a generic LSP client extension; give it the same command, `npx portable-doc lsp --stdio`,
for JSON files. See [`lsp`](../../packages/cli/README.md#lsp).

Without an LSP client, [.vscode/tasks.json](.vscode/tasks.json) runs `portable-doc check --format compact`
on the open file as a task (Terminal > Run Task > portable-doc check). Its problem matcher reads each
`file:line:col: severity check/rule: message` line, so every problem lands in the Problems panel at its
block's line. See [`check`](../../packages/cli/README.md#check).
