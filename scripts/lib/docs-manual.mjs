// The docs site's whole manual on one page, manual.html, to read offline or print to PDF: each page of the
// header's nav in its order (the playground and the home page's sections left out), then every block type page
// as an appendix, in the home page's order, under one contents list. It is read back from the pages the build
// just wrote, so it never drifts from them. Each page becomes a part whose anchor is its name ('cli',
// 'blocks-paragraph'); each id in it gets that name and `--` in front ('cli--install'), so ids stay unique.
import fs from 'node:fs';
import path from 'node:path';

/** A page's part name, also its anchor in the manual: 'cli' for cli.html, 'blocks-paragraph' for blocks/paragraph.html. */
export const partName = (file) => file.replace(/\.html$/, '').replaceAll('/', '-');

// Attributes that name ids, one or a list, and attributes that hold a link.
const ID_LISTS = new Set(['for', 'aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'list', 'headers']);
const LINKS = new Set(['href', 'xlink:href', 'src']);
const ATTR = /(\s)([a-zA-Z][\w:-]*)="([^"]*)"/g;

// `tag` with each id prefixed with `name--` and each link resolved by `link`.
const rewriteTag = (tag, name, link) => tag.replace(ATTR, (all, space, attr, value) => {
  const key = attr.toLowerCase();
  if (key === 'id') return `${space}${attr}="${name}--${value}"`;
  if (ID_LISTS.has(key)) return `${space}${attr}="${value.split(/\s+/).filter(Boolean).map((id) => `${name}--${id}`).join(' ')}"`;
  if (LINKS.has(key)) return `${space}${attr}="${link(value)}"`;
  return all;
});

// A link of the page `file`, as the manual holds it: an address with a scheme or from the site's root is kept;
// a #fragment, or a link to a page in `parts`, becomes an in-page anchor; any other site file (the playground,
// a stylesheet, a picture) a path from the site's root. A fragment holding `=` is a page's own state, not a place.
function resolver(file, parts) {
  const dir = path.posix.dirname(file);
  return (href) => {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(href)) return href;
    const at = href.indexOf('#');
    const where = at === -1 ? href : href.slice(0, at);
    const fragment = at === -1 ? null : href.slice(at + 1);
    const target = where ? path.posix.normalize(path.posix.join(dir, where)) : file;
    if (!parts.has(target) || fragment?.includes('=')) return at === -1 ? target : `${target}#${fragment}`;
    return fragment === null || fragment === '' || fragment === 'top' ? `#${partName(target)}` : `#${partName(target)}--${fragment}`;
  };
}

/**
 * The <main> of the page `file` (its HTML `html`) as a part of the manual, for the pages `parts` (a Set of
 * file names): its scripts, its own contents list and its Previous and Next links dropped, every id prefixed
 * with the part's name and each link resolved as resolver says.
 */
export function manualPart(file, html, parts) {
  const name = partName(file);
  const link = resolver(file, parts);
  return (/<main>([\s\S]*)<\/main>/.exec(html)?.[1] ?? '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<nav class="(?:contents|neighbours)"[\s\S]*?<\/nav>/g, '')
    .replace(/<[a-zA-Z][^>]*>/g, (tag) => rewriteTag(tag, name, link));
}

// A part's h2 headings that have an anchor, their own or their section's, as contents entries.
function partHeadings(body) {
  const idOf = (attrs) => /\sid="([^"]+)"/.exec(attrs ?? '')?.[1];
  return [...body.matchAll(/(?:<(?:section|article)\b([^>]*)>\s*)?<h2\b([^>]*)>([\s\S]*?)<\/h2>/g)]
    .map((m) => [idOf(m[2]) ?? idOf(m[1]), m[3].replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()])
    .filter(([id, text]) => id && text);
}

// The page's head beyond the site layout: its stylesheets and styles, links resolved from the site's root.
function headExtras(file, html, parts) {
  const extra = /<\/title>([\s\S]*?)\n<style>/.exec(html)?.[1] ?? '';
  const link = resolver(file, parts);
  return [...extra.matchAll(/<link\b[^>]*>|<style\b[\s\S]*?<\/style>/g)].map(([element]) => element.replace(/^<link\b[^>]*>/, (tag) => rewriteTag(tag, '', link)));
}

const manualCss = `<style>
  .manual .part { margin-top: 56px; padding-top: 8px; border-top: 1px solid #bcd0cb; } .manual .part h1 { font-size: clamp(1.8rem, 4vw, 2.6rem); }
  .manual > .contents { display: block; } .manual > .contents ol { padding-left: 22px; line-height: 1.6; } .manual > .contents ol ol { columns: 16em; }
  @media print {
    body > header, .site-search, .anchor, .try-it, .find { display: none !important; }
    html body > main { width: auto; padding: 0; } .manual .part { break-before: page; margin: 0; border: 0; }
    .manual h1, .manual h2, .manual h3 { break-after: avoid; } .manual pre, .manual .source { white-space: pre-wrap; overflow: visible; }
    .manual a[href^="http"]::after { content: " (" attr(href) ")"; font-size: .85em; overflow-wrap: anywhere; }
  }
</style>`;

/**
 * Writes manual.html into `staging` from the pages already there: the plain .html pages of `nav` (the header's
 * [href, label] list) but the playground, then blocks/<type>.html for each of `blockOrder`. Returns its parts' files.
 */
export function writeManual(staging, page, stamp, nav, blockOrder) {
  const pages = nav.map(([href]) => href).filter((href) => /^[\w-]+\.html$/.test(href) && href !== 'playground.html' && href !== 'index.html');
  const blocks = blockOrder.map((type) => `blocks/${type}.html`);
  const parts = new Set([...pages, ...blocks]);
  const head = new Set();
  const read = (file) => {
    const html = fs.readFileSync(path.join(staging, file), 'utf8');
    for (const element of headExtras(file, html, parts)) head.add(element);
    const body = manualPart(file, html, parts);
    const title = (/<title>([\s\S]*?) · PortableDoc<\/title>/.exec(html)?.[1] ?? file).trim();
    return { file, name: partName(file), title, body };
  };
  const main = pages.map(read);
  const appendix = blocks.map(read);
  const entry = (part, sub) => `<li><a href="#${part.name}">${part.title}</a>${sub.length ? `<ol>${sub.join('')}</ol>` : ''}</li>`;
  const contents = [
    ...main.map((part) => entry(part, partHeadings(part.body).map(([id, text]) => `<li><a href="#${id}">${text}</a></li>`))),
    `<li><a href="#appendix">Appendix: block types</a><ol>${appendix.map((part) => `<li><a href="#${part.name}"><code>${part.title}</code></a></li>`).join('')}</ol></li>`,
  ].join('');
  const section = (part) => `<section class="part" id="${part.name}">${part.body}</section>`;
  const body = `<div class="manual"><h1>PortableDoc manual</h1><p class="lede">The whole manual on one page, to read offline or print to PDF: ${main.map((part) => part.title).join(', ')}, then every block type.</p><p class="stamp">Pack stamp <code>${stamp}</code></p>`
    + `<nav class="contents" id="contents" aria-label="Contents"><h2>Contents</h2><ol>${contents}</ol></nav>${main.map(section).join('')}`
    + `<section class="part" id="appendix"><h1>Appendix: block types</h1><p>${appendix.length} block types, one part each, as on their own pages.</p></section>${appendix.map(section).join('')}</div>`;
  fs.writeFileSync(path.join(staging, 'manual.html'), page('Manual', stamp, body, { htmlAttrs: ' data-theme="light"', head: `${[...head].join('')}${manualCss}` }));
  return [...parts];
}
