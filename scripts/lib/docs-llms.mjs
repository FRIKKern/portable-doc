// llms.txt and llms-full.txt for the docs site, so an AI agent reads the format in one fetch.
// llms.txt is the llms.txt layout: a title, a one-paragraph summary, then relative links to the
// site's pages, each CLI command with its synopsis and summary as `portable-doc help` lists them,
// each MCP tool with the first sentence of its description, each block type with its tier.
// llms-full.txt is SPEC.md, then the reason codes from packages/validate/CODES.md, then the CLI and
// MCP READMEs under '# Command line' and '# MCP server', as plain Markdown: every flag and tool argument.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCommands } from '../../packages/cli/registry.js';
import { TOOLS } from '../../packages/mcp/tools.js';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const summary = 'PortableDoc is a JSON document: an ordered list of blocks, each with a type from a closed set and a composition tier (element, widget or section). A validator refuses a doc that breaks the schema with a reason code, and every renderer turns the same doc into the same output. llms-full.txt holds the whole specification, the reason codes and the command line and MCP server guides as Markdown.';
const pagesIndex = [
  ['Specification', 'spec.html', 'the format, its block types and rules'],
  ['Reason codes', 'codes.html', 'every code the validator gives, and when'],
  ['Lint rules', 'lint-rules.html', 'every lint rule, with a failing example, its fix and whether lint --fix repairs it'],
  ['Writing style', 'style-guide.html', 'the writing rules lint enforces for these docs, as lint --style-guide prints them from the site\'s portable-doc.json'],
  ['Recipes', 'recipes.html', 'task-first walk-throughs: a goal, its commands in order and what they print'],
  ['Command line', 'cli.html', 'the portable-doc command and what each subcommand does'],
  ['MCP server', 'mcp.html', 'the tools, prompts and resources an agent gets over MCP'],
  ['Conformance', 'conformance.html', 'every block type against every renderer'],
  ['Playground', 'playground.html', 'edit a doc as JSON and see it render and get checked'],
];
const commands = [...(await loadCommands()).values()];
// A tool's first sentence: up to the first . ! or ? that ends the text or comes before white space.
const firstSentence = (text) => text.match(/^[\s\S]*?[.!?](?=\s|$)/)?.[0] ?? text;

/** The llms.txt index: `pages` are the block pages, `{ type, tier }`, in the order to list them. */
export function llmsIndex({ pages }) {
  const docs = pagesIndex.map(([title, href, note]) => `- [${title}](${href}): ${note}`);
  const cli = commands.map(({ name, synopsis, summary }) => `- [${name}](cli.html): \`${`portable-doc ${name} ${synopsis}`.trim()}\`: ${summary}`);
  const tools = TOOLS.map(({ name, description }) => `- [${name}](mcp.html): ${firstSentence(description)}`);
  const blocks = pages.map(({ type, tier }) => `- [${type}](blocks/${type}.html): ${tier ?? 'no tier'}`);
  return `# PortableDoc\n\n> ${summary}\n\n## Docs\n\n${docs.join('\n')}\n\n## Command line\n\n${cli.join('\n')}\n\n## MCP tools\n\n${tools.join('\n')}\n\n## Block types\n\n${blocks.join('\n')}\n\n## Optional\n\n- [Full text](llms-full.txt): SPEC.md, CODES.md, then the CLI and MCP READMEs in one file\n`;
}

/** llms-full.txt: the spec, the reason codes, then the CLI and MCP READMEs, each under its heading. */
export function llmsFull({ spec, codes, cli, mcp }) {
  return `${spec.trimEnd()}\n\n${codes.trimEnd()}\n\n# Command line\n\n${cli.trimEnd()}\n\n# MCP server\n\n${mcp.trimEnd()}\n`;
}

/** Writes both files into `staging` and returns their build manifest entry. */
export function writeLlms(staging, pages) {
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const files = [
    ['llms.txt', llmsIndex({ pages })],
    ['llms-full.txt', llmsFull({
      spec: read('SPEC.md'),
      codes: read('packages/validate/CODES.md'),
      cli: read('packages/cli/README.md'),
      mcp: read('packages/mcp/README.md'),
    })],
  ];
  return files.map(([file, text]) => {
    fs.writeFileSync(path.join(staging, file), text);
    return { file, sha256: createHash('sha256').update(text).digest('hex') };
  });
}
