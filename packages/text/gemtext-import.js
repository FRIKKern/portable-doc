// SPDX-License-Identifier: Apache-2.0
// fromGemtext: a Gemini capsule's page (text/gemini, .gmi) as a doc. Gemtext is read a line at a time:
//   # ## ###              headings; a # on the page's first line is its title
//   => address words      a link: a run of them right after a paragraph whose every link's words are in
//                         that paragraph, in order, are links on those words (how a page written from
//                         prose lists its links; a link with no words has its address as its words);
//                         any other run is a list of links. An address that ends .png .jpg .jpeg
//                         .gif .webp .svg or .avif is an image, its words the alt
//   * words               a list item; a run of them one list
//   > words               a quote; a run of them one blockquote
//   ``` alt               opens and closes a preformatted block: code, the alt its lang when it is one word.
//                         A block whose every line is led by a space and that holds ``` once that space is
//                         off is one toGemtext led so it could not close early: each line loses that space
//   anything else         a paragraph; a blank line ends a run. A line toGemtext escaped (a zero-width
//                         space before what would read as line syntax) loses that one space, so its
//                         words read back as written
// Addresses: gemini:// and relative ones are kept as written (a path with a .. step is its words); any
// other scheme is kept only when safeUrl keeps it. No address is fetched and no file read. Every line is
// charged its length to the import's work meter (import-work.js) before it is read, and every search for
// a link's words its length; where the work passes the budget the rest is one plain paragraph, with the
// budget's notice.

import { importMeta } from './import-meta.js';
import { budgetNotice, meterFor } from './import-work.js';
import { safeUrl } from './util.js';

const text = (value) => ({ type: 'text', value });
const LINK = /^=>[ \t]*(\S+)(?:[ \t]+(.*))?$/;
const HEADING = /^(#{1,3})[ \t]*(.*)$/;
const IMAGE = /\.(?:png|jpe?g|gif|webp|svg|avif)(?:[?#]|$)/i;
const LANG = /^[\w+#.-]{1,40}$/;
// toGemtext's escape: one zero-width space before a line that would read as syntax, or before more of them.
const ESCAPED = /^\u200b(?=\u200b*(?:=>|#|\*|>|```))/;

/** A link's address as the doc keeps it, or null for its words only. */
function address(url) {
  if (/^gemini:\/\/[^/\s]/i.test(url)) return url;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return safeUrl(url);
  if (/^[/\\]{2}|[\x00-\x1f\x7f]/.test(url) || /(?:^|[/\\])\.\.(?:[/\\]|$)/.test(url)) return null;
  return url;
}

// toGemtext leads each line of code holding ``` with one space; that space comes off here, so the code reads
// back as written. A block it did not lead never holds ``` with every line's first space off: it would have been led.
function preCode(pre) {
  const led = pre.lines.length > 0 && pre.lines.every((l) => l.startsWith(' '));
  const unled = led ? pre.lines.map((l) => l.slice(1)).join('\n') : '';
  return { type: 'code', value: led && unled.includes('```') ? unled : pre.lines.join('\n'), ...(pre.lang ? { lang: pre.lang } : {}) };
}

const linkNode = ({ url, words }) => {
  const href = address(url);
  return href === null ? text(words || url) : { type: 'link', href, children: [text(words || url)] };
};

/**
 * A gemtext page as { doc, notices }, read by the rules above. `limits` are the import's (importLimits),
 * or the meter of an import already under way. Never throws.
 */
export function fromGemtext(gemtext, limits) {
  const meter = meterFor(limits);
  const lines = (typeof gemtext === 'string' ? gemtext : '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const count = lines.at(-1) === '' ? lines.length - 1 : lines.length;
  const blocks = [];
  const notices = [];
  let title;
  let pre = null; // the open ``` block: { lang, lines }
  let run = null; // the open run: { kind: 'links', 'list' or 'quote', block }
  let para = null; // the last paragraph, while => lines after it may be its links: { block, links }
  const open = (kind, block) => {
    blocks.push(block);
    run = { kind, block };
  };

  // The paragraph's links on its words when each link's words come in it, in order; else a list of them.
  const settle = () => {
    if (!para?.links.length) return void (para = null);
    const said = para.block.content[0].value;
    const content = [];
    let from = 0;
    for (const link of para.links) {
      // A => line with no words reads as its address (linkNode), as toGemtext writes a link whose words are it.
      const words = link.words || link.url;
      // Charged the span the search passes: to the match's end, or the rest of the words when none.
      const found = address(link.url) !== null ? said.indexOf(words, from) : -1;
      const at = meter.spend(found === -1 ? said.length - from : found + words.length - from) ? found : -1;
      if (at === -1) {
        open('links', { type: 'list', ordered: false, items: para.links.map((l) => [linkNode(l)]) });
        return void (para = null);
      }
      if (at > from) content.push(text(said.slice(from, at)));
      content.push(linkNode(link));
      from = at + words.length;
    }
    if (from < said.length) content.push(text(said.slice(from)));
    para.block.content = content;
    para = null;
  };

  let cut = null;
  for (let i = 0; i < count; i++) {
    const line = lines[i];
    if (!meter.spend(line.length + 2)) {
      cut = i;
      break;
    }
    if (pre) {
      if (line.startsWith('```')) {
        blocks.push(preCode(pre));
        pre = null;
      } else pre.lines.push(line);
      continue;
    }
    const link = LINK.exec(line);
    if (link && !IMAGE.test(link[1])) {
      const one = { url: link[1], words: (link[2] ?? '').trim() };
      if (para) para.links.push(one);
      else if (run?.kind === 'links') run.block.items.push([linkNode(one)]);
      else open('links', { type: 'list', ordered: false, items: [[linkNode(one)]] });
      continue;
    }
    settle();
    const item = /^\*[ \t]+(.*)$/.exec(line);
    const quote = /^>[ \t]?(.*)$/.exec(line);
    if (!(item && run?.kind === 'list') && !(quote && run?.kind === 'quote')) run = null;
    const heading = HEADING.exec(line);
    if (link) {
      const src = address(link[1]);
      const words = (link[2] ?? '').trim();
      blocks.push(src === null ? { type: 'paragraph', content: [text(words || link[1])] } : { type: 'image', src, ...(words ? { alt: words } : {}) });
    } else if (line.startsWith('```')) {
      const alt = line.slice(3).trim();
      pre = { lang: LANG.test(alt) ? alt : undefined, lines: [] };
    } else if (heading) {
      const words = heading[2].trim();
      if (words && heading[1] === '#' && i === 0) title = words;
      else if (words) blocks.push({ type: 'heading', level: heading[1].length, content: [text(words)] });
    } else if (item) {
      if (run) run.block.items.push([text(item[1].trim())]);
      else open('list', { type: 'list', ordered: false, items: [[text(item[1].trim())]] });
    } else if (quote) {
      if (run) run.block.content[0].value += `\n${quote[1]}`;
      else open('quote', { type: 'blockquote', content: [text(quote[1])] });
    } else if (line.trim()) {
      blocks.push({ type: 'paragraph', content: [text(line.trim().replace(ESCAPED, ''))] });
      para = { block: blocks.at(-1), links: [] };
    }
  }
  settle();
  if (pre) blocks.push(preCode(pre));
  if (cut !== null) {
    const rest = lines.slice(cut, count).join('\n').trim();
    if (rest) blocks.push({ type: 'paragraph', content: [text(rest)] });
    notices.push(budgetNotice(meter, `/blocks/${Math.max(0, blocks.length - 1)}`, cut + 1, count - cut));
  }
  return { doc: importMeta({ ...(title ? { title } : {}), blocks }), notices };
}
