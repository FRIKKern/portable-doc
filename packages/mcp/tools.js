import { CODES, MAX_ERRORS, MAX_VALUE_DEPTH, validate } from '@portable-doc/validate';
import { currentNames, readMarkdown } from '@portable-doc/text';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';
import { MAX_DOCS, MIN_DOCS, concat } from './concat.js';
import { explain } from './explain.js';
import { MAX_MATCHES, SNIPPET, find } from './find.js';
import { MAX_ARGS_DEPTH, MAX_NODES, measure } from './limits.js';
import { applyOps } from './ops/apply.js';
import { TABLE_OPS } from './ops/intents.js';
import { render } from './render.js';
import { clip, missed, section } from './section.js';
import { blockDetail, hasType, listBlocks, loadCatalog } from './catalog.js';
import { FORMATS, MAX_WIDTH, MIN_WIDTH, MODES, pageOf, renderLocal } from './local.js';
import { CALLOUTS, MAX_HEADING_OFFSET, docOf, textOptions } from './render-options.js';
import { VIEWS, diffView } from './diff-ids.js';
import { changes as renamed } from '../cli/commands/upgrade.js';
import { fillIds } from '../cli/commands/ids.js';
import { getBlock } from '../cli/commands/get.js';
import { anchorKeys, byAnchor } from '../cli/anchor-key.js';
import { closest } from '../cli/shared.js';
import { MAX_SENTENCE_WORDS, MAX_WORDS, MIN_SENTENCE_WORDS, MIN_WORDS, RULES, fixing, lintFix, lintProblems } from './lint-options.js';
import { outline } from '../cli/commands/outline.js';
import { byAddress } from '../cli/commands/links.js';
import { allLinks } from '../cli/wikilinks.js';
import { statsReply } from './stats-sections.js';
import { MAX_ALT, imageRows } from './images.js';
import { tocReply, tocTool } from './toc.js';
import { relinkReply, relinkTool } from './relink.js';
import { splitReply, splitTool } from './split.js';
import { searchReply, searchTool } from './search.js';
import { stringsReply, stringsTool } from './strings.js';
import { graphReply, graphTool } from './graph.js';
import { newReply, newTool } from './new-doc.js';
import { setDocReply, setDocTool } from './set-doc.js';

export const MAX_OPS = 100;

const DOC = { description: 'A PortableDoc: an object with a blocks array, or a blocks array', type: ['object', 'array'] };
// Nothing is stored: every tool returns a new value. Only render reaches out, to BARKPARK_URL for html.
const LOCAL = { readOnlyHint: true, idempotentHint: true, openWorldHint: false };
const NETWORK = { ...LOCAL, openWorldHint: true };

const VALIDATE_DOC = { description: 'Any JSON value. Invalid PortableDoc shapes are returned as validator diagnostics.' };

export const TOOLS = [
  {
    name: 'validate',
    annotations: LOCAL,
    description: `Check a PortableDoc against the synced spec. Returns { ok: true } or { ok: false, errors: [{ code, path, message }] }, with at most ${MAX_ERRORS} errors and, when there were more, more: how many were left out. With explain: true, a refused doc also gets explanations: [{ code, path, where, text }], what the explain tool would give, in the same call.`,
    inputSchema: {
      type: 'object',
      properties: { doc: VALIDATE_DOC, explain: { type: 'boolean', default: false, description: 'true adds explanations to a refused doc, as the explain tool gives them' } },
      required: ['doc'],
      additionalProperties: false,
    },
  },
  {
    name: 'lint',
    annotations: LOCAL,
    description:
      `List what a valid PortableDoc does that readers suffer from, nested blocks too, as portable-doc lint --json does for one doc: a heading level that skips (h2 then h4), an image with no alt text, a link with no words, an empty paragraph, two headings with the same anchor, a link whose words are its address, a paragraph of more than max_words words (default ${MAX_WORDS}), alt text that is a file name (IMG_1234.jpg), a link whose words say nothing of where it goes (click here, read more, les mer), a table of more than one row with no head row, a sentence of prose of more than max_sentence_words words (long-sentence, default ${MAX_SENTENCE_WORDS}; headings, code and tables left out), a word twice in a row such as "the the" (repeated-word), alt text of more than 150 characters, and with terms (the team's words, { "e-mail": "email" }, as portable-doc.json lint.terms) each whole-word, case-sensitive use of a key outside code, maths and addresses (terms). ` +
      `Gives { problems: [{ rule, path, message }] }: rule one of ${RULES.join(', ')}, path the JSON pointer of the block, message the fix. ` +
      'ignore leaves the rules it names out and only keeps just the rules it names, as portable-doc lint --ignore and --only do; give one, not both. A clean doc gives { problems: [] }. Fix each with one apply_ops edit to the block at its path. ' +
      'fix: true fixes what needs no new words, as portable-doc lint --fix does, on a copy: a heading that jumps a level is lowered with the headings under it, an empty paragraph is removed, each key of terms gets its word, marks kept, and of a word twice in a row one is taken out, marks kept, except for the rules left out. ' +
      "It gives { doc, fixed: [{ rule, path, before, after }], problems, valid }: doc the fixed doc, one fixed row per fix (heading-jump: before h4, after h3; terms: before e-mail, after email; repeated-word: before 'the the', after 'the'; empty-paragraph: before 'empty paragraph', after null), path in the doc as sent, problems those left in the fixed doc, valid true. " +
      'A fixed doc the validator would refuse is not given: the doc comes back as sent with fixed [], valid false, a reason and the errors.',
    inputSchema: {
      type: 'object',
      properties: {
        doc: DOC,
        ignore: { type: 'array', items: { type: 'string', enum: RULES }, description: 'rules to leave out, as portable-doc lint --ignore' },
        only: { type: 'array', items: { type: 'string', enum: RULES }, description: 'just these rules, as portable-doc lint --only; not with ignore' },
        max_words: { type: 'integer', minimum: MIN_WORDS, default: MAX_WORDS, description: `the most words a paragraph may hold before long-paragraph flags it, a whole number from ${MIN_WORDS}, as portable-doc lint --max-words` },
        max_sentence_words: { type: 'integer', minimum: MIN_SENTENCE_WORDS, default: MAX_SENTENCE_WORDS, description: `the most words a sentence of prose may hold before long-sentence flags it, a whole number from ${MIN_SENTENCE_WORDS}, as portable-doc lint --max-sentence-words` },
        terms: { type: 'object', additionalProperties: { type: 'string', minLength: 1 }, description: 'the team\'s words, each word to flag to the word to use instead, such as { "e-mail": "email", "Github": "GitHub" }, as portable-doc.json lint.terms' },
        fix: { type: 'boolean', default: false, description: 'true gives the doc with heading jumps, empty paragraphs, terms and repeated words fixed, as portable-doc lint --fix, with each fix' },
      },
      required: ['doc'],
      additionalProperties: false,
    },
  },
  {
    name: 'explain',
    annotations: LOCAL,
    description: 'Turn validate errors into plain words: where in the doc, and why the code refuses it. Pass the doc too to name the blocks, to get the nearest real type for an unknown one, and under: the top-level heading each error sits under, or null.',
    inputSchema: {
      type: 'object',
      properties: {
        errors: {
          type: 'array',
          maxItems: MAX_ERRORS,
          items: {
            type: 'object',
            properties: { code: { type: 'string', enum: [...CODES] }, path: { type: 'string' }, message: { type: 'string' } },
            required: ['code', 'path'],
          },
        },
        doc: VALIDATE_DOC,
      },
      required: ['errors'],
      additionalProperties: false,
    },
  },
  {
    name: 'apply_ops',
    annotations: LOCAL,
    description:
      'Apply a batch of edit ops to a PortableDoc, all or nothing, with Barkpark Patch semantics. Gives { ok: true, doc, check }, check being validate of the edited doc ({ ok: true } or its errors), so a doc an edit broke is seen before it is saved; a refused op is a tool error { ok: false, index, error }. With diff: true, the reply also has changes and summary, what the diff tool gives between the doc sent and the doc returned, to show a person what the batch did; with view text, markdown or html it adds what the diff tool gives in that view instead. Each op is an object with op and these fields: ' +
      'append-block { block }; insert-after { afterId, block }; patch-block { id, patch } (patch: an object of fields to set; locked and role are dropped from it, so a block keeps its own, and a locked block may be patched); ' +
      'replace-block { id, block }; remove-block { id }; move-block { id, after } (after: a top-level block id, or null for the top); ' +
      'patch-card-body { id, content } (content: the card body inline nodes); ' +
      'set-text { id, text } (the words of a heading, paragraph or quote become one plain text node); set-link { id, from, to } (every address from in that block and the blocks inside it becomes to); ' +
      "insert-markdown { markdown, after | before | at } (the Markdown read as import_markdown reads it, its blocks put after or before a block id, JSON pointer or #anchor, or at: 'end'); " +
      'replace-section { anchor, markdown, keep_heading? } (the blocks of the section that heading heads, as the section tool cuts it, become the Markdown\'s; the heading and its id stay unless keep_heading is false). ' +
      'Their new blocks get fresh ids as the ids tool gives them, and the reply adds imported: [{ index, op, ids, notices }], the new ids and the import notices of each; Markdown past the import work budget is refused. ' +
      'add-item { id, text, after? } (a plain-text item at the end of a list, or after the item at index after); check-item { id, item, checked } (true ticks, false clears the item at index item of a task list); remove-item { id, item } (drops the item at index item); move-item { id, item, to } (the item at index item ends at index to); ' +
      'patch-table-cells { id, shape, cells } (cells: [{ area: head or body, row, column, content }] in order); ' +
      'patch-table-structure { id, shape, action } (action: add-row, add-column, add-header, remove-header, or remove-row, up-row, down-row, remove-column, left-column, right-column with :index, such as remove-row:2). ' +
      "shape is the table's current shape, { v: 1, head: { state, row? }, rows: [{ kind, cells }] } (see the README); an edit against any other is refused. " +
      'row, column, :index and the after, item and to of the item ops count from 0; row counts body rows, and the head row is area head, row 0.',
    inputSchema: {
      type: 'object',
      properties: {
        doc: DOC,
        ops: { type: 'array', maxItems: MAX_OPS, items: { type: 'object' } },
        diff: { type: 'boolean', default: false, description: 'true adds changes and summary, the diff tool reply between the doc sent and the doc returned' },
        view: { type: 'string', enum: VIEWS, default: 'rows', description: 'with diff: true, rows (the change rows), text, markdown or html: what portable-doc diff --text, --markdown or --html prints, as { same, text | markdown | html }' },
      },
      required: ['doc', 'ops'],
      additionalProperties: false,
    },
  },
  {
    name: 'ids',
    annotations: LOCAL,
    description:
      'Give every block of a PortableDoc that has no id a unique one, nested blocks too, as portable-doc ids writes it, so apply_ops can name each block. ' +
      'Gives { doc, added: [{ path, id }] }: a heading gets a slug of its text (setup, setup-2), any other block its type and a number (list-1, paragraph-2); ids already set are kept. The doc sent is not changed.',
    inputSchema: {
      type: 'object',
      properties: { doc: DOC },
      required: ['doc'],
      additionalProperties: false,
    },
  },
  {
    name: 'render',
    annotations: NETWORK,
    description: `Render a PortableDoc. format html (the default) gives { html }: from Barkpark's reader when BARKPARK_URL is set, else locally with @portable-doc/react. markdown gives { markdown } and text gives { text }, always locally with @portable-doc/text. slack and discord give { messages }, the doc as chat messages in Slack mrkdwn or Discord Markdown, each under the platform's limit (4000, 2000), split between blocks and never inside a code fence, as toChatMessages writes them. email gives { html, text, subject }, an email ready to send, always locally: html the body styled inline for mail apps, as toEmailHtml and portable-doc render --format email write it; text the plain-text part wrapped at 72 with its links as numbered notes; subject the doc's title, else its first heading's text, else PortableDoc. email takes section and none of standalone, width, links, heading_offset or omit_types. mode round-trip, for markdown only, gives { markdown, lost }: Markdown that @portable-doc/text fromMarkdown reads back, with the blocks it could not keep listed in lost. standalone: true, for html only, gives { html } as one whole page that opens offline, as portable-doc render --standalone writes it: the doc's title (else PortableDoc) and the stylesheet inline. width, for text only, a whole number from ${MIN_WIDTH} to ${MAX_WIDTH}, wraps { text } at that many cells, as toPlainText does, such as 72 for an email. links, readable mode only: 'reference' for markdown gives numbered reference links with their addresses under the text, and 'notes' for text gives [1] after each link with a numbered note per address, as for an email; 'inline' (the default) keeps them in place. heading_offset, for markdown readable only, a whole number from 0 to ${MAX_HEADING_OFFSET}, moves every heading that many levels down, such as 1 to turn # into ##. section, a heading's id, its anchor (install or #install) or its JSON pointer, as the section tool takes it, renders only that heading and the blocks under it, in every format. omit_types, for markdown and text readable only, leaves blocks of those types out at any depth, such as ['code']. callouts, for markdown readable only: 'github' writes each callout as a GitHub alert, 'mkdocs' as a MkDocs Material admonition (!!! note "Title", its body four spaces in) and tabs as === "Label" content tabs, 'docusaurus' as a :::note[Title] admonition and tabs as <Tabs> MDX; 'label' (the default) writes > **Warning:** text. A local render validates first: a broken doc is a tool error with the validator's errors.`,
    inputSchema: {
      type: 'object',
      properties: {
        doc: DOC,
        format: { type: 'string', enum: FORMATS, default: 'html', description: 'html, markdown, text, slack, discord or email' },
        mode: { type: 'string', enum: MODES, description: 'markdown only: leave it out for readable, or round-trip for Markdown that reads back' },
        standalone: { type: 'boolean', default: false, description: 'html only: true gives one whole page, title and stylesheet inline' },
        width: { type: 'integer', minimum: MIN_WIDTH, maximum: MAX_WIDTH, description: 'text only: wrap at this many cells, such as 72 for an email' },
        links: { type: 'string', enum: ['inline', 'reference', 'notes'], description: "markdown: inline or reference; text: inline or notes; not with mode round-trip" },
        heading_offset: { type: 'integer', minimum: 0, maximum: MAX_HEADING_OFFSET, description: 'markdown readable only: move every heading this many levels down' },
        section: { type: 'string', description: "only this heading and the blocks under it: its id, anchor (#install) or JSON pointer, as section takes it" },
        omit_types: { type: 'array', items: { type: 'string' }, description: "markdown and text readable only: block types left out at any depth, such as ['code']" },
        callouts: { type: 'string', enum: CALLOUTS, description: 'markdown readable only: label (default), github alerts, or mkdocs or docusaurus admonitions and content tabs' },
      },
      required: ['doc'],
      additionalProperties: false,
    },
  },
  {
    name: 'diff',
    annotations: LOCAL,
    description:
      'Compare two PortableDocs block by block, as portable-doc diff --json does: match the blocks, then name what was added, removed, moved and changed. ' +
      'Gives { same, summary: { added, removed, moved, changed, doc }, changes: [{ kind, type, id, from, to, fields }] }: kind is doc, added, removed, moved or changed; from and to are block indexes in a and b; ' +
      'fields are [{ path, from?, to? } | { path, words: [{ op, text }] }]. Same docs give { same: true, changes: [] }. Show a person what an edit did before saving it. With ignore_ids: true, blocks match and compare with every block id left out, nested ones too, as portable-doc diff --ignore-ids does, so a doc whose ids were filled again gives same: true; each change still names its block id, from a for a removed block and from b for the rest. view text, markdown or html gives { same, text }, { same, markdown } or { same, html } instead: exactly what portable-doc diff --text, --markdown or --html prints for files named a and b, a unified diff of the plain text, a Markdown list for a review comment, or one HTML page with the changed words marked, to show a person; ignore_ids works with each.',
    inputSchema: {
      type: 'object',
      properties: { a: { ...DOC, description: 'The doc before: an object with a blocks array, or a blocks array' }, b: { ...DOC, description: 'The doc after, the same shape' }, ignore_ids: { type: 'boolean', default: false, description: 'true matches and compares blocks without their ids, nested ones too' }, view: { type: 'string', enum: VIEWS, default: 'rows', description: 'rows (the change rows), text, markdown or html: what portable-doc diff --text, --markdown or --html prints, as { same, text | markdown | html }' } },
      required: ['a', 'b'],
      additionalProperties: false,
    },
  },
  {
    name: 'blocks',
    annotations: LOCAL,
    description: "The block types a PortableDoc can hold, read from the synced spec. No argument: every type with its tier and its own fields, plus the aliases. { type }: that type's fields (type, required, enum and limits where the spec has them) and the golden example block.",
    inputSchema: {
      type: 'object',
      properties: { type: { type: 'string', description: 'A block type or alias, such as callout or h2' } },
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: 'outline',
    annotations: LOCAL,
    description:
      "List the headings of a PortableDoc, nested ones too (in a section, a callout's body, a tab), as portable-doc outline --json does, so the section to read or edit is found without reading the whole doc. " +
      'Gives { headings: [{ level, text, path, id }] } in document order: level 1 to 6, text the heading\'s plain text, path its JSON pointer such as /blocks/5/slots/body/0, id its block id or null. ' +
      'A doc without headings gives { headings: [] }. Read a top-level one with section, or edit any with apply_ops.',
    inputSchema: {
      type: 'object',
      properties: { doc: DOC },
      required: ['doc'],
      additionalProperties: false,
    },
  },
  {
    name: 'import_markdown',
    annotations: LOCAL,
    description:
      "Turn GFM Markdown into a PortableDoc, as portable-doc import does, with @portable-doc/text readMarkdown. Gives { doc: { title?, meta?, blocks }, notices }: a doc that validate accepts, its title and meta from plain front matter, and one notice { code, path, line, lines?, fix? } for each thing the import kept or changed, such as a portabledoc fence kept as code. Draft in Markdown, then validate, apply_ops and render the doc.",
    inputSchema: {
      type: 'object',
      properties: { markdown: { type: 'string', description: 'The Markdown text' } },
      required: ['markdown'],
      additionalProperties: false,
    },
  },
  {
    name: 'upgrade',
    annotations: LOCAL,
    description:
      "Move each field a PortableDoc stores under an old name (a heading's text, a code block's code, ...) to its current name, by the rule every renderer reads it with, as portable-doc upgrade does, so the doc renders the same. " +
      'Gives { doc, changes, dropped }: changes [{ path, from, to }] the place of each object whose keys moved, from the old names it lost and to the current ones it gained, as portable-doc upgrade --json lists them; dropped [{ path, name, field }] each value that lost to the current name. A doc with no old names gives changes: [] and the doc as it was.',
    inputSchema: {
      type: 'object',
      properties: { doc: DOC },
      required: ['doc'],
      additionalProperties: false,
    },
  },
  {
    name: 'find',
    annotations: LOCAL,
    description:
      'Find the blocks of a PortableDoc whose plain text holds some words, nested blocks too, so an apply_ops edit can name the right id without reading the whole doc. ' +
      `Case-insensitive, and accents fold (cafe finds Café); a run of whitespace matches any run. Gives { matches: [{ id, type, path, snippet }] } in document order, a block that holds others before them: id is the block's id or null, path its JSON pointer, snippet up to ${SNIPPET} characters of its text around the first hit. ` +
      `At most ${MAX_MATCHES} matches; when there were more, more counts the rest.`,
    inputSchema: {
      type: 'object',
      properties: { doc: DOC, text: { type: 'string', minLength: 1, description: 'The words to find, such as pricing' } },
      required: ['doc', 'text'],
      additionalProperties: false,
    },
  },
  {
    name: 'section',
    annotations: LOCAL,
    description:
      'Read one section of a PortableDoc: a top-level heading and each block after it up to the next heading of the same or a higher level (h1 to h6 count by their level), so a doc too big for one reply is read and edited a section at a time. ' +
      'id is the heading block\'s id, its JSON pointer /blocks/<n> as find gives it, or its anchor in a page link such as install or #install (as render with headingIds and outline --markdown write it), when no block id equals it. ' +
      'Gives { blocks, from, to, next }: from is the heading\'s top-level index and to the index after the last block, as slice takes them; next is the id of the heading that follows (its /blocks/<n> when it has none), or null at the end, to read the doc section after section. ' +
      'An id that names no top-level heading is InvalidParams.',
    inputSchema: {
      type: 'object',
      properties: { doc: DOC, id: { type: 'string', minLength: 1, description: "A top-level heading's id, or its JSON pointer such as /blocks/3" } },
      required: ['doc', 'id'],
      additionalProperties: false,
    },
  },
  {
    name: 'get',
    annotations: LOCAL,
    description:
      'Read one block of a PortableDoc, nested ones too, as portable-doc get does, so a block that find, outline or links named is read without the whole doc. ' +
      "key is the block's JSON pointer such as /blocks/3/blocks/1, else a block id, else a heading's anchor in a page link such as install or #install. " +
      'Gives { block, path }: the block as the doc holds it and its JSON pointer. A key that names no block is InvalidParams, naming the closest path, id or anchor within two edits.',
    inputSchema: { type: 'object', properties: { doc: DOC, key: { type: 'string', minLength: 1, description: 'A JSON pointer such as /blocks/3/blocks/1, a block id, or a heading anchor such as #install' } }, required: ['doc', 'key'], additionalProperties: false },
  },
  {
    name: 'links',
    annotations: LOCAL,
    description:
      "List every link a PortableDoc holds, nested blocks too, as portable-doc links --json does: inline links (a link mark or a link node) and the href, src, poster and url of blocks such as an image or a card's action. " +
      "Gives { links: [{ href, text, path }] } in document order: href the address, text its words (the link text, an image's alt, an action's label), path the JSON pointer of the block that holds it, such as /blocks/2/slots/action/0. " +
      "A wikilink is listed as href [[target]] with kind 'wikilink' and its target. " +
      'A doc without links gives { links: [] }. Check each address before publishing, then fix a dead or unsafe one with one apply_ops edit to the block at its path. ' +
      'With by_address: true it gives { addresses: [{ href, count, paths }] } instead, as portable-doc links --by-address groups them: each distinct address once, most used first (ties: first seen), paths the JSON pointers using it, so each address is checked once.',
    inputSchema: {
      type: 'object',
      properties: { doc: DOC, by_address: { type: 'boolean', default: false, description: 'true lists each distinct address once with its count and paths' } },
      required: ['doc'],
      additionalProperties: false,
    },
  },
  {
    name: 'stats',
    annotations: LOCAL,
    description:
      'Count how big a PortableDoc is, as portable-doc stats --json does, before editing or summarising it. ' +
      'Gives { blocks, types, words, headings, links, images, minutes }: blocks counts every block, nested ones too, types the blocks of each type sorted by name, ' +
      'words the words of its plain text, headings, links and images their counts, and minutes a reading time at 230 words a minute, rounded up. ' +
      'A doc with no blocks gives zeros. A large doc is read a part at a time with section. ' +
      'With sections: true it also gives sections: [{ heading, id, path, words, minutes, blocks }], as portable-doc stats --sections counts them: each top-level section in order, heading null for the blocks before the first heading, id the heading\'s block id or null, path the JSON pointer section takes. ' +
      "With readability: true it also gives readability: { sentences, averageWords, longest: { words, path }, score, scale }, as portable-doc stats --readability scores the prose (code, tables, terminals and headings left out), on the doc and, with sections: true, on each section: " +
      "longest.path the JSON pointer of the block holding the longest sentence, which get and apply_ops take; scale 'flesch' (reading ease, higher is easier) for an English meta.lang or none, else 'lix' (lower is easier); score and longest.path are null with no sentence. Measure before and after an edit meant to make a doc easier to read.",
    inputSchema: {
      type: 'object',
      properties: {
        doc: DOC,
        sections: { type: 'boolean', default: false, description: 'true adds the words, minutes and blocks of each top-level section, with its path for section' },
        readability: { type: 'boolean', default: false, description: 'true adds the sentences, words a sentence, longest sentence and reading ease score of the doc and of each section' },
      },
      required: ['doc'],
      additionalProperties: false,
    },
  },
  {
    name: 'concat',
    annotations: LOCAL,
    description:
      `Join ${MIN_DOCS} to ${MAX_DOCS} PortableDocs into one: their blocks in order, the first doc's title and meta kept. ` +
      'Each block id, nested blocks too, that an earlier block already uses is renamed with -2, -3 and so on, so the joined doc passes validate where copying blocks in with apply_ops would fail on a duplicate id. ' +
      'Gives { doc, renamed: [{ from, to, path }] }, path the JSON pointer of the renamed id in doc. A docs entry that is not a doc is InvalidParams naming its index.',
    inputSchema: {
      type: 'object',
      properties: { docs: { type: 'array', minItems: MIN_DOCS, maxItems: MAX_DOCS, items: DOC, description: 'The docs to join, in order' } },
      required: ['docs'],
      additionalProperties: false,
    },
  },
  {
    name: 'images',
    annotations: LOCAL,
    description:
      'List every image a PortableDoc holds, nested blocks too, as portable-doc images --json does: each image, figure with a src and field-image. ' +
      "Gives { images: [{ path, type, src, alt, width, height, problems }] } in document order: path the block's JSON pointer, such as /blocks/3/child for a figure's image, " +
      "alt its alt text (a figure's alt or caption, a field-image's label), width and height as the block sets them, else null. " +
      `problems names what a reader would miss: no-alt, alt-filename (alt that is a file name such as IMG_1.jpg), alt-long (alt over ${MAX_ALT} characters), ` +
      'no-size (an image with no width or no height, so the page jumps as it loads) and unsafe-src (a src that is not http, https, a relative path or data:image). ' +
      'A doc without images gives { images: [] }. Fix each problem with one apply_ops edit to the block at its path.',
    inputSchema: { type: 'object', properties: { doc: DOC }, required: ['doc'], additionalProperties: false },
  },
  tocTool(DOC, LOCAL),
  relinkTool(DOC, LOCAL),
  splitTool(DOC, LOCAL),
  searchTool(DOC, LOCAL),
  stringsTool(DOC, LOCAL),
  graphTool(DOC, LOCAL),
  newTool(LOCAL),
  setDocTool(DOC, LOCAL),
];

const catalog = loadCatalog();

const bad = (message) => new McpError(ErrorCode.InvalidParams, message);
const isMap = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

function checkArgs(tool, args) {
  const { properties, required } = tool.inputSchema;
  for (const key of required) if (!Object.hasOwn(args, key)) throw bad(`${tool.name} needs ${key}`);
  for (const key of Object.keys(args)) if (!Object.hasOwn(properties, key)) throw bad(`${tool.name} takes no argument ${JSON.stringify(clip(key))}; it takes ${Object.keys(properties).join(', ')}`);
  const size = measure(args);
  if (size.over === 'nodes') throw bad(`arguments hold more than ${MAX_NODES} JSON values`);
  return size;
}

// What a refused doc held, as validate's not_a_doc says it: a string is clipped like a name.
const show = (v) => (isMap(v) ? 'an object' : typeof v === 'string' ? JSON.stringify(clip(v)) : JSON.stringify(v));
const held = (doc) => (!isMap(doc) ? show(doc) : Object.hasOwn(doc, 'blocks') ? `blocks ${show(doc.blocks)}` : 'no blocks');

function checkDoc(doc, size, name = 'doc') {
  if (!Array.isArray(doc) && !(isMap(doc) && Array.isArray(doc.blocks))) throw bad(`${name} must be an object with a blocks array, or a blocks array, got ${held(doc)}`);
  if (size.over === 'depth') throw bad(`the doc or ops nest deeper than MAX_VALUE_DEPTH (${MAX_VALUE_DEPTH}) JSON levels; the arguments object around them adds one level, ${MAX_ARGS_DEPTH} in all; validate answers too_deep with the path`);
}

function checkDecoded(args) {
  const over = measure(args, { strings: true }).over;
  if (over === 'nodes') throw bad(`a table edit reads the JSON inside strings, and with it the arguments hold more than ${MAX_NODES} JSON values`);
  if (over === 'depth') throw bad(`a table edit reads the JSON inside strings, and with it the arguments nest deeper than ${MAX_ARGS_DEPTH} JSON levels`);
}

// An MCP stdio client reads at most 10 MiB per message (the SDK's default buffer, which also
// holds the start of the next chunk), so a reply stays under MAX_REPLY_BYTES, measured on the
// serialized reply. content always carries the full JSON, because many clients read only
// content. structuredContent repeats it when both copies fit; when only one fits, the reply is
// the compact JSON text alone. A reply that does not fit once is a tool error.
export const MAX_REPLY_BYTES = 10 * 1024 * 1024 - 256 * 1024;
const ENVELOPE_BYTES = 1024;

const fits = (reply) => Buffer.byteLength(JSON.stringify(reply)) + ENVELOPE_BYTES <= MAX_REPLY_BYTES;
const flag = (isError) => (isError ? { isError: true } : {});

const result = (value, isError = false, tool = 'tool') => {
  const both = { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: value, ...flag(isError) };
  if (fits(both)) return both;
  const once = { content: [{ type: 'text', text: JSON.stringify(value) }], ...flag(isError) };
  if (fits(once)) return once;
  const bytes = Buffer.byteLength(JSON.stringify(once)) + ENVELOPE_BYTES;
  const error = { error: `the ${tool} reply would be ${bytes} bytes, over the ${MAX_REPLY_BYTES} one reply may carry; send fewer or smaller blocks` };
  return { content: [{ type: 'text', text: JSON.stringify(error, null, 2) }], structuredContent: error, isError: true };
};

// The diff and apply_ops view: rows unless set; anything else is InvalidParams naming the four.
function viewOf(args) {
  if (!Object.hasOwn(args, 'view')) return 'rows';
  if (!VIEWS.includes(args.view)) throw bad(`view must be one of ${VIEWS.join(', ')}, not ${show(args.view)}`);
  return args.view;
}

function checkErrors(errors) {
  if (!Array.isArray(errors)) throw bad('errors must be an array');
  if (errors.length > MAX_ERRORS) throw bad(`errors holds more than ${MAX_ERRORS} entries`);
  errors.forEach((e, i) => {
    if (!isMap(e)) throw bad(`errors[${i}] must be an object`);
    if (!CODES.includes(e.code)) throw bad(`errors[${i}].code must be one of ${CODES.join(', ')}`);
    if (typeof e.path !== 'string' || (e.path !== '' && !e.path.startsWith('/'))) throw bad(`errors[${i}].path must be a JSON pointer`);
    if (Object.hasOwn(e, 'message') && typeof e.message !== 'string') throw bad(`errors[${i}].message must be a string`);
  });
}

export function handlers(config) {
  return {
    validate(args) {
      if (Object.hasOwn(args, 'explain') && typeof args.explain !== 'boolean') throw bad('explain must be true or false');
      const checked = validate(args.doc);
      if (checked.ok || args.explain !== true) return result(checked, false, 'validate');
      return result({ ...checked, explanations: explain(checked.errors, args.doc) }, false, 'validate');
    },
    lint(args, size) {
      checkDoc(args.doc, size);
      return result(fixing(args) ? lintFix(args) : { problems: lintProblems(args) }, false, 'lint');
    },
    explain(args) {
      checkErrors(args.errors);
      return result({ explanations: explain(args.errors, args.doc) }, false, 'explain');
    },
    apply_ops(args, size) {
      checkDoc(args.doc, size);
      if (!Array.isArray(args.ops)) throw bad('ops must be an array');
      if (Object.hasOwn(args, 'diff') && typeof args.diff !== 'boolean') throw bad('diff must be true or false');
      const view = viewOf(args);
      if (Object.hasOwn(args, 'view') && args.diff !== true) throw bad('view goes with diff: true');
      if (args.ops.length > MAX_OPS) throw bad(`ops holds more than ${MAX_OPS} ops`);
      if (args.ops.some((op) => TABLE_OPS.includes(op?.op))) checkDecoded(args);
      const applied = applyOps(args.doc, args.ops);
      if (!applied.ok) return result({ ok: false, index: applied.index, error: applied.error }, true, 'apply_ops');
      // The edit stands as Barkpark Patch makes it; check says whether the doc it gives still validates.
      const reply = { ok: true, doc: applied.value, check: validate(applied.value), ...(applied.imported ? { imported: applied.imported } : {}) };
      if (args.diff !== true) return result(reply, false, 'apply_ops');
      const shown = diffView(args.doc, applied.value, view);
      if (shown.error) return result({ error: shown.error }, true, 'apply_ops');
      return result({ ...reply, ...(view === 'rows' ? { changes: shown.changes, summary: shown.summary } : shown) }, false, 'apply_ops');
    },
    ids(args, size) {
      checkDoc(args.doc, size);
      const doc = structuredClone(args.doc);
      const added = fillIds(doc);
      return result({ doc, added }, false, 'ids');
    },
    async render(args, size) {
      checkDoc(args.doc, size);
      const format = Object.hasOwn(args, 'format') ? args.format : 'html';
      if (!FORMATS.includes(format)) throw bad(`format must be one of ${FORMATS.join(', ')}`);
      const mode = Object.hasOwn(args, 'mode') ? args.mode : 'readable';
      if (!MODES.includes(mode)) throw bad(`mode must be one of ${MODES.join(', ')}`);
      if (Object.hasOwn(args, 'mode') && format !== 'markdown') throw bad(`mode applies only to format markdown, not ${format}`);
      if (format === 'email') {
        const own = { standalone: 'format html', links: 'format markdown or text', heading_offset: 'format markdown', callouts: 'format markdown' };
        const key = Object.keys(own).find((k) => Object.hasOwn(args, k) && (k !== 'standalone' || args.standalone !== false));
        if (key) throw bad(`${key} applies only to ${own[key]}, not email; email takes only section, and its text part is wrapped at 72 with links as notes`);
      }
      const standalone = Object.hasOwn(args, 'standalone') ? args.standalone : false;
      if (typeof standalone !== 'boolean') throw bad('standalone must be true or false');
      if (standalone && format !== 'html') throw bad(`standalone applies only to format html, not ${format}`);
      const width = Object.hasOwn(args, 'width') ? args.width : undefined;
      if (width !== undefined && (!Number.isInteger(width) || width < MIN_WIDTH || width > MAX_WIDTH)) throw bad(`width must be a whole number from ${MIN_WIDTH} to ${MAX_WIDTH}`);
      if (width !== undefined && format !== 'text') throw bad(`width applies only to format text, not ${format}`);
      const options = textOptions(args, format, mode);
      const doc = docOf(args, mode);
      if (format === 'html' && config.base) {
        const rendered = await render(doc, config);
        if (!rendered.ok) return result({ error: rendered.error }, true, 'render');
        const page = standalone ? pageOf(doc, rendered.html) : { ok: true, value: { html: rendered.html } };
        return result(page.value, !page.ok, 'render');
      }
      const local = await renderLocal(doc, format, mode, standalone, width, options);
      return result(local.value, !local.ok, 'render');
    },
    diff(args, size) {
      checkDoc(args.a, size, 'a');
      checkDoc(args.b, size, 'b');
      if (Object.hasOwn(args, 'ignore_ids') && typeof args.ignore_ids !== 'boolean') throw bad('ignore_ids must be true or false');
      const view = viewOf(args);
      const shown = diffView(args.a, args.b, view, args.ignore_ids === true);
      return result(shown, Boolean(shown.error), 'diff');
    },
    blocks(args) {
      if (Object.hasOwn(args, 'type') && typeof args.type !== 'string') throw bad('type must be a string');
      if (catalog.error) return result({ error: catalog.error }, true, 'blocks');
      if (!Object.hasOwn(args, 'type')) return result(listBlocks(catalog), false, 'blocks');
      if (!hasType(catalog, args.type)) throw bad(`no block type ${JSON.stringify(clip(args.type))}; call blocks with no argument for the list`);
      return result(blockDetail(catalog, args.type), false, 'blocks');
    },
    outline(args, size) {
      checkDoc(args.doc, size);
      return result({ headings: outline(Array.isArray(args.doc) ? args.doc : args.doc.blocks) }, false, 'outline');
    },
    import_markdown(args) {
      if (typeof args.markdown !== 'string') throw bad('markdown must be a string');
      const { blocks, notices, front } = readMarkdown(args.markdown);
      // Front matter as portable-doc import takes it: title and meta on the doc, else a notice.
      if (front && !front.keys) notices.unshift({ code: 'front_matter_kept', path: '/blocks/0', line: 1, lines: front.lines, fix: 'write each key as key: plain text' });
      const { title, ...meta } = front?.keys ?? {};
      const doc = { ...(title === undefined ? {} : { title }), ...(Object.keys(meta).length ? { meta } : {}), blocks };
      return result({ doc, notices }, false, 'import_markdown');
    },
    upgrade(args, size) {
      checkDoc(args.doc, size);
      const dropped = [];
      const doc = currentNames(args.doc, (d) => dropped.push(d));
      return result({ doc, changes: renamed(args.doc, doc), dropped }, false, 'upgrade');
    },
    find(args, size) {
      checkDoc(args.doc, size);
      if (typeof args.text !== 'string') throw bad('text must be a string');
      if (args.text.trim() === '') throw bad('text must hold a word, not only whitespace');
      return result(find(Array.isArray(args.doc) ? args.doc : args.doc.blocks, args.text), false, 'find');
    },
    section(args, size) {
      checkDoc(args.doc, size);
      if (typeof args.id !== 'string' || args.id === '') throw bad('id must be a heading id or a JSON pointer such as /blocks/3');
      const got = section(Array.isArray(args.doc) ? args.doc : args.doc.blocks, args.id);
      if (got.ok) return result(got.value, false, 'section');
      throw bad(missed(args.id, got.type));
    },
    get(args, size) {
      checkDoc(args.doc, size);
      const { key } = args;
      if (typeof key !== 'string' || key === '') throw bad('key must be a JSON pointer such as /blocks/3/blocks/1, a block id or a heading anchor');
      const blocks = Array.isArray(args.doc) ? args.doc : args.doc.blocks;
      let found = getBlock(blocks, key); // As portable-doc get: a pointer, then an id, then a heading's anchor.
      if (!found.block && !key.startsWith('/')) found = byAnchor(blocks, key) ?? (key.startsWith('#') ? { near: closest(key, anchorKeys(blocks)) } : found);
      if (found.block) return result({ block: found.block, path: found.path }, false, 'get');
      const what = key.startsWith('/') ? 'no block at' : key.startsWith('#') ? 'no heading with anchor' : 'no block with id';
      throw bad(`${what} ${JSON.stringify(clip(key))}${found.near === undefined ? '' : `; Did you mean ${JSON.stringify(clip(found.near))}?`}`);
    },
    links(args, size) {
      checkDoc(args.doc, size);
      if (Object.hasOwn(args, 'by_address') && typeof args.by_address !== 'boolean') throw bad('by_address must be true or false');
      const found = allLinks(Array.isArray(args.doc) ? args.doc : args.doc.blocks);
      if (args.by_address !== true) return result({ links: found }, false, 'links');
      return result({ addresses: byAddress([{ links: found }]).map((g) => ({ href: g.href, count: g.count, paths: g.places.map((p) => p.path) })) }, false, 'links');
    },
    stats: (args, size) => (checkDoc(args.doc, size), result(statsReply(args), false, 'stats')),
    concat(args, size) {
      if (!Array.isArray(args.docs)) throw bad('docs must be an array of docs');
      if (args.docs.length < MIN_DOCS || args.docs.length > MAX_DOCS) throw bad(`docs must hold ${MIN_DOCS} to ${MAX_DOCS} docs, got ${args.docs.length}`);
      args.docs.forEach((doc, i) => checkDoc(doc, size, `docs[${i}]`));
      return result(concat(args.docs), false, 'concat');
    },
    images: (args, size) => (checkDoc(args.doc, size), result({ images: imageRows(Array.isArray(args.doc) ? args.doc : args.doc.blocks) }, false, 'images')),
    toc(args, size) {
      checkDoc(args.doc, size);
      const reply = tocReply(args);
      return result(reply.value, !reply.ok, 'toc');
    },
    relink: (args, size) => (checkDoc(args.doc, size), result(relinkReply(args), false, 'relink')),
    split(args, size) {
      checkDoc(args.doc, size);
      const value = splitReply(args);
      const reply = result(value, false, 'split');
      if (!reply.isError) return reply;
      // Refused whole, never cut: the error says how many parts there were.
      return result({ error: `${reply.structuredContent.error}; the split has ${value.parts.length} parts, so cut at another level or send part of the doc` }, true, 'split');
    },
    search: (args, size) => result(searchReply(args, (doc, name) => checkDoc(doc, size, name)), false, 'search'),
    strings(args, size) {
      checkDoc(args.doc, size);
      const reply = stringsReply(args);
      return result(reply.value, !reply.ok, 'strings');
    },
    graph: (args, size) => result(graphReply(args, (doc, name) => checkDoc(doc, size, name)), false, 'graph'),
    new: (args) => result(newReply(args), false, 'new'),
    set_doc(args, size) {
      checkDoc(args.doc, size);
      const reply = setDocReply(args);
      return result(reply.value, !reply.ok, 'set_doc');
    },
  };
}

export async function callTool(config, name, args) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new McpError(ErrorCode.InvalidParams, `no tool ${JSON.stringify(clip(String(name)))}; tools: ${TOOLS.map((t) => t.name).join(', ')}`);
  const given = args ?? {};
  const size = checkArgs(tool, given);
  return handlers(config)[name](given, size);
}
