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

The server also fixes and writes: a lint problem `lint --fix` can repair (a heading jump, an
empty paragraph, a word the terms list replaces) gets a quick fix on its block, and a fix-all
action fixes the whole doc; completion offers every block type and alias inside a `"type"`
value and, at a block's key, the fields its type has and the block lacks; and the document
outline lists the headings, nested by level.

VS Code needs a generic LSP client extension; give it the same command, `npx portable-doc lsp --stdio`,
for JSON files. See [`lsp`](../../packages/cli/README.md#lsp).

To list `check`'s problems in the Problems panel without a language server,
[.vscode/tasks.json](.vscode/tasks.json) is a task, `portable-doc check`, that runs
`check --format compact` and reads its lines with a problem matcher: each
`file:line:col: severity check/rule: message` line becomes a problem at its block's line,
lint as a warning and the other checks as errors. Run it with **Terminal > Run Task**; in
your own project, copy the file and give the command your docs folder in place of
`sample.pdoc.json`. See [`check`](../../packages/cli/README.md#check).
