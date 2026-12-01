# MCP client example

A program, not a chat app, using the PortableDoc MCP server. `npm start <doc.json>` starts
`portable-doc-mcp`, sends `initialize`, `tools/list` and `tools/call` for `validate` and `lint` as
newline-delimited JSON-RPC over stdio, and prints each error and lint problem with its JSON pointer:

```
error /blocks/1/type unknown_block_type: ...
lint /blocks/3 image-alt: the image has no alt text; say what it shows in alt
```

It exits 1 when there are any, so it can gate a pipeline. A doc that does not validate is not linted.

`talk(server, messages)` in [src/client.mjs](src/client.mjs) is the part to reuse: it writes each
message as one JSON line, gives requests ids, matches replies by id and gives up on one after 5 s
(`MCP_CLIENT_TIMEOUT_MS` sets another limit for `npm start`).
`checkDoc(doc)` wraps it. [scripts/example-mcp-client.test.mjs](../../scripts/example-mcp-client.test.mjs)
runs both against the workspace server.
