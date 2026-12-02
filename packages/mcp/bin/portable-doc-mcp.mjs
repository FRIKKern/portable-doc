#!/usr/bin/env node
import { fileURLToPath } from 'node:url';

const HELP = `portable-doc-mcp: a Model Context Protocol server for PortableDoc, over stdio.

Usage: portable-doc-mcp [-h | --help | -v | --version | --config claude|cursor|vscode]

Run with no arguments from an MCP client; it reads JSON-RPC on stdin and answers on stdout.
--config prints the JSON to paste into that client's config to add this server.

Tools:
  validate         check a doc against the spec
  lint             list what readers suffer from: heading jumps, missing alt text, wordless links, ...
  explain          turn validate errors into plain words
  apply_ops        apply a batch of edit ops, all or nothing
  ids              give every block without an id a stable one
  render           render a doc as html, markdown or text
  diff             compare two docs block by block
  blocks           list the block types, or describe one
  outline          list the headings with their levels and block paths
  import_markdown  turn Markdown into a doc, with notices
  upgrade          move fields under old names to their current names
  find             list the blocks whose text holds some words
  section          read one heading and the blocks under it
  get              read one block by its JSON pointer, id or heading anchor
  links            list every link with its words and block path
  stats            count a doc's blocks, words, headings, links and reading time
  concat           join docs into one, renaming ids that would repeat
  images           list every image with its alt, size and what a reader would miss
  toc              write or refresh the toc block from the headings
  relink           move one address to another across the doc
  split            cut a doc into one doc per top-level heading, links pointed at their part
  search           rank the heading sections of docs by a query, with snippet and #anchor
  strings          export a doc's words as XLIFF or PO, and put a translated file back
  graph            map which docs link to which, with backlinks, orphans and missing links
  words            list each distinct word with its count and first block, for a spell check
  excerpt          give a doc's first words on one line, for a meta description or feed

Environment:
  BARKPARK_URL         send html renders to this Barkpark reader (unset: render locally)
  BARKPARK_TOKEN       token for the reader's render request
  BARKPARK_TIMEOUT_MS  bound on a remote render, 1 to 60000 ms (default 10000)
`;

const args = process.argv.slice(2);
if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
  process.stdout.write(HELP);
  process.exit(0);
}
if (args.length === 1 && (args[0] === '--version' || args[0] === '-v')) {
  const { VERSION } = await import('../index.js');
  process.stdout.write(`${VERSION}\n`);
  process.exit(0);
}
if (args[0] === '--config' && args.length <= 2) {
  const { CLIENTS, configFor } = await import('../client-config.js');
  const config = configFor(args[1] ?? '', fileURLToPath(import.meta.url));
  if (!config) {
    process.stderr.write(`portable-doc-mcp: --config takes ${Object.keys(CLIENTS).join(', ')}, got ${JSON.stringify(args[1] ?? '')}\n`);
    process.exit(2);
  }
  process.stderr.write(`portable-doc-mcp: paste into ${CLIENTS[args[1]].file}\n`);
  process.stdout.write(`${JSON.stringify(config, null, 2)}\n`);
  process.exit(0);
}
if (args.length > 0) {
  process.stderr.write(`portable-doc-mcp: takes no arguments, got ${JSON.stringify(args.join(' '))}; see --help\n`);
  process.exit(2);
}

const { createServer } = await import('../index.js');
const { configWarnings } = await import('../warnings.js');
for (const line of configWarnings()) process.stderr.write(`portable-doc-mcp: ${line}\n`);
const { BoundedStdioTransport } = await import('../stdio.js');
const server = createServer();
server.onerror = (error) => process.stderr.write(`portable-doc-mcp: ${error.message}\n`);
await server.connect(new BoundedStdioTransport());
