// SPDX-License-Identifier: Apache-2.0
// The render MCP tool. tools.js lists this file as the tool render, at its order; the bin's --help
// and the README's tool table are built from help, flow and readme. See tools.js.

import { validate } from '@portable-doc/validate';
import { FORMATS as TABLE, formatNames, formatRow, orList } from '../../cli/formats.js';
import { readBack, readBackList, readerOf } from '../../cli/read-back.js';
import { render } from '../render.js';
import { FORMATS as LOCAL, MAX_WIDTH, MIN_WIDTH, MODES, pageOf, renderLocal } from '../local.js';
import { CALLOUTS, MAX_HEADING_OFFSET, docOf, manOptions, textOptions } from '../render-options.js';
import { DOC, NETWORK, bad, checkDoc, result } from '../tool-kit.js';
import { VAR_NAME, fillVars } from '../../cli/vars.js';

/** The most entries and bytes the vars argument takes. */
export const MAX_VARS = 500;
export const MAX_VARS_BYTES = 64 * 1024;
/** The vars argument's schema, for render and check. */
export const VARS = {
  type: 'object',
  additionalProperties: { type: 'string' },
  description: 'portable-doc.json\'s vars as a value, such as { "product": "Acme" }: names of letters, digits and dashes to strings, at most 500 entries and 64 KiB; each {{name}} in the doc\'s text and link addresses is filled with its value, never in code, as the CLI fills them',
};

/** `args.vars` checked as portable-doc.json's vars are, or null when not given; a wrong entry is InvalidParams naming it. */
export function varsArg(args) {
  if (!Object.hasOwn(args, 'vars')) return null;
  const vars = args.vars;
  if (typeof vars !== 'object' || vars === null || Array.isArray(vars)) throw bad('vars must be an object of names to strings, such as { "product": "Acme" }');
  const entries = Object.entries(vars);
  if (entries.length > MAX_VARS) throw bad(`vars holds ${entries.length} entries; at most ${MAX_VARS}`);
  for (const [name, value] of entries) {
    const shown = JSON.stringify([...name].slice(0, 64).join(''));
    if (!VAR_NAME.test(name)) throw bad(`vars ${shown}: a name holds only letters, digits and dashes`);
    if (typeof value !== 'string') throw bad(`vars ${shown} must be a string, not ${value === null ? 'null' : Array.isArray(value) ? 'an array' : typeof value}`);
  }
  const bytes = new TextEncoder().encode(JSON.stringify(vars)).length;
  if (bytes > MAX_VARS_BYTES) throw bad(`vars is ${bytes} bytes; at most ${MAX_VARS_BYTES} (64 KiB)`);
  return vars;
}

export const order = 60;
export const help = 'render a doc as html, markdown or text';
export const flow = 'validate, then\n                                        html      ─► @portable-doc/react renderPortableDocument ─► { html }\n                                                      (BARKPARK_URL set: POST $BARKPARK_URL/v1/plugins/bulldocs/render)\n                                        markdown  ─► @portable-doc/text toMarkdown  ─► { markdown }\n                                        text      ─► @portable-doc/text toPlainText ─► { text }';
export const readme = '| `render` | `doc`, optional `format`: `html` (default), `markdown`, `text`, `slack`, `discord`, `email`, `latex`, `confluence`; optional `mode` for `markdown` only: `readable` (default), `round-trip`; optional `standalone` for `html` only (default `false`); optional `width` for `text` only, a whole number from 20 to 1000; optional `links`, readable mode only: `inline` (default) or `reference` for `markdown`, `inline` or `notes` for `text`; optional `heading_offset` for `markdown` readable only, a whole number from 0 to 5; optional `section`, a heading\'s id, anchor (`install` or `#install`) or JSON pointer; optional `omit_types` for `markdown` and `text` readable only and for `latex` and `confluence`, a list of block types; optional `callouts` for `markdown` readable only: `label` (default), `github`, `mkdocs` or `docusaurus`; optional `body` for `latex` only (default `false`); optional `name` and `man_section` for `man` only, the page\'s name and section, 1 (default) to 9, as `1` or `\'3p\'`; optional `read_back` (default `false`) for a format `import` reads back; optional `vars`, names to strings as `portable-doc.json`\'s `vars` (at most 500 entries and 64 KiB) | `{ html }`, `{ markdown }` or `{ text }`; `slack` and `discord` give `{ messages }`, chat messages each under the platform\'s limit (4000, 2000), split between blocks and never inside a code fence, as `toChatMessages(doc, { flavor })` writes them; `email` gives `{ html, text, subject }`, an email ready to send, always locally: `html` the body styled inline for mail apps, `toEmailHtml(doc)` as `portable-doc render --format email` writes it, `text` the plain-text part, `toPlainText(doc, { width: 72, links: \'notes\' })`, and `subject` the doc\'s `title`, else its first heading\'s text, else `PortableDoc`, as `examples/email` picks it; `email` takes `section`, and `standalone`, `links` or `heading_offset` with it is `InvalidParams` naming the format each applies to; `latex` gives `{ latex }`, the doc as a LaTeX article, `toLatex(doc)` as `portable-doc render --format latex` writes it, and with `body: true` only its body, without the preamble, to paste into a preamble of your own; `confluence` gives `{ confluence }`, the doc as Confluence storage format, `toConfluence(doc)` as `portable-doc render --format confluence` writes it; both render locally and take `section` and `omit_types`; `round-trip` gives `{ markdown, lost }`, Markdown that `fromMarkdown` reads back; `standalone: true` gives `{ html }` as one whole page that opens offline, the page `portable-doc render --standalone` writes, titled by the doc\'s `title`, else its `meta.title`, else `PortableDoc`, with `lang` and `dir` on `<html>` from its `meta` as the CLI reads them (`lang="en"` when it has none) (from the reader\'s html too when `BARKPARK_URL` is set; an unbuilt stylesheet is a tool error naming `npm run react:build`); `width` wraps `{ text }` at that many cells, as `toPlainText(doc, { width })` does, such as 72 for an email; `links` and `heading_offset` are what `toMarkdown(doc, { links: \'reference\', headingOffset })` and `toPlainText(doc, { links: \'notes\' })` take: reference links with their addresses under the Markdown, a numbered note per address under the text, headings moved down that many levels (`1` turns `#` into `##`); `section` renders only that heading and the blocks under it, as the `section` tool cuts them, in every format and through the reader too, the doc cut before it is sent, and one that names no heading is `InvalidParams` worded as the `section` tool\'s; `omit_types` leaves blocks of those types out at any depth, as `toMarkdown(doc, { omitTypes: [\'code\'] })` does, and an entry that is not a block type is `InvalidParams` naming the closest one; one for the wrong format or with `round-trip` is `InvalidParams` naming it; `read_back: true` gives `{ output, changed }`, the output under `output` and each top-level block that came back another type, lost words or was not found when it is read back as `import` reads that format, `{ path, from, to, lost }` (`to` null when not found), as `portable-doc render --read-back` lists them; a format with no reader is `InvalidParams` naming those with one; `vars` fills each `{{name}}` in the doc\'s text and link addresses with its value in every format, never in code, as `portable-doc render` fills `portable-doc.json`\'s vars, an unknown `{{name}}` kept as written; a name that is not letters, digits and dashes or a value that is not a string is `InvalidParams` naming the entry; a broken doc is a tool error `{ error, errors, more }` |';

// The formats MCP render takes, from the table portable-doc render --format reads (cli/formats.js).
const FORMATS = formatNames({ mcp: true });
const ROWS = TABLE.filter((row) => row.mcp);
const takes = (row) => ['section', ...row.options].join(', ');
const FORMAT_LIST = `Every format, from the table portable-doc render --format reads, gives what the CLI writes. ${ROWS.map((row) => `${row.name}: ${row.about}, under ${row.key}${row.binary ? ' as base64, with bytes' : ''}; takes ${takes(row)}`).join('. ')}.`;

export const schema = {
  annotations: NETWORK,
  description: `Render a PortableDoc. format html (the default) gives { html }: from Barkpark's reader when BARKPARK_URL is set, else locally with @portable-doc/react. markdown gives { markdown } and text gives { text }, always locally with @portable-doc/text. slack and discord give { messages }, the doc as chat messages in Slack mrkdwn or Discord Markdown, each under the platform's limit (4000, 2000), split between blocks and never inside a code fence, as toChatMessages writes them. email gives { html, text, subject }, an email ready to send, always locally: html the body styled inline for mail apps, as toEmailHtml and portable-doc render --format email write it; text the plain-text part wrapped at 72 with its links as numbered notes; subject the doc's title, else its first heading's text, else PortableDoc. email takes section and none of standalone, width, links, heading_offset or omit_types. latex gives { latex }, the doc as a LaTeX article, as toLatex and portable-doc render --format latex write it; body: true gives only its body, without \\documentclass or the preamble, for a team's own preamble. confluence gives { confluence }, the doc as Confluence storage format (the XHTML a Confluence page body is saved as), as toConfluence and portable-doc render --format confluence write it. Both render locally, take section and omit_types, and refuse a broken doc as the other formats do. man gives { man }, the doc as a roff man page, as toMan and portable-doc render --format man print it; name sets the name in its .TH header (else the doc's title) and man_section its section, 1 (the default) to 9, as 1 or '3p', as --name and --man-section do. docx gives { docx, bytes }: docx the base64 of the Word file portable-doc render --format docx writes, bytes its size; it renders locally and fetches nothing: an http or https image is its alt text linked to its address, a data:image png, jpeg or gif is packed in, and a local path is left out with a line in notices, since no file is read. docx takes section and omit_types and none of standalone, width, links or heading_offset; a file over the reply limit is a tool error naming its size. mode round-trip, for markdown only, gives { markdown, lost }: Markdown that @portable-doc/text fromMarkdown reads back, with the blocks it could not keep listed in lost. standalone: true, for html only, gives { html } as one whole page that opens offline, as portable-doc render --standalone writes it: the doc's title (else PortableDoc) and the stylesheet inline. width, for text only, a whole number from ${MIN_WIDTH} to ${MAX_WIDTH}, wraps { text } at that many cells, as toPlainText does, such as 72 for an email. links, readable mode only: 'reference' for markdown gives numbered reference links with their addresses under the text, and 'notes' for text gives [1] after each link with a numbered note per address, as for an email; 'inline' (the default) keeps them in place. heading_offset, for markdown readable only, a whole number from 0 to ${MAX_HEADING_OFFSET}, moves every heading that many levels down, such as 1 to turn # into ##. section, a heading's id, its anchor (install or #install) or its JSON pointer, as the section tool takes it, renders only that heading and the blocks under it, in every format. omit_types, for markdown and text readable only and for latex, confluence and docx, leaves blocks of those types out at any depth, such as ['code']. read_back: true, for a format import reads back (${readBackList(FORMATS)}), gives { output, changed } instead: the output under output, read back in memory as import reads that format, its blocks matched as diff matches them, and in changed each top-level block that came back another type, lost words or was not found, as { path, from, to, lost } (to null when not found), as portable-doc render --read-back lists them. callouts, for markdown readable only: 'github' writes each callout as a GitHub alert, 'mkdocs' as a MkDocs Material admonition (!!! note "Title", its body four spaces in) and tabs as === "Label" content tabs, 'docusaurus' as a :::note[Title] admonition and tabs as <Tabs> MDX; 'label' (the default) writes > **Warning:** text. vars, names to strings as portable-doc.json's vars, fills each {{name}} in the doc's text and link addresses with its value in every format, never in code, as portable-doc render does; an unknown {{name}} is kept as written (check names it). A local render validates first: a broken doc is a tool error with the validator's errors. ${FORMAT_LIST}`,
  inputSchema: {
    type: 'object',
    properties: {
      doc: DOC,
      format: { type: 'string', enum: FORMATS, default: 'html', description: orList(ROWS.map((row) => (row.binary ? `${row.name} (${row.about} as base64)` : row.name))) },
      mode: { type: 'string', enum: MODES, description: 'markdown only: leave it out for readable, or round-trip for Markdown that reads back' },
      standalone: { type: 'boolean', default: false, description: 'html only: true gives one whole page, title and stylesheet inline' },
      width: { type: 'integer', minimum: MIN_WIDTH, maximum: MAX_WIDTH, description: 'text only: wrap at this many cells, such as 72 for an email' },
      links: { type: 'string', enum: ['inline', 'reference', 'notes'], description: "markdown: inline or reference; text: inline or notes; not with mode round-trip" },
      heading_offset: { type: 'integer', minimum: 0, maximum: MAX_HEADING_OFFSET, description: 'markdown readable only: move every heading this many levels down' },
      section: { type: 'string', description: "only this heading and the blocks under it: its id, anchor (#install) or JSON pointer, as section takes it" },
      omit_types: { type: 'array', items: { type: 'string' }, description: "markdown and text readable only, latex, confluence and docx: block types left out at any depth, such as ['code']" },
      callouts: { type: 'string', enum: CALLOUTS, description: 'markdown readable only: label (default), github alerts, or mkdocs or docusaurus admonitions and content tabs' },
      body: { type: 'boolean', default: false, description: 'latex only: true gives the body alone, no \\documentclass or preamble, for your own preamble' },
      name: { type: 'string', description: "man only: the name in the page's .TH header, else the doc's title" },
      man_section: { type: ['integer', 'string'], description: "man only: the page's section, 1 (the default) to 9, as 1 or '3p'" },
      read_back: { type: 'boolean', default: false, description: 'a format import reads back only: true gives { output, changed }, each top-level block a trip through the format changed' },
      vars: VARS,
    },
    required: ['doc'],
    additionalProperties: false,
  },
};

export async function handler(args, size, config) {
  checkDoc(args.doc, size);
  const format = Object.hasOwn(args, 'format') ? args.format : 'html';
  if (!FORMATS.includes(format)) throw bad(`format must be one of ${FORMATS.join(', ')}`, 'unknown_format');
  const row = formatRow(format);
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
  const readsBack = Object.hasOwn(args, 'read_back') ? args.read_back : false;
  if (typeof readsBack !== 'boolean') throw bad('read_back must be true or false');
  if (readsBack && readerOf(format) === undefined) throw bad(`read_back is for a format import reads back, ${readBackList(FORMATS)}; ${format} has no reader`);
  const options = textOptions(args, format, mode);
  const man = manOptions(args, format);
  const vars = varsArg(args);
  // vars filled in the output, never in code, as portable-doc render fills portable-doc.json's (cli/vars.js).
  const doc = fillVars(docOf(args, mode), vars).doc;
  if (format === 'html' && config.base) {
    const rendered = await render(doc, config);
    if (!rendered.ok) return result({ error: rendered.error }, true, 'render');
    const page = standalone ? pageOf(doc, rendered.html) : { ok: true, value: { html: rendered.html } };
    return result(readsBack && page.ok ? readBackValue(doc, row, page.value) : page.value, !page.ok, 'render');
  }
  const local = LOCAL.includes(format) ? await renderLocal(doc, format, mode, standalone, width, options) : rowLocal(row, doc, man);
  return result(readsBack && local.ok ? readBackValue(doc, row, local.value) : local.value, !local.ok, 'render');
}

// With read_back: the output under output, what else the reply held, and each block the trip changed (cli/read-back.js).
function readBackValue(doc, row, value) {
  const { [row.key]: output, ...rest } = value;
  return { output, ...rest, changed: readBack(doc, row.name, output) };
}

// A format renderLocal does not know, written by its row as portable-doc render --format writes it:
// validated first as renderLocal does, a file as base64 with its size.
function rowLocal(row, doc, options = {}) {
  const checked = validate(doc);
  if (!checked.ok) {
    const n = checked.errors.length + (checked.more ?? 0);
    const more = checked.more ? { more: checked.more } : {};
    return { ok: false, value: { error: `the doc does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: checked.errors, ...more } };
  }
  const value = row.write(doc, options);
  if (!row.binary) return { ok: true, value: { [row.key]: value } };
  return { ok: true, value: { [row.key]: value.data.toString('base64'), bytes: value.data.length, ...(value.notes.length ? { notices: value.notes } : {}) } };
}
