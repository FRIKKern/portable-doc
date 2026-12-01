import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';

// The safe path the README describes, as one prompt: draft in Markdown, import, check, fix, render.
// Tool names are in backticks; prompts.test.mjs checks each one against TOOLS.
const STEPS = [
  'Write the draft as GFM Markdown first, not as PortableDoc JSON.',
  'Call `import_markdown` with that Markdown. It gives { doc, notices }; read each notice, it says what the import kept or changed.',
  'Call `validate` on the doc. If it gives errors, call `explain` with those errors and the doc, and fix what the explanations name.',
  'To change a block, call `apply_ops`. Ops find blocks by their id, so give each block you will edit an id in the doc you hold, then send ops that name it. A refused op changes nothing; read its error and try again.',
  'Call `validate` again until it gives { ok: true }.',
  'Call `render` with the doc (format markdown or html) to show the result, and show it to the user.',
];

const steps = () => STEPS.map((step, i) => `${i + 1}. ${step}`).join('\n');

export const PROMPTS = [
  {
    name: 'write_doc',
    description: 'Write a PortableDoc about a topic: draft in Markdown, import_markdown, validate, explain, apply_ops, render.',
    arguments: [{ name: 'topic', description: 'What the doc is about', required: true }],
    text: ({ topic }) => `Write a PortableDoc about this topic:\n\n${topic}\n\nUse the portable-doc tools in this order:\n${steps()}`,
  },
  {
    name: 'draft_from_markdown',
    description: 'Turn Markdown into a checked PortableDoc: import_markdown, validate, explain, apply_ops, render.',
    arguments: [{ name: 'markdown', description: 'The Markdown to turn into a doc', required: true }],
    text: ({ markdown }) => `Turn this Markdown into a PortableDoc:\n\n${markdown}\n\nThe draft is the Markdown above. Use the portable-doc tools in this order:\n${steps()}`,
  },
];

/** What prompts/list gives: each prompt's name, description and arguments. */
export const listPrompts = () => ({ prompts: PROMPTS.map(({ name, description, arguments: args }) => ({ name, description, arguments: args })) });

/** What prompts/get gives: the prompt's messages. An unknown name or a missing argument is InvalidParams naming it. */
export function getPrompt(name, args = {}) {
  const prompt = PROMPTS.find((p) => p.name === name);
  if (!prompt) throw new McpError(ErrorCode.InvalidParams, `no prompt ${JSON.stringify(String(name).slice(0, 100))}; prompts: ${PROMPTS.map((p) => p.name).join(', ')}`);
  for (const arg of prompt.arguments) {
    const value = args?.[arg.name];
    if (typeof value !== 'string' || !value.trim()) throw new McpError(ErrorCode.InvalidParams, `prompt ${name} needs argument "${arg.name}"`);
  }
  return { description: prompt.description, messages: [{ role: 'user', content: { type: 'text', text: prompt.text(args) } }] };
}
