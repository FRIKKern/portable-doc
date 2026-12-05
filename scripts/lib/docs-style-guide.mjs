// The docs site's Writing style page: the guide `portable-doc lint --style-guide` prints for the site's own
// portable-doc.json (readConfig from the repo root; none means lint's defaults), built at site build time by the
// same function, so the page never drifts from the rules lint enforces here. The guide is written as Markdown and
// rendered as the spec and READMEs are (renderSpec): its sections and rules are headings with anchors and a Contents list.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toMarkdown } from '@portable-doc/text';
import { readConfig } from '../../packages/cli/config.js';
import { styleGuide } from '../../packages/cli/lint-style-guide.js';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

/** The guide lint --style-guide gives for the portable-doc.json found from `from` (the repo root). */
export const siteStyleGuide = (from = root) => styleGuide(readConfig(from));

/**
 * The page body for `guide` (styleGuide's doc): its title as the page's h1, then its blocks as Markdown through
 * `render` (renderSpec), which puts each heading one level down, so a section is an h3 and a rule an h4.
 */
export function styleGuideBody(guide, render) {
  return `<h1>${guide.title}</h1><p class="lede">The writing rules lint enforces for these docs, from this site's <code>portable-doc.json</code>, as <code>portable-doc lint --style-guide</code> prints them; every rule with its examples is on <a href="lint-rules.html">Lint rules</a>.</p>`
    + `<article class="spec">${render(toMarkdown({ blocks: structuredClone(guide.blocks) }))}</article>`;
}

/** Writes style-guide.html into `staging` with the site's `page` layout; its build manifest entry. */
export function writeStyleGuide(staging, page, stamp, render) {
  const guide = siteStyleGuide();
  fs.writeFileSync(path.join(staging, 'style-guide.html'), page(guide.title, stamp, styleGuideBody(guide, render)));
  return { page: 'style-guide.html', sections: guide.blocks.filter((b) => b.type === 'heading' && b.level === 2).map((b) => b.content[0].value) };
}
