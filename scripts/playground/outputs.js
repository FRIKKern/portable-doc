// The playground's other views of a doc, and Markdown into a doc. Plain
// functions, so the tests run them without a browser.
import { readMarkdown, toMarkdown, toPlainText } from '@portable-doc/text';
import { tidyJson } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/** The doc as Markdown and as plain text, as @portable-doc/text writes them. */
export const outputsOf = (doc) => ({ markdown: toMarkdown(doc), text: toPlainText(doc) });

/**
 * Markdown as a new doc for the editor, how many blocks it has, and readMarkdown's notices
 * (a fence kept as code, text cut by the budget, an old name dropped). Its JSON takes
 * the share links' path: laid out like the examples while that stays under `limit`
 * bytes, else as sent; a doc whose JSON alone passes `limit` is refused with { error }.
 */
export function docFromMarkdown(markdown, limit = MAX_DOC_BYTES) {
  const { blocks, notices } = readMarkdown(markdown);
  const compact = JSON.stringify({ blocks });
  if (overCap(compact, limit)) return { error: `The Markdown makes a doc too big for the editor (over ${limit / 1_000_000} MB)`, blocks: blocks.length, notices };
  return { text: tidyJson(compact, limit), blocks: blocks.length, notices };
}

const FILES = {
  markdown: ['doc.md', 'text/markdown;charset=utf-8'],
  text: ['doc.txt', 'text/plain;charset=utf-8'],
};

/**
 * What the Download button saves for the open `tab`: { name, type, text }, or null when
 * there is nothing to save. The Render tab saves the doc's `json`; the HTML tab a whole
 * page around the view's HTML that links `stylesheet`; Markdown and Text their view.
 */
export function downloadOf(tab, view, json, stylesheet = 'paper-surface.css') {
  if (tab === 'render') return json?.trim() ? { name: 'doc.json', type: 'application/json', text: json.endsWith('\n') ? json : `${json}\n` } : null;
  if (tab === 'html') {
    if (!view?.html) return null;
    const href = String(stylesheet).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const text = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>doc</title>\n<link rel="stylesheet" href="${href}">\n</head>\n<body>\n<div class="bp-paper-surface bp-paper-article">\n${view.html}\n</div>\n</body>\n</html>\n`;
    return { name: 'doc.html', type: 'text/html;charset=utf-8', text };
  }
  const file = FILES[tab];
  return file && view?.[tab] ? { name: file[0], type: file[1], text: view[tab] } : null;
}

const COPIES = { html: 'HTML', markdown: 'Markdown', text: 'text' };

/**
 * What the Copy button puts on the clipboard for the open `tab`: { label, text }, or null
 * when the tab is empty. The Render tab copies the doc's `json` with a final newline; the
 * others what their pane shows.
 */
export function copyOf(tab, view, json) {
  if (tab === 'render') return json?.trim() ? { label: 'JSON', text: json.endsWith('\n') ? json : `${json}\n` } : null;
  return COPIES[tab] && view?.[tab] ? { label: COPIES[tab], text: view[tab] } : null;
}
