// manual.html: the whole manual as one page, for reading offline or printing to PDF. It is built last, from the
// pages the generator already wrote, so it never drifts from them: each part is a page's <main>, its ids prefixed
// with the page's name so they stay unique, its links to other parts turned into in-page anchors, and its own
// contents list, Previous/Next links and scripts left out. One contents list leads; the block type pages follow
// as an appendix. The parts sit in a data-search="skip" box, so search finds each word on its own page only.
import fs from 'node:fs';
import path from 'node:path';

// The site's nav order (generate-docs-site.mjs page()), with Recipes after Examples. The playground and the
// conformance table are left out: one is a tool, the other one wide table.
export const MANUAL_PAGES = ['spec.html', 'codes.html', 'lint-rules.html', 'cli.html', 'mcp.html', 'formats.html', 'old-names.html', 'starters.html', 'examples.html', 'recipes.html'];

const escapeHtml = (value) => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/)/i;
const ID_ATTRS = new Set(['id', 'for', 'aria-controls', 'aria-labelledby', 'aria-describedby']);

/** A page's anchor in the manual: its file name without .html; a block page's is block-<type>. */
export const partId = (file) => file.replace(/\.html$/, '').replace(/^blocks\//, 'block-');

/** A link or source from `file` as the manual at the site's root reads it. */
export function manualHref(file, href, parts) {
  if (!href || EXTERNAL.test(href)) return href;
  const hash = href.indexOf('#');
  const target = hash === -1 ? href : href.slice(0, hash);
  const fragment = hash === -1 ? null : href.slice(hash + 1);
  const anchor = (part) => (fragment === null || fragment === '' || fragment === 'top' ? `#${partId(part)}` : `#${partId(part)}-${fragment}`);
  if (!target) return anchor(file);
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), target));
  if (parts.has(resolved) && !fragment?.includes('=')) return anchor(resolved);
  return fragment === null ? resolved : `${resolved}#${fragment}`;
}

/** The <main> of a built page `file` as a part of the manual. */
export function manualPart(file, html, parts) {
  const main = /<main>([\s\S]*)<\/main>/.exec(html)?.[1];
  if (main === undefined) throw new Error(`manual: ${file} has no <main>`);
  const prefix = partId(file);
  return main
    .replace(/<(script|nav)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/(\s)([a-z-]+)="([^"]*)"/g, (whole, space, name, value) => {
      if (ID_ATTRS.has(name)) return `${space}${name}="${value.split(' ').map((id) => (id ? `${prefix}-${id}` : id)).join(' ')}"`;
      if (name === 'href' || name === 'src') return `${space}${name}="${manualHref(file, value, parts)}"`;
      return whole;
    });
}

// A page's own <head> extras (the stylesheets page() is given), resolved from the site's root.
const headParts = (file, html) => [...(/<\/title>([\s\S]*?)\n<style>/.exec(html)?.[1] ?? '').matchAll(/<link\b[^>]*>|<style\b[\s\S]*?<\/style>/g)]
  .map(([element]) => element.replace(/\shref="([^"]*)"/, (_, href) => ` href="${manualHref(file, href, new Set())}"`));

const titleOf = (html) => (/<title>([\s\S]*?) · PortableDoc<\/title>/.exec(html)?.[1] ?? '');

const manualCss = `<style>
  .manual-contents ol { line-height: 1.7; } .manual-contents ol ol { columns: 14em; }
  .part, .appendix { margin-top: 64px; padding-top: 24px; border-top: 2px solid #bcd0cb; } .part-source { font-size: .86rem; }
  @media print {
    :root { background: #fff; color: #000; } body > main { width: auto; padding: 0; }
    body > header, .anchor, .try-it, .find, .part-source { display: none; }
    .part, .appendix { break-before: page; border: 0; margin: 0; padding: 0; } h1, h2, h3, h4 { break-after: avoid; }
    pre, tr, .card { break-inside: avoid; }
    a[href^="http"]::after { content: " (" attr(href) ")"; font-size: .85em; overflow-wrap: anywhere; }
    .golden a[href^="http"]::after { content: none; }
  }
</style>`;

/** Writes manual.html into `staging` from its built pages; `blocks` are the block types in the index's order. */
export function writeManual(staging, page, stamp, blocks) {
  const files = [...MANUAL_PAGES, ...blocks.map((type) => `blocks/${type}.html`)];
  const parts = new Set(files);
  const read = (file) => fs.readFileSync(path.join(staging, file), 'utf8');
  const head = new Set([manualCss]);
  const section = (file, className) => {
    const html = read(file);
    for (const element of headParts(file, html)) head.add(element);
    return { file, title: titleOf(html), html: `<section class="${className}" id="${partId(file)}"><p class="part-source">On its own page: <a href="${file}">${escapeHtml(file)}</a></p>${manualPart(file, html, parts)}</section>` };
  };
  const pages = MANUAL_PAGES.map((file) => section(file, 'part'));
  const appendix = blocks.map((type) => section(`blocks/${type}.html`, 'part block-part'));
  const item = ({ file, title }) => `<li><a href="#${partId(file)}">${title}</a></li>`;
  const contents = `<nav class="manual-contents" aria-label="Contents"><h2 id="contents">Contents</h2><ol>${pages.map(item).join('')}<li><a href="#appendix">Appendix: block types</a><ol>${appendix.map(item).join('')}</ol></li></ol></nav>`;
  const body = `<h1>PortableDoc manual</h1><p class="lede">The whole manual on one page: the spec, the command line, the MCP server, the lint rules, the formats and the recipes, then every block type as an appendix. Print it, or save it as a PDF, to read offline.</p><p class="stamp">Pack stamp <code>${stamp}</code></p>${contents}<div class="manual-parts" data-search="skip">${pages.map((part) => part.html).join('')}<section class="appendix" id="appendix"><h1>Appendix: block types</h1><p>${appendix.length} block types, in the order of the index's list.</p>${appendix.map((part) => part.html).join('')}</section></div>`;
  fs.writeFileSync(path.join(staging, 'manual.html'), page('Manual', stamp, body, { htmlAttrs: ' data-theme="light"', head: [...head].join('') }));
  return { page: 'manual.html', parts: files };
}
