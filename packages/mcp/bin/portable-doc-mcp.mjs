#!/usr/bin/env node
import { fileURLToPath } from 'node:url';

// The Tools: lines are built from tools/*.js (their help), so a new tool file shows here by itself.
const help = (TOOL_LINES) => `portable-doc-mcp: a Model Context Protocol server for PortableDoc, over stdio.

Usage: portable-doc-mcp [-h | --help | -v | --version | --config claude|cursor|vscode]

Run with no arguments from an MCP client; it reads JSON-RPC on stdin and answers on stdout.
--config prints the JSON to paste into that client's config to add this server.

Tools:
${TOOL_LINES}

Environment:
  BARKPARK_URL         send html renders to this Barkpark reader (unset: render locally)
  BARKPARK_TOKEN       token for the reader's render request
  BARKPARK_TIMEOUT_MS  bound on a remote render, 1 to 60000 ms (default 10000)
`;

const args = process.argv.slice(2);
if (args.length === 1 && (args[0] === '--help' || args[0] === '-h')) {
  const { helpLines } = await import('../tools.js');
  process.stdout.write(help(helpLines().join('\n')));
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
