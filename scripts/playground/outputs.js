// The playground's other views of a doc, and Markdown into a doc. Plain
// functions, so the tests run them without a browser.
import { readMarkdown, toMarkdown, toPlainText } from '@portable-doc/text';
import { stats } from '../../packages/cli/doc-stats.js';
import { headingsOf } from './outline.js';
import { tidyJson } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/**
 * The doc as Markdown and as plain text, as @portable-doc/text writes them, and `roundTrip`:
 * { markdown, lost }, Markdown that import reads back as the same blocks and each block it
 * could not keep ({ path, id, type, reason }).
 */
export const outputsOf = (doc) => ({ markdown: toMarkdown(doc), text: toPlainText(doc), roundTrip: toMarkdown(doc, { mode: 'round-trip' }) });

/**
 * The Check pane's size line, such as '412 words · 6 headings · 9 links · about 2 min read':
 * counted by the same code as `portable-doc stats`, so the two never disagree.
 */
export function sizeOf(doc) {
  const { words, headings, links, minutes } = stats(doc);
  const counted = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  return { words, headings, links, minutes, line: `${counted(words, 'word')} · ${counted(headings, 'heading')} · ${counted(links, 'link')} · about ${minutes} min read` };
}

/**
 * Markdown as a new doc for the editor (plain front matter as its title and meta, as
 * portable-doc import takes it), how many blocks it has, and readMarkdown's notices
 * (a fence kept as code, text cut by the budget, an old name dropped). Its JSON takes
 * the share links' path: laid out like the examples while that stays under `limit`
 * bytes, else as sent; a doc whose JSON alone passes `limit` is refused with { error }.
 */
export function docFromMarkdown(markdown, limit = MAX_DOC_BYTES) {
  const { blocks, notices, front } = readMarkdown(markdown);
  if (front && !front.keys) notices.unshift({ code: 'front_matter_kept', path: '/blocks/0', line: 1, lines: front.lines, fix: 'write each key as key: plain text' });
  const { title, ...meta } = front?.keys ?? {};
  const compact = JSON.stringify({ ...(title === undefined ? {} : { title }), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  if (overCap(compact, limit)) return { error: `The Markdown makes a doc too big for the editor (over ${limit / 1_000_000} MB)`, blocks: blocks.length, notices };
  return { text: tidyJson(compact, limit), blocks: blocks.length, notices };
}

const FILES = {
  markdown: ['md', 'text/markdown;charset=utf-8'],
  text: ['txt', 'text/plain;charset=utf-8'],
};

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Lowercase ASCII letters, digits and single dashes, at most 60 characters.
const slugOf = (s) =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 60).replace(/-+$/, '');

/**
 * What a download of `doc` is called: { title, slug } from its title field, else its first
 * heading's plain text; { title: 'doc', slug: 'doc' } when neither gives a usable name.
 */
export function nameOf(doc) {
  const candidates = [doc && typeof doc === 'object' && !Array.isArray(doc) ? doc.title : undefined];
  if (doc) candidates.push(headingsOf(doc)[0]?.text);
  for (const c of candidates) {
    const title = typeof c === 'string' ? c.replace(/\s+/g, ' ').trim() : '';
    const slug = slugOf(title);
    if (slug) return { title, slug };
  }
  return { title: 'doc', slug: 'doc' };
}

/**
 * What the Download button saves for the open `tab`: { name, type, text }, or null when
 * there is nothing to save. The Render tab saves the doc's `json`; the HTML tab a whole
 * page around the view's HTML that links `stylesheet`; Markdown and Text their view.
 * Files are named after `doc` (the parsed doc) by nameOf, and the page carries its title.
 */
export function downloadOf(tab, view, json, stylesheet = 'paper-surface.css', doc = undefined) {
  const { title, slug } = nameOf(doc);
  if (tab === 'render') return json?.trim() ? { name: `${slug}.json`, type: 'application/json', text: json.endsWith('\n') ? json : `${json}\n` } : null;
  if (tab === 'html') {
    if (!view?.html) return null;
    const href = String(stylesheet).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const text = `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n<link rel="stylesheet" href="${href}">\n</head>\n<body>\n<div class="bp-paper-surface bp-paper-article">\n${view.html}\n</div>\n</body>\n</html>\n`;
    return { name: `${slug}.html`, type: 'text/html;charset=utf-8', text };
  }
  const file = FILES[tab];
  return file && view?.[tab] ? { name: `${slug}.${file[0]}`, type: file[1], text: view[tab] } : null;
}
