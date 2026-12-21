// SPDX-License-Identifier: Apache-2.0
// The MCP tools are the files in tools/: one file per tool, named after it (apply_ops.js is
// the tool apply_ops). tools/list, tools/call, the bin's --help and the README's tool table
// are all built from that folder, so a tool exists by its file alone and adding one touches
// no shared line. A tool file is a plain `name.js`, the name in lowercase letters, digits
// and underscores; anything else there (an editor's lock or backup file, .DS_Store) is skipped.
// The order is each file's `order`, then its name, the same on every machine. A tool file
// imports what it shares from tool-kit.js, never from tools.js, which is still loading it.

import fs from 'node:fs';
import { MAX_NODES, measure } from './limits.js';
import { clip } from '../cli/doc-section.js';
import { argumentText, bad, checkDepth, isMap } from './tool-kit.js';

export { MAX_REPLY_BYTES } from './tool-kit.js';
export { MAX_OPS } from './tools/apply_ops.js';

// What each tool file exports, and its type.
const SHAPE = {
  order: 'number', // its place in tools/list, --help and the README
  help: 'string', // its one line in the bin's --help
  flow: 'string', // what it calls and gives, for the picture at the top of the README
  readme: 'string', // its row of the README's tool table: | `name` | Takes | Gives |
  schema: 'object', // { annotations, description, inputSchema }, as tools/list gives it
  handler: 'function', // handler(args, size, config): the tool reply; may throw McpError
};

export const TOOL_FILE = /^[a-z][a-z0-9_]*\.js$/;
export const TOOLS_DIR = new URL('./tools/', import.meta.url);

/** The tools in `dir`, in order: [{ name, order, help, flow, readme, schema, handler }]. Throws, naming the file, for a tool file that does not load or has the wrong shape. */
export async function loadTools(dir = TOOLS_DIR) {
  const list = [];
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !f.startsWith('.'));
  const misnamed = files.find((f) => !TOOL_FILE.test(f));
  if (misnamed) throw new Error(`tools/${misnamed}: a tool file is named in lowercase letters, digits and underscores, such as set_link.js`);
  for (const file of files.sort()) {
    const name = file.slice(0, -'.js'.length);
    let tool;
    try {
      tool = await import(new URL(file, dir));
    } catch (error) {
      throw new Error(`tools/${file} does not load: ${error?.message ?? String(error)}`, { cause: error });
    }
    for (const [field, type] of Object.entries(SHAPE)) if (typeof tool[field] !== type || tool[field] === null) throw new Error(`tools/${file} exports no ${field} (${type})`);
    if (!Number.isFinite(tool.order)) throw new Error(`tools/${file} exports order ${tool.order}, not a finite number`);
    if (Object.hasOwn(tool.schema, 'name') && tool.schema.name !== name) throw new Error(`tools/${file}: its schema names the tool ${tool.schema.name}; the file name gives ${name}`);
    if (!tool.readme.startsWith(`| \`${name}\` |`)) throw new Error(`tools/${file}: readme starts with | \`${name}\` |`);
    if (tool.help.includes('\n') || tool.readme.includes('\n')) throw new Error(`tools/${file}: help and readme are one line each`);
    const { name: _, ...schema } = tool.schema;
    list.push({ name, order: tool.order, help: tool.help, flow: tool.flow, readme: tool.readme, schema, handler: tool.handler });
  }
  return list.sort((a, b) => a.order - b.order || (a.name < b.name ? -1 : 1));
}

const LOADED = await loadTools();

/** The tools as tools/list gives them: { name, annotations, description, inputSchema }. */
export const TOOLS = LOADED.map(({ name, schema }) => ({ name, ...schema }));

/** The --help lines of the tools, one per tool, the names in a column. */
export function helpLines(tools = LOADED) {
  const width = tools.reduce((w, t) => Math.max(w, t.name.length + 2), 17);
  return tools.map((t) => `  ${t.name.padEnd(width)}${t.help}`);
}

function checkArgs(tool, args) {
  if (!isMap(args)) throw bad(`${tool.name} arguments must be an object`);
  const { properties, required } = tool.inputSchema;
  for (const key of required) if (!Object.hasOwn(args, key)) throw bad(`${tool.name} needs ${key}`);
  for (const key of Object.keys(args)) if (!Object.hasOwn(properties, key)) throw bad(`${tool.name} takes no argument ${JSON.stringify(clip(key))}; it takes ${Object.keys(properties).join(', ')}`);
  const size = measure(args);
  if (size.over === 'nodes') throw bad(`arguments hold more than ${MAX_NODES} JSON values`, 'too_large');
  if (tool.name !== 'validate' && tool.name !== 'explain') checkDepth(size);
  return size;
}

/** Each tool's handler by name, bound to `config` (render's BARKPARK_URL and token). */
export function handlers(config) {
  return Object.fromEntries(LOADED.map((t) => [t.name, (args, size) => t.handler(args, size, config)]));
}

export async function callTool(config, name, args) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw bad(`no tool ${JSON.stringify(clip(argumentText(name)))}; tools: ${TOOLS.map((t) => t.name).join(', ')}`, 'unknown_name');
  const given = args === undefined ? {} : args;
  const size = checkArgs(tool, given);
  return LOADED.find((t) => t.name === name).handler(given, size, config);
}
