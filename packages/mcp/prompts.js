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

// The repair path for a doc that fails validate: upgrade, check, read the errors, edit by id, check again.
const FIX_STEPS = [
  'Call `upgrade` with the doc. It moves fields stored under old names to their current names; keep the doc it gives.',
  'Call `validate` on that doc. If it gives { ok: true }, skip to the last step.',
  'Call `explain` with the errors and the doc. It says where each error is and why, in plain words.',
  'To find the block an error is about, call `find` with the doc and words from that block; it gives the block\'s id.',
  'Call `apply_ops` with ops that name blocks by id and diff: true; show the user the changes it gives. A refused op changes nothing; read its error and try again.',
  'Call `validate` again until it gives { ok: true }.',
  'Call `render` with the fixed doc (format markdown) and show it to the user.',
];

// The review path for a doc someone asks about: check, lint, links, stats, then edits shown before they land.
const REVIEW_STEPS = [
  'Call `validate` on the doc. If it gives errors, say so first; the review is of a doc that passes.',
  'Call `lint` with the doc and list each problem it gives: its rule, where it is and the fix it names.',
  'Call `links` with the doc and name each address that looks dead or unsafe (a javascript: or data: address, a blank or local host, a typo).',
  'Call `stats` with the doc and readability: true and say its size (blocks and words), its reading time in minutes, and how hard it is to read: its score and its longest sentence, with that sentence\'s path.',
  'Propose edits with `apply_ops`: ops that name blocks by id, with diff: true. Show the person the changes it gives and apply them only once they agree.',
];

// The translate path: set-text rewords a block by id, so ids, levels and every other field are kept.
const TRANSLATE_STEPS = [
  'Call `ids` with the doc so every block has an id; keep the doc it gives.',
  'For a long doc, call `section` with the id of its first heading and go on with next until it is null, so you translate one section at a time.',
  'Translate each heading, paragraph and quote: call `apply_ops` with one op "set-text" per block, { op: "set-text", id, text }, the text being its translated words. Leave code, addresses and ids as they are.',
  'Call `validate` on the doc until it gives { ok: true }.',
  'Call `render` with the doc (format markdown) and show it to the user.',
];

// The summary path: read a long doc a section at a time, so it never has to fit in one reply.
const SUMMARY_STEPS = (words) => [
  'Call `stats` with the doc and readability: true to learn its size (blocks, words and reading time) and how hard it is to read.',
  'Call `outline` with the doc to list its headings, each with its level, path and id.',
  'For each top-level heading, call `section` with the doc and its id (or its path when the id is null), and note that section\'s point in a sentence.',
  `From those notes, write a summary of about ${words} words.`,
  'Give a one-line excerpt of the doc for a preview.',
];

// The edit path for one part of a long doc: read that section only, edit it by id with a diff, check, show it.
const EDIT_STEPS = (section) => [
  `Call \`section\` with the doc and id ${JSON.stringify(section)} (a heading id or an anchor such as #install) to read only that part; it gives the section's blocks with their ids.`,
  'Plan the edits the request asks for, block by block, within that section.',
  'Call `apply_ops` with ops that name blocks by id and diff: true: { op: "set-text", id, text } to reword a heading, paragraph or quote, { op: "add-item", id, text } to add a list item. Show the person the changes it gives. A refused op changes nothing; read its error and try again.',
  'Call `validate` on the doc until it gives { ok: true }.',
  'Call `render` with the doc (format markdown) and show the person that section of it.',
];

const steps = (list = STEPS) => list.map((step, i) => `${i + 1}. ${step}`).join('\n');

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
  {
    name: 'fix_doc',
    description: 'Fix a PortableDoc that fails validate: upgrade, validate, explain, find, apply_ops with diff, render.',
    arguments: [{ name: 'doc', description: "The doc's JSON text", required: true }],
    text: ({ doc }) => `Fix this PortableDoc so validate gives { ok: true }:\n\n${doc}\n\nUse the portable-doc tools in this order:\n${steps(FIX_STEPS)}`,
  },
  {
    name: 'review_doc',
    description: 'Review a PortableDoc: validate, lint, links, stats, then propose apply_ops edits with diff.',
    arguments: [{ name: 'doc', description: "The doc's JSON text", required: true }],
    text: ({ doc }) => `Review this PortableDoc and say what would make it better:\n\n${doc}\n\nUse the portable-doc tools in this order:\n${steps(REVIEW_STEPS)}`,
  },
  {
    name: 'translate_doc',
    description: 'Translate a PortableDoc into a language, keeping ids and structure: ids, section, apply_ops with set-text, validate, render.',
    arguments: [
      { name: 'doc', description: "The doc's JSON text", required: true },
      { name: 'language', description: 'The language to translate into, such as Norwegian', required: true },
    ],
    text: ({ doc, language }) => `Translate this PortableDoc into ${language}, keeping its ids and structure:\n\n${doc}\n\nUse the portable-doc tools in this order:\n${steps(TRANSLATE_STEPS)}`,
  },
  {
    name: 'summarize_doc',
    description: 'Summarize a long PortableDoc a section at a time: stats, outline, section per top-level heading, then a summary and an excerpt.',
    arguments: [
      { name: 'doc', description: "The doc's JSON text", required: true },
      { name: 'length', description: 'About how many words the summary has (default 100)', required: false },
    ],
    text: ({ doc, length }) => `Summarize this PortableDoc:\n\n${doc}\n\nUse the portable-doc tools in this order:\n${steps(SUMMARY_STEPS(/^\s*[1-9]\d{0,4}\s*$/.test(length ?? '') ? Number(length) : 100))}`,
  },
  {
    name: 'edit_section',
    description: 'Edit one section of a PortableDoc by its heading id or anchor: section, apply_ops with diff, validate, render.',
    arguments: [
      { name: 'doc', description: "The doc's JSON text", required: true },
      { name: 'section', description: 'The heading id or anchor of the section, such as #install', required: true },
      { name: 'request', description: 'What to change in that section', required: true },
    ],
    text: ({ doc, section, request }) => `Edit the section ${JSON.stringify(section)} of this PortableDoc. The request:\n\n${request}\n\nThe doc:\n\n${doc}\n\nUse the portable-doc tools in this order:\n${steps(EDIT_STEPS(section))}`,
  },
];

/** What prompts/list gives: each prompt's name, description and arguments. */
export const listPrompts = () => ({ prompts: PROMPTS.map(({ name, description, arguments: args }) => ({ name, description, arguments: args })) });

/** What prompts/get gives: the prompt's messages. An unknown name or a missing argument is InvalidParams naming it. */
export function getPrompt(name, args = {}) {
  const prompt = PROMPTS.find((p) => p.name === name);
  if (!prompt) throw new McpError(ErrorCode.InvalidParams, `no prompt ${JSON.stringify(String(name).slice(0, 100))}; prompts: ${PROMPTS.map((p) => p.name).join(', ')}`);
  for (const arg of prompt.arguments) {
    if (!arg.required) continue;
    const value = args?.[arg.name];
    if (typeof value !== 'string' || !value.trim()) throw new McpError(ErrorCode.InvalidParams, `prompt ${name} needs argument "${arg.name}"`);
  }
  return { description: prompt.description, messages: [{ role: 'user', content: { type: 'text', text: prompt.text(args) } }] };
}
