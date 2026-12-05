// SPDX-License-Identifier: Apache-2.0
// The docs site's Writing style page: the style guide `portable-doc lint --style-guide` writes, built when the
// site is built from this repo's own portable-doc.json (none: lint's defaults) through the same function the
// command calls, no subprocess. The doc goes to Markdown and through the site's Markdown renderer (renderSpec),
// so its sections are anchored and listed under Contents like the spec's. The guide holds no date, so two
// builds give the same bytes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toMarkdown } from '@portable-doc/text';
import { readConfig } from '../../packages/cli/config.js';
import { styleGuide } from '../../packages/cli/lint-style-guide.js';

const root = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const WRITING_STYLE_PAGE = 'writing-style.html';

/** The guide lint --style-guide makes for the site's own config (the portable-doc.json at the repo's root, or none). */
export const siteStyleGuide = () => styleGuide(readConfig(root));

/** Writes writing-style.html into `staging`, its body rendered by `render` (renderSpec); its build manifest entry. */
export function writeWritingStyle(staging, page, stamp, render) {
  const guide = siteStyleGuide();
  const configured = fs.existsSync(path.join(root, 'portable-doc.json'));
  const from = configured ? 'this repo\'s <code>portable-doc.json</code>' : 'lint\'s defaults, as this repo has no <code>portable-doc.json</code>';
  const body = `<h1>Writing style</h1><p class="lede">The team's writing rules, written by <code>portable-doc lint --style-guide</code> from ${from} when this site was built, so the guide says what lint enforces. Each rule's worked example, with what lint prints and whether <code>lint --fix</code> repairs it, is on the <a href="lint-rules.html">Lint rules</a> page.</p>`
    + `<article class="spec">${render(toMarkdown({ blocks: guide.blocks }))}</article>`;
  fs.writeFileSync(path.join(staging, WRITING_STYLE_PAGE), page('Writing style', stamp, body));
  return { page: WRITING_STYLE_PAGE, config: configured ? 'portable-doc.json' : null };
}
