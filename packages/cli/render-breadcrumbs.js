// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --breadcrumbs (or meta.breadcrumbs true): a "Home › Guides › Setup › Install"
// trail above the page, from the doc's folder path under the docs' root (the portable-doc.json's folder, else the git
// repo's). Each folder is named by its index.json doc's title, else its own name title-cased, and links to that index
// doc's page (index.html, relative) when it has one, else is plain text; the page itself comes last with
// aria-current="page". A landmark labelled Breadcrumb holding an ordered list; the separators are CSS, so screen
// readers do not read them. A doc at the root, from stdin or outside a root gets no trail. No script.

import fs from 'node:fs';
import path from 'node:path';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Does the page get a trail: --no-breadcrumbs never, --breadcrumbs always, else meta.breadcrumbs true. */
export function wantsBreadcrumbs(doc, opts = {}) {
  if (opts.noBreadcrumbs) return false;
  if (opts.breadcrumbs) return true;
  return !Array.isArray(doc) && doc?.meta?.breadcrumbs === true;
}

// The title of the doc at `file`, or null when it has none or cannot be read.
function titleAt(file) {
  try {
    const title = JSON.parse(fs.readFileSync(file, 'utf8'))?.title;
    return typeof title === 'string' && title.trim() !== '' ? title.trim() : null;
  } catch {
    return null;
  }
}

/** A folder name as a label: getting-started -> Getting Started. */
export const titleCase = (name) =>
  name
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ') || name;

/**
 * The trail for the doc at `file` under `root`: [{ name, href, current }], Home first and the page (`title`) last;
 * href is the folder's index page relative to the page, or null. [] for a doc at the root or outside it.
 */
export function breadcrumbTrail(root, file, title) {
  if (!root || !file || file === '-') return [];
  const top = fs.realpathSync(root);
  const real = fs.realpathSync(file);
  const rel = path.relative(top, path.dirname(real));
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return [];
  const folders = rel.split(path.sep).filter(Boolean);
  // A folder `up` steps above the page's own links to its index page, when it has an index doc.
  const link = (dir, up) => (fs.existsSync(path.join(dir, 'index.json')) ? `${'../'.repeat(up)}index.html` : null);
  const steps = [{ name: 'Home', href: link(top, folders.length) }];
  let dir = top;
  folders.forEach((name, i) => {
    dir = path.join(dir, name);
    steps.push({ name: titleAt(path.join(dir, 'index.json')) ?? titleCase(name), href: link(dir, folders.length - i - 1) });
  });
  // An index doc is its folder's own page, so its folder's step is the page.
  if (path.basename(real) === 'index.json') steps.pop();
  steps.push({ name: title, href: null, current: true });
  return steps;
}

export const BREADCRUMBS_STYLE = `<style>
.pd-breadcrumbs { max-width: 48rem; margin: 0 auto 1rem; font-size: .875rem; }
.pd-breadcrumbs ol { display: flex; flex-wrap: wrap; margin: 0; padding: 0; list-style: none; }
.pd-breadcrumbs li + li::before { content: "\\203A"; content: "\\203A" / ""; padding: 0 .5em; opacity: .6; }
.pd-breadcrumbs [aria-current="page"] { font-weight: 600; }
</style>`;

/** The trail as a nav: a landmark labelled Breadcrumb, an ordered list, the page last with aria-current="page". */
export function breadcrumbNav(steps) {
  const items = steps.map((s) => `<li>${s.current ? `<span aria-current="page">${esc(s.name)}</span>` : s.href ? `<a href="${esc(s.href)}">${esc(s.name)}</a>` : esc(s.name)}</li>`);
  return `<nav class="pd-breadcrumbs" aria-label="Breadcrumb"><ol>${items.join('')}</ol></nav>`;
}

/** The page parts (render's extras) for the doc at `file` under `root`, or null when it has no trail. */
export function breadcrumbParts(root, file, title) {
  const steps = breadcrumbTrail(root, file, title);
  return steps.length ? { top: breadcrumbNav(steps), style: BREADCRUMBS_STYLE, script: '' } : null;
}
