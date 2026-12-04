// SPDX-License-Identifier: Apache-2.0
// What the format files in import-formats/ share, and import-formats.js gives on to the importers that
// read through them: a feed's root, a DokuWiki page's id, a file name's stem, and the Markdown and HTML
// readers that put a note's front matter or a page's head on the doc. Nothing here imports a node:
// module, so the playground bundles it.
import { fromOutliner, htmlMeta, importMeta, isOutliner, readHtml, readMarkdown, readMdx } from '@portable-doc/text';

/** A .xml file whose root element, past any prolog, is <rss> or <feed>: a feed. */
export const FEED_ROOT = /^\uFEFF?\s*(?:(?:<\?[^<>]*\?>|<!--(?:(?!-->)[^])*-->|<!DOCTYPE[^<>[]*(?:\[[^\]]*\])?\s*>)\s*)*<(rss|feed)[\s/>]/i;

/** A .txt file under a data/pages/ folder is a DokuWiki page: its id, the path below that folder (ns/page.txt as ns:page); else undefined. */
export const dokuPage = (name) => /(?:^|[/\\])data[/\\]pages[/\\](.+)\.txt$/i.exec(String(name ?? ''))?.[1].split(/[/\\]/).join(':');

/** A file name without its folder and last ending, as a CSV doc's title. */
export const stem = (name) => String(name ?? '').replace(/^.*[/\\]/, '').replace(/(.)\.[^.]*$/, '$1');

/**
 * A Markdown (with `mdx`, MDX) note as { doc, notices }: its front matter's title and meta on the doc.
 * A Logseq or Roam page (isOutliner, or any with `outliner`) reads as fromOutliner reads it.
 */
export function markdownDoc(text, { mdx = false, outliner = false, limits } = {}) {
  if (!mdx && (outliner || isOutliner(text))) return fromOutliner(text, limits);
  const { blocks, notices, front } = (mdx ? readMdx : readMarkdown)(text, limits);
  if (front && !front.keys) notices.unshift({ code: 'front_matter_kept', path: '/blocks/0', line: 1, lines: front.lines, fix: 'write each key as key: plain text' });
  const { title, ...meta } = front?.keys ?? {};
  return { doc: importMeta({ ...(title === undefined ? {} : { title }), ...(Object.keys(meta).length ? { meta } : {}), blocks }), notices };
}

/** An HTML page as { doc, notices }: readHtml (all of the page with `wholePage`, on `limits`, readHtml's or a meter), its <title> the title, its head's lang, author, date and keywords the meta. */
export function htmlDoc(text, { wholePage = false, limits } = {}) {
  const { blocks, notices, title } = readHtml(text, { wholePage, limits });
  const meta = htmlMeta(text);
  return { doc: importMeta({ ...(title ? { title } : {}), ...(Object.keys(meta).length ? { meta } : {}), blocks }), notices };
}
