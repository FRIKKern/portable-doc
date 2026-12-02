// SPDX-License-Identifier: Apache-2.0
/**
 * Exported functions, and declared element methods returning a string, that are not writers of a
 * document (the writers are WRITERS in writers.mjs, which re-exports this), each with why. Keyed
 * `<package> <export>` or `<package> <tag>.method`. scripts/writer-registry.test.mjs pins each name
 * with its reason in NOT_A_WRITER_PINNED: a line added here is added there in the same change.
 * This module imports nothing, so the pin runs with no React build (`npm run fences`).
 */
export const NOT_A_WRITER = {
  '@portable-doc/cli closestCommand': 'names the command closest to a mistyped one',
  '@portable-doc/cli deck': "writes a slide deck page around each slide's markup from the render function it is given, renderPortableDocument's, whose writer tests run",
  '@portable-doc/cli main': 'runs the CLI; its render and preview call the writers above',
  '@portable-doc/cli mainUsage': "writes the CLI's usage text",
  '@portable-doc/code escapeHtml': 'escapes a string for HTML, not a document',
  '@portable-doc/code highlightHtml': "writes one code block's source as highlighted HTML, not a document",
  '@portable-doc/code highlightPre': 'paints highlighting into a page element in place',
  '@portable-doc/code languages': 'lists the highlighted languages',
  '@portable-doc/code resolveLang': "resolves a code block's language name",
  '@portable-doc/code tokenSignature': "compares two highlightings' tokens",
  '@portable-doc/code wireAllTabs': "wires a page's tab strips",
  '@portable-doc/code wireTabs': 'wires one tab strip',
  '@portable-doc/editor changedSentinel': "says which block's source-mode sentinel an edit changed, as a block index",
  '@portable-doc/editor configControlHidden': "says whether an editor control shows",
  '@portable-doc/editor firstLoss': 'names the first place two block lists part, or null',
  '@portable-doc/editor sourceLoss': 'names the first place source mode would lose of a Paper, or null',
  '@portable-doc/editor markdownToBlockSpans': 'reads Markdown into blocks',
  '@portable-doc/editor markdownToBlocks': 'reads Markdown into blocks',
  '@portable-doc/mcp applyOp': 'applies an edit to a document',
  '@portable-doc/mcp applyOps': 'applies edits to a document',
  '@portable-doc/mcp configFromEnv': "reads the server's settings",
  '@portable-doc/mcp createServer': 'starts the MCP server; its render tool calls the writers above',
  '@portable-doc/react PortableDoc': "a React element whose inner HTML is renderPortableDocument's",
  '@portable-doc/react embedBlocks': 'gives the embed block writers that renderPortableDocument takes as an option',
  '@portable-doc/react escapeAttr': 'escapes a string for an HTML attribute, not a document',
  '@portable-doc/react escapeHtml': 'escapes a string for HTML, not a document',
  '@portable-doc/react headingAnchors': 'lists the heading anchors a render writes; writes no HTML',
  '@portable-doc/text aliasTable': 'lists the old field names with their current names and reasons; writes no text',
  '@portable-doc/text currentNames': 'rewrites old field names in a doc to their current names; returns a doc, writes no text',
  '@portable-doc/text fromConfluence': 'reads Confluence storage format into blocks and notices',
  '@portable-doc/text fromHtml': 'reads an HTML page into blocks',
  '@portable-doc/text fromLatex': 'reads a LaTeX article into blocks and notices',
  '@portable-doc/text fromMarkdown': 'reads Markdown into blocks',
  '@portable-doc/text fromOrg': 'reads an Org file into blocks and notices',
  '@portable-doc/text readHtml': 'reads an HTML page into blocks and notices',
  '@portable-doc/text readMarkdown': 'reads Markdown into blocks and notices',
  '@portable-doc/text readMdx': 'reads MDX, Markdown with JSX, into blocks and notices',
  '@portable-doc/text toChatMessages': "writes chat messages, a list of strings under a platform's limit, not one document string; a block it has no form for reads as its words",
  '@portable-doc/text toEmailHtml': "writes an email body's inline-styled HTML for the block kinds a mail app shows; a block it has no style for reads as its words or not at all",
  '@portable-doc/text toExcerpt': 'writes the first words of a document as a one-line preview; leaving the rest out is its job',
  '@portable-doc/text toSlackBlocks': "writes Slack Block Kit messages, a list of block objects under Slack's limits, not one document string; the word test (writers-keep-words.test.mjs) runs it, and the escape test cannot, as mrkdwn has no escape for * _ ~ or `",
  '@portable-doc/validate compile': 'compiles a schema',
  '@portable-doc/validate validate': 'validates a document',
  '@portable-doc/validate walkDepth': "measures a document's depth",
};
