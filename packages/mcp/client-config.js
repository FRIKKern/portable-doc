// The server entry an MCP client needs to start this server, for `portable-doc-mcp --config <client>`.
// Claude Desktop and Cursor read an `mcpServers` block; VS Code's mcp.json reads `servers`, with a type.

export const CLIENTS = {
  claude: {
    file: 'claude_desktop_config.json (macOS: ~/Library/Application Support/Claude/, Windows: %APPDATA%\\Claude\\)',
    wrap: (entry) => ({ mcpServers: { 'portable-doc': entry } }),
  },
  cursor: {
    file: '~/.cursor/mcp.json (all projects) or .cursor/mcp.json (this project)',
    wrap: (entry) => ({ mcpServers: { 'portable-doc': entry } }),
  },
  vscode: {
    file: '.vscode/mcp.json in the workspace',
    wrap: (entry) => ({ servers: { 'portable-doc': { type: 'stdio', ...entry } } }),
  },
};

/**
 * The JSON value to paste into `client`'s config file, starting the bin at `binPath` with node,
 * or `undefined` for a client this does not know.
 * @param {string} client
 * @param {string} binPath
 */
export function configFor(client, binPath) {
  if (!Object.hasOwn(CLIENTS, client)) return undefined;
  return CLIENTS[client].wrap({ command: 'node', args: [binPath] });
}
