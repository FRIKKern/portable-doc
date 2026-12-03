// SPDX-License-Identifier: Apache-2.0
// publish --to docsify: each doc's page, README.md the home, _sidebar.md from the outline and the index.html that loads Docsify.

import path from 'node:path';

// Pinned, so the site looks the same on every load. The alerts plugin shows the > [!NOTE] callouts the pages hold,
// the front-matter plugin hides each page's front matter.
export const DOCSIFY = '4.13.1';
const ALERTS = '1.1.1';

// A page path Docsify keeps for itself, case ignored: the home README at the top, and its navigation files anywhere.
const reserved = (stem) => /^readme$/i.test(stem) || /(?:^|\/)_(?:sidebar|navbar|coverpage)$/i.test(stem);

/** Each doc's page path less .md by id, docs [{ id }] in order: the doc whose id is `home` is README, the rest their id, -2, -3 on a clash, case ignored. */
export function pagePaths(docs, home) {
  const taken = new Set();
  const paths = new Map(home === undefined ? [] : [[home, 'README']]);
  for (const d of docs) {
    if (d.id === home) continue;
    let stem = d.id;
    for (let n = 2; reserved(stem) || taken.has(stem.toLowerCase()); n++) stem = `${d.id}-${n}`;
    taken.add(stem.toLowerCase());
    paths.set(d.id, stem);
  }
  return paths;
}

/** The address of site file `file` from page `page` (both site paths), led by ./ or ../, each part encoded. */
export function fromPage(page, file) {
  const rel = path.posix.relative(path.posix.dirname(page), file);
  return (rel.startsWith('../') ? rel : `./${rel}`).split('/').map(encodeURIComponent).join('/');
}

const mdWords = (s) => s.replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>|~]/g, '\\$&');
// From the site's top, so the link holds on every page the sidebar shows on.
const top = (stem) => encodeURI(`/${stem}.md`).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'));

/** _sidebar.md's list: the outline (navTree) as nested bullets, each page a link by its title, each folder its name. */
export function docsifySidebar(items, paths, pad = '') {
  return items
    .map((n) => (n.folder === undefined ? `${pad}- [${mdWords(n.title)}](${top(paths.get(n.id))})\n` : `${pad}- ${mdWords(n.folder)}\n${docsifySidebar(n.items, paths, `${pad}  `)}`))
    .join('');
}

const html = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** The index.html that serves the folder: Docsify from a pinned CDN version, the site named `name`, the sidebar loaded, links read from each page. */
export function indexHtml(name) {
  const cdn = `https://cdn.jsdelivr.net/npm/docsify@${DOCSIFY}/lib`;
  // Docsify shows its name as HTML; in a script, no < may stand as itself.
  const config = JSON.stringify({ name: html(name), loadSidebar: true, relativePath: true, auto2top: true }).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${html(name)}</title>
  <link rel="stylesheet" href="${cdn}/themes/vue.css">
</head>
<body>
  <div id="app"></div>
  <script>window.$docsify = ${config};</script>
  <script src="${cdn}/docsify.min.js"></script>
  <script src="${cdn}/plugins/front-matter.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/docsify-plugin-flexible-alerts@${ALERTS}/dist/docsify-plugin-flexible-alerts.min.js"></script>
</body>
</html>
`;
}
