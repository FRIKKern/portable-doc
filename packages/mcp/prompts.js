import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { TOOLS } from './tools.js';
import { argumentText } from './tool-kit.js';

// The safe path the README describes, as one prompt: draft in Markdown, import, check, fix, render.
// Tool names are in backticks and a tool's arguments are written name: value after it; prompts.test.mjs
// checks each tool against TOOLS and prompts-tools.test.mjs each argument against the tool's inputSchema.
const STEPS = [
  'Write the draft as GFM Markdown first, not as PortableDoc JSON.',
  'Call `import_markdown` with that Markdown. It gives { doc, notices }; read each notice, it says what the import kept or changed.',
  'Call `validate` on the doc. If it gives errors, call `explain` with those errors and the doc, and fix what the explanations name.',
  'To change a block, call `apply_ops`. Ops find blocks by their id, so give each block you will edit an id in the doc you hold, then send ops that name it. A refused op changes nothing; read its error and try again.',
  'Call `validate` again until it gives { ok: true }.',
  'Call `render` with the doc and format: "markdown" or "html" to show the result, and show it to the user.',
];

// The repair path for a doc that fails validate: upgrade, check, read the errors, edit by id, check again.
const FIX_STEPS = [
  'Call `upgrade` with the doc. It moves fields stored under old names to their current names; keep the doc it gives.',
  'Call `validate` on that doc. If it gives { ok: true }, skip to the last step.',
  'Call `explain` with the errors and the doc. It says where each error is and why, in plain words.',
  'To find the block an error is about, call `find` with the doc and text: words from that block; it gives the block\'s id.',
  'Call `apply_ops` with ops that name blocks by id and diff: true; show the user the changes it gives. A refused op changes nothing; read its error and try again.',
  'Call `validate` again until it gives { ok: true }.',
  'Call `render` with the fixed doc and format: "markdown" and show it to the user.',
];

// The review path for a doc someone asks about: check, lint, links, stats, then edits shown before they land.
const REVIEW_STEPS = [
  'Call `validate` on the doc. If it gives errors, say so first; the review is of a doc that passes.',
  'Call `lint` with the doc and list each problem it gives, with its rule, where it is and the fix it names.',
  'Call `links` with the doc and name each address that looks dead or unsafe (a javascript: or data: address, a blank or local host, a typo).',
  'Call `stats` with the doc and readability: true and say its size (blocks and words), its reading time in minutes, and how hard it is to read, by its score and its longest sentence, with that sentence\'s path.',
  'Propose edits with `apply_ops`: ops that name blocks by id, with diff: true. Show the person the changes it gives and apply them only once they agree.',
];

// The translate path: set-text rewords a block by id, so ids, levels and every other field are kept.
const TRANSLATE_STEPS = [
  'Call `ids` with the doc so every block has an id; keep the doc it gives.',
  'For a long doc, call `strings` with action: "export" and to: a language tag such as nb, translate the units of the text it gives, and call `strings` with action: "import" and file: that translated text; else call `section` with id: the id of its first heading and go on with id: the next it gives until that is null, so you translate one section at a time.',
  'Translate each heading, paragraph and quote: call `apply_ops` with one op "set-text" per block, { op: "set-text", id, text }, the text being its translated words. Leave code, addresses and ids as they are.',
  'Call `validate` on the doc until it gives { ok: true }.',
  'Call `render` with the doc and format: "markdown" and show it to the user.',
];

// The summary path: read a long doc a section at a time, so it never has to fit in one reply.
const SUMMARY_STEPS = (words) => [
  'Call `stats` with the doc and readability: true to learn its size (blocks, words and reading time) and how hard it is to read.',
  'Call `outline` with the doc to list its headings, each with its level, path and id.',
  'For each top-level heading, call `section` with the doc and id: its id (or its path when the id is null), and note that section\'s point in a sentence.',
  `From those notes, write a summary of about ${words} words.`,
  'Give a one-line excerpt of the doc for a preview.',
];

// The edit path for one part of a long doc: read that section only, edit it by id with a diff, check, show it.
const EDIT_STEPS = (section) => [
  `Call \`section\` with the doc and id: ${JSON.stringify(section)} (a heading id or an anchor such as #install) to read only that part; it gives the section's blocks with their ids.`,
  'Plan the edits the request asks for, block by block, within that section.',
  'Call `apply_ops` with ops that name blocks by id and diff: true: { op: "set-text", id, text } to reword a heading, paragraph or quote, { op: "add-item", id, text } to add a list item. Show the person the changes it gives. A refused op changes nothing; read its error and try again.',
  'Call `validate` on the doc until it gives { ok: true }.',
  'Call `render` with the doc and format: "markdown" and show the person that section of it.',
];

// The accessibility path: the fixes that need no words first, then images, link words, table heads and long sentences.
// set-text would drop a link, so link words change by a patch-block that keeps the link node.
const ACCESS_STEPS = (lang) => [
  'Call `lint` with the doc and fix: true, and keep the doc it gives; heading jumps and empty paragraphs are fixed.',
  'Call `ids` with that doc so every block has an id, and keep the doc it gives.',
  'Call `images` and `lint` again with that doc. For each problem, call `get` with the doc and key: its path to read the block and its id.',
  `Make each edit below with \`apply_ops\` and diff: true, ops naming blocks by id, and keep the doc it gives; write every new word in ${lang}. A refused op changes nothing; read its error and try again.`,
  'For each image with no-alt, alt-filename or alt-long, write alt text from the words around it: what the image shows, in at most 150 characters; anything longer belongs in the text around it. Send { op: "patch-block", id, patch: { alt } }. An image that only decorates gets alt "" and you say so; lint still flags it, so a person confirms it.',
  'For each link-vague problem, give the link words that say where it goes. set-text would turn the block into plain text and drop the link, so send { op: "patch-block", id, patch: { content } }: the block\'s inline nodes as they are, with only that link\'s children changed.',
  'For each table-head problem, send { op: "patch-table-structure", id, shape, action: "add-header" }, the shape built from the table block, then { op: "patch-table-cells", id, shape, cells } with area head to name each column.',
  'Call `stats` with the doc and readability: true. While longest.words is over 35, split that sentence, in the block at longest.path, into shorter ones that mean the same (set-text for plain words, else a patch-block of its content), then call `stats` again. A sentence that cannot be split without changing its meaning is left for a person.',
  'Call `validate` on the doc until it gives { ok: true }.',
  'Finish with a short list: what changed, block by block, and what needs a person (decorative images, alt text you were unsure of, sentences left long).',
];

// The reorganise path for a set of docs: map it, propose, then move, rename or split, and fix the links last.
// move_section, rename_doc and split are named only when their file is in tools/, so the prompt never names a missing tool.
export const hasTool = (name) => TOOLS.some((tool) => tool.name === name);
export const REORGANISE_STEPS = (has = hasTool) => {
  const apply = [
    has('move_section') && 'To move a section to another doc, call `move_section` with docs: every doc, from, section: its heading id or anchor, and to; it rewrites each #link to what moved. Keep the docs it gives and send those to the next call.',
    has('rename_doc') && 'To rename a doc, call `rename_doc` with docs: every doc, from and to; it rewrites each link and file-name wikilink to it. Keep the docs it gives.',
    has('split') && 'To cut a whole doc into one doc per heading, call `split` with that doc and level: the heading level to cut at; put its parts in the set in its place, under their new names.',
  ].filter(Boolean);
  return [
    'Send the docs as { name, doc } entries, each name a relative .json path such as guide/setup.json.',
    'Call `graph` with docs: the docs, to map which doc links to which, the backlinks of each, the orphans and the links that name no doc.',
    'Call `stats` with each doc and sections: true to see how big each doc and each of its sections is.',
    'Propose the new layout before you change anything: each doc\'s new name, each section that moves and where to, each doc that is cut into parts. Show it to the person and go on only once they agree.',
    ...(apply.length ? apply : ['No tool here moves, renames or splits docs; give the person the layout to apply by hand, and stop.']),
    'Call `links` with the docs, check: true and fix: true; keep the docs it gives. Each row in left is a link it could not fix.',
    'Call `graph` again with the result and say if a doc became an orphan.',
    'Finish with a list: each doc\'s old name and its new name, and every link `links` could not fix, with its doc, address and path.',
  ];
};

// The release-notes path for two sets of docs: one diff of the sets, grouped by doc and kind of change, written for a reader.
// ignore_ids: true keeps changes that only refill ids out of the diff; a block that only moved is layout, not news.
const RELEASE_STEPS = (audience) => [
  'Send the docs as two lists of { name, doc }: a, the docs of the old version, and b, the docs of the new one, each name a relative .json path such as guide/setup.json.',
  'Call `diff` with a, b, ignore_ids: true and view: "markdown". It gives { added, removed, moved: [{ from, to }], changed: [{ name, summary, markdown }], same }; ignore_ids: true leaves out changes that only touch ids, so a doc whose ids were filled again is in same.',
  'Group the changes by doc and kind: new docs (each name in added); removed or moved docs (each name in removed, and each moved doc as its old name and its new name, to); and substantive changes to existing docs (each doc in changed, and each moved doc whose summary counts a change).',
  'Skip what is layout or ids only: a doc in same, a moved doc whose summary counts no change, a block the markdown shows as moved with no words or fields changed, and a change to ids alone. Those are not news to a reader.',
  'Call `outline` with docs: the new docs and the changed ones from b, and anchors: true, to get each heading\'s anchor, so a note links to the section it is about.',
  `Write short notes for ${audience}: under each group, one line per doc that says what changed in words they use, with a link to the doc (its name in b, such as ./guide/setup.json) and to the section (./guide/setup.json#install). Name a moved doc by its new name and say its old one; a removed doc has no link.`,
  'Finish with a list for a person: each change you could not classify as new, removed, moved or substantive, with its doc and what the diff shows.',
];

// The CI repair loop for a folder of docs: check, explain each new reason code, one apply_ops per doc, check again.
// It stops after its rounds or when a round fixes nothing, and reports what is left, so an agent never guesses.
const CHECK_STEPS = (rounds) => [
  'For each doc named above, read its JSON and call `check` with doc: that JSON. It gives { ok, problems: [{ check, rule, path, message }] }; a doc whose ok is true is done.',
  'Group the problems by doc, then by check (validate, lint, links, budget).',
  'For each validate rule (a reason code) you have not seen yet, call `explain` with errors: the rows of that rule (each { code, path }, the code its rule) and doc: the doc. A lint, links or budget row\'s message says what is wrong.',
  'Fix each doc with one `apply_ops` call with doc: the doc and ops: the smallest ops that fix its problems (ops name blocks by id; give a block one in the doc you hold first). Never rewrite a block no problem names. A refused op changes nothing; read its error and try again. Save the doc it gives under its name.',
  'Call `check` again with doc: each doc you fixed. That ends the round; start the next at step 2.',
  `Stop after ${rounds} rounds, or sooner when every doc passes or a round fixed nothing (the same problems came back). Report each problem left with its doc, path, rule and message, and why it remains.`,
];

// The release path for a set of docs: check and fix, accessibility, drafts and overdue reviews named (never published), a summary.
// No tool here writes a changelog entry, so the model writes the summary; it stops when clean or stuck and lists what remains.
const PREPARE_STEPS = [
  'Send the docs as { name, doc } entries, each name a relative .json path such as guide/setup.json.',
  'Call `check` with doc: each doc and fix: true, and keep the doc it gives. Fix each problem left with one `apply_ops` call per doc with doc: the doc and ops: the smallest ops that fix it (ops name blocks by id). Never rewrite a block no problem names. Call `check` again; stop the rounds when every doc passes or a round fixed nothing.',
  'Call `accessibility` with docs: the docs. For each doc under 100, fix its top items with `apply_ops` and diff: true; leave alt text you are unsure of for a person.',
  'Call `excerpt` with docs: the docs and drafts: true; an item whose draft is true is a draft. Read each doc\'s meta for a review date that has passed. List the drafts and the docs overdue for review, and do not publish them.',
  'Call `report` with docs: the docs and say what is left (its problems, dead links and orphans).',
  'Write a short changelog entry for this release: the docs added or changed and what was fixed, in words a reader uses.',
  'Stop when clean or stuck. Finish with a list of what remains: each problem with its doc, path and rule, each draft and overdue doc, and why it remains.',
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
  {
    name: 'make_accessible',
    description: 'Make a PortableDoc work for every reader and screen reader: lint with fix, ids, images, alt text, link words and table heads by apply_ops, stats readability for long sentences, validate, then a list of what changed and what needs a person.',
    arguments: [
      { name: 'doc', description: "The doc's JSON text", required: true },
      { name: 'lang', description: "The language new words are written in, such as Norwegian (default the doc's own)", required: false },
    ],
    text: ({ doc, lang }) => {
      const words = typeof lang === 'string' && lang.trim() ? lang.trim() : "the doc's language (its meta.lang, else the language of its text)";
      return `Make this PortableDoc work for every reader, screen readers too:\n\n${doc}\n\nUse the portable-doc tools in this order:\n${steps(ACCESS_STEPS(words))}`;
    },
  },
  {
    name: 'reorganise_docs',
    description: 'Restructure a set of PortableDocs: graph and stats to map them, a proposed layout, then the moves, renames and splits it names, links check with fix, and a list of new names and links left.',
    arguments: [
      { name: 'goal', description: 'What the new structure should be', required: true },
      { name: 'docs', description: 'The names of the docs to restructure, such as guide/setup.json, guide/usage.json', required: true },
    ],
    text: ({ goal, docs }) => `Restructure these PortableDocs:\n\n${docs}\n\nThe goal:\n\n${goal}\n\nUse the portable-doc tools in this order:\n${steps(REORGANISE_STEPS())}`,
  },
  {
    name: 'release_notes',
    description: 'Write release notes for docs: diff two sets of docs with ignore_ids and view markdown, group them into new, removed or moved, and substantive changes (skipping layout and id-only ones), outline for section links, then short notes for an audience and a list for a person.',
    arguments: [
      { name: 'audience', description: 'Who reads the notes, such as people who use the API', required: true },
      { name: 'since', description: 'A label for the old version, such as v2.3 (default "the last release")', required: false },
    ],
    text: ({ audience, since }) => {
      const old = typeof since === 'string' && since.trim() ? since.trim() : 'the last release';
      return `Write release notes for the docs: what changed since ${old}, for ${audience.trim()}.\n\nUse the portable-doc tools in this order:\n${steps(RELEASE_STEPS(audience.trim()))}`;
    },
  },
  {
    name: 'fix_check',
    description: 'Fix a docs folder that fails check, in rounds: check, explain each new reason code, apply_ops once per doc with the smallest ops, check again; stop when clean or stuck and report what is left.',
    arguments: [
      { name: 'docs', description: 'The names of the docs that fail, such as guide/setup.json, guide/usage.json', required: true },
      { name: 'max_rounds', description: 'The most rounds of check and fix (default 3)', required: false },
    ],
    text: ({ docs, max_rounds: rounds }) => `Fix these PortableDocs so check passes on each:\n\n${docs}\n\nWork in rounds. Use the portable-doc tools in this order:\n${steps(CHECK_STEPS(/^\s*[1-9]\d?\s*$/.test(rounds ?? '') ? Number(rounds) : 3))}`,
  },
  {
    name: 'prepare_release',
    description: 'Get docs ready to publish as a version: check and apply_ops fixes, accessibility top items, drafts and overdue reviews named and held back, report, a changelog entry, then a list of what remains.',
    arguments: [
      { name: 'docs', description: 'The names of the docs to publish, such as guide/setup.json, guide/usage.json', required: true },
      { name: 'version', description: 'The version being released, such as v2.4', required: true },
    ],
    text: ({ docs, version }) => `Get these PortableDocs ready to publish as ${version.trim().replace(/`/g, "'")}:\n\n${docs}\n\nUse the portable-doc tools in this order:\n${steps(PREPARE_STEPS)}`,
  },
];

/** What prompts/list gives: each prompt's name, description and arguments. */
export const listPrompts = () => ({ prompts: PROMPTS.map(({ name, description, arguments: args }) => ({ name, description, arguments: args })) });

/** What prompts/get gives: the prompt's messages. An unknown name or a missing argument is InvalidParams naming it. */
export function getPrompt(name, args = {}) {
  const prompt = PROMPTS.find((p) => p.name === name);
  if (!prompt) throw new McpError(ErrorCode.InvalidParams, `no prompt ${JSON.stringify(argumentText(name).slice(0, 100))}; prompts: ${PROMPTS.map((p) => p.name).join(', ')}`);
  for (const arg of prompt.arguments) {
    if (!arg.required) continue;
    const value = args?.[arg.name];
    if (typeof value !== 'string' || !value.trim()) throw new McpError(ErrorCode.InvalidParams, `prompt ${name} needs argument "${arg.name}"`);
  }
  return { description: prompt.description, messages: [{ role: 'user', content: { type: 'text', text: prompt.text(args) } }] };
}
