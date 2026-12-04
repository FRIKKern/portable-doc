import fs from 'node:fs';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, CompleteRequestSchema, GetPromptRequestSchema, ListPromptsRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { complete } from './completion.js';
import { getPrompt, listPrompts } from './prompts.js';
import { listResources, readResource } from './resources.js';
import { TOOLS, callTool } from './tools.js';

export { TOOLS } from './tools.js';
export { PROMPTS } from './prompts.js';
export { applyOp, applyOps } from '../cli/ops/apply.js';

const ToolCall = CallToolRequestSchema.pick({ method: true }).loose();
// completion/complete takes ref/tool too, which MCP's own schema refuses; complete() reads params itself.
const Complete = CompleteRequestSchema.pick({ method: true }).loose();

/** The package version, as the bin's --version prints it and initialize reports it. */
export const VERSION = JSON.parse(fs.readFileSync(new URL('package.json', import.meta.url), 'utf8')).version;

export const RENDER_TIMEOUT_MS = 10_000;

export function configFromEnv(env = process.env) {
  const timeout = Number(env.BARKPARK_TIMEOUT_MS);
  return { base: env.BARKPARK_URL, token: env.BARKPARK_TOKEN, timeoutMs: Number.isInteger(timeout) && timeout > 0 && timeout <= 60_000 ? timeout : RENDER_TIMEOUT_MS };
}

export function createServer(config = configFromEnv()) {
  const server = new Server({ name: 'portable-doc', version: VERSION }, { capabilities: { tools: {}, prompts: {}, resources: {}, completions: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: TOOLS }));
  server.setRequestHandler(ListPromptsRequestSchema, () => listPrompts());
  server.setRequestHandler(GetPromptRequestSchema, (request) => getPrompt(request.params.name, request.params.arguments));
  server.setRequestHandler(ListResourcesRequestSchema, () => listResources());
  server.setRequestHandler(ReadResourceRequestSchema, (request) => readResource(request.params.uri));
  server.setRequestHandler(Complete, (request) => complete(request.params));
  server.setRequestHandler(ToolCall, (request) => callTool(config, request.params.name, request.params.arguments));
  return server;
}
