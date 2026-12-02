// SPDX-License-Identifier: Apache-2.0
// Every format a doc is rendered in, one row per writer. `portable-doc render --format` (its check,
// usage and completion) and the MCP render tool (its enum, check and description) both read this
// table, so a writer added here is reachable from both with no other edit.

import { toChatMessages, toConfluence, toEmailHtml, toLatex, toMan, toMarkdown, toPlainText, toSlackBlocks } from '@portable-doc/text';
import { toDocx } from './docx.js';
import { toIpynb } from './notebook-export.js';

/**
 * Each row: `name`, the --format and MCP format value; `runs`, the writer function it runs; `key`,
 * the field MCP render gives its output under; `what`, a few words on it for the help (none when the
 * name says it); `options`, the render flags that apply only to it; `binary`, write gives bytes (MCP
 * gives them as base64, the CLI needs -o); `mcp`, MCP render may run it (a local writer that reads
 * and fetches nothing). `write(doc, options)` gives the output: a string, bytes, or a value MCP gives
 * as is and the CLI prints as JSON under `key`. Options: name and section (man), language (ipynb),
 * body (latex), base and files (docx's images), notice(line) for what a writer could not keep.
 * html has no write: each side renders it its own way (the React build, the reader, a page).
 */
export const OUTPUT_FORMATS = [
  { name: 'html', runs: 'renderPortableDocument', key: 'html', options: ['standalone', 'template', 'social', 'base-url', 'heading-ids', 'wikilinks'], binary: false, mcp: true, write: null },
  { name: 'markdown', runs: 'toMarkdown', key: 'markdown', options: ['links', 'images', 'front-matter', 'callouts', 'round-trip', 'wikilinks'], binary: false, mcp: true, write: (doc, o) => toMarkdown(doc, o) },
  { name: 'text', runs: 'toPlainText', key: 'text', options: ['width', 'links', 'images'], binary: false, mcp: true, write: (doc, o) => toPlainText(doc, o) },
  { name: 'email', runs: 'toEmailHtml', key: 'html', what: 'html styled inline for mail', options: [], binary: false, mcp: true, write: (doc) => toEmailHtml(doc) },
  {
    name: 'latex',
    runs: 'toLatex',
    key: 'latex',
    what: 'a LaTeX article; build a doc you did not write with pdflatex -no-shell-escape, openin_any=p and openout_any=p, in an empty folder, never lualatex',
    options: [],
    binary: false,
    mcp: true,
    write: (doc, o) => toLatex(doc, { body: o.body === true }),
  },
  { name: 'confluence', runs: 'toConfluence', key: 'confluence', what: 'Confluence storage format', options: [], binary: false, mcp: true, write: (doc) => toConfluence(doc) },
  { name: 'man', runs: 'toMan', key: 'man', what: 'a roff man page', options: ['man-section', 'name'], binary: false, mcp: true, write: (doc, o) => toMan(doc, { name: o.name, section: o.section }) },
  {
    name: 'docx',
    runs: 'toDocx',
    key: 'docx',
    what: 'a Word file',
    options: [],
    binary: true,
    mcp: true,
    write: (doc, o) => {
      const { data, notes } = toDocx(doc, { base: o.base ?? '.', files: o.files !== false });
      for (const note of notes) o.notice?.(note);
      return data;
    },
  },
  { name: 'ipynb', runs: 'toIpynb', key: 'ipynb', what: 'a Jupyter notebook', options: ['language'], binary: false, mcp: true, write: (doc, o) => toIpynb(doc, { language: o.language }) },
  {
    name: 'slack-blocks',
    runs: 'toSlackBlocks',
    key: 'messages',
    what: 'Slack Block Kit messages as JSON, for a bot to send; nothing is sent',
    options: [],
    binary: false,
    mcp: true,
    write: (doc) => toSlackBlocks(doc).messages,
  },
  { name: 'slack', runs: 'toChatMessages', key: 'messages', what: 'chat messages in Slack mrkdwn, each under 4000 characters', options: [], binary: false, mcp: true, write: (doc) => toChatMessages(doc, { flavor: 'slack' }) },
  { name: 'discord', runs: 'toChatMessages', key: 'messages', what: 'chat messages in Discord Markdown, each under 2000 characters', options: [], binary: false, mcp: true, write: (doc) => toChatMessages(doc, { flavor: 'discord' }) },
];

/** The row for format `name`, or undefined. */
export const formatRow = (name) => OUTPUT_FORMATS.find((f) => f.name === name);

/** `words` as a list in prose: a, b or c. */
export const orList = (words) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} or ${words.at(-1)}`);

/** A row's name with its words, as render's help gives it: `docx (a Word file; needs -o)`, and `(the default)` for `fallback`. */
export const described = (f, fallback) => {
  const words = [f.name === fallback && 'the default', f.what, f.binary && 'needs -o'].filter(Boolean).join('; ');
  return words ? `${f.name} (${words})` : f.name;
};

/** What the CLI prints for `value`, a row's write output: a string or bytes as they are, any other value as JSON under the row's key. */
export const printed = (f, value) => (typeof value === 'string' || Buffer.isBuffer(value) ? value : `${JSON.stringify({ [f.key]: value }, null, 2)}\n`);

/** `text` wrapped at `width` columns, each line after the first indented by `indent` spaces. */
export function wrapped(text, indent, width = 100) {
  const lines = [''];
  for (const word of text.split(' ')) {
    const line = lines.at(-1);
    if (line && indent + line.length + 1 + word.length > width) lines.push(word);
    else lines[lines.length - 1] = line ? `${line} ${word}` : word;
  }
  return lines.join(`\n${' '.repeat(indent)}`);
}
