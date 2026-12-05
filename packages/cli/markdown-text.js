// SPDX-License-Identifier: Apache-2.0
// Doc text in Markdown the editor renders (the lsp's hovers and inlay hint tooltips): the one escape for that
// format, so no word of a doc, a config or a references file becomes an image, a link, HTML or other markup.
// Every hover that shows such words goes through markdownText (as words) or markdownCode (as a code span).

/** `s` as Markdown words that show as written: each mark that starts markup (images, links, HTML, emphasis, code) backslash-escaped. */
// A bare address (https://…, www.…) has its : or . escaped too, so the renderer does not link it.
export const markdownText = (s) =>
  String(s)
    .replace(/[\\`*_{}[\]()#+!|<>~]/g, '\\$&')
    .replace(/:(?=\/\/)|(?<=\bwww)\./gi, '\\$&');

/** `s` as an inline code span that holds it whatever its backticks: a fence longer than its longest run, one line. */
export function markdownCode(s) {
  const text = String(s).replace(/\r\n|[\r\n]/g, ' ');
  let longest = 0;
  for (const run of text.match(/`+/g) ?? []) longest = Math.max(longest, run.length);
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

/** `s` (an address the code made, such as a file: uri) as a Markdown link's destination: ( ) [ ] < > \ ` and white space percent-encoded, so a file name cannot end the link and start another. */
export const markdownUrl = (s) => String(s).replace(/[\s()[\]<>\\`]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
