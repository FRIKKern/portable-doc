// SPDX-License-Identifier: Apache-2.0
// publish --to docsify: each doc's page in a Docsify site, links between pages, _sidebar.md and index.html.

// Docsify and its plugins from a pinned CDN version, so a site looks the same next year.
const DOCSIFY = 'https://cdn.jsdelivr.net/npm/docsify@4.13.1/lib';
const ALERTS = 'https://cdn.jsdelivr.net/npm/docsify-plugin-flexible-alerts@1.1.1/dist/docsify-plugin-flexible-alerts.min.js';

/** A doc's page: <id>.md, and a folder's index doc as its README.md, the page Docsify serves for the folder. */
export function docsifyPage(id) {
  const cut = id.lastIndexOf('/') + 1;
  return /^index$/i.test(id.slice(cut)) ? `${id.slice(0, cut)}README.md` : `${id}.md`;
}

// A page's address from the site's top: Docsify routes /a/b.md the same from every page and from the sidebar.
const pageUrl = (page) => encodeURI(`/${page}`).replace(/[()#?]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** A link to `page` at `anchor` (with its #, or ''): #anchor kept, or Docsify's ?id=anchor when `ids` is set. */
export const docsifyHref = (page, anchor, ids) => pageUrl(page) + (anchor && ids ? `?id=${anchor.slice(1)}` : anchor);

const mdWords = (s) => s.replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>|~!&]/g, '\\$&');

/** _sidebar.md's list: the outline (navTree) as nested bullets, each page a link by its title, each folder its name. */
export function docsifySidebar(items, pad = '') {
  return items
    .map((n) => (n.folder === undefined ? `${pad}- [${mdWords(n.title)}](${pageUrl(docsifyPage(n.id))})\n` : `${pad}- ${mdWords(n.folder)}\n${docsifySidebar(n.items, `${pad}  `)}`))
    .join('');
}

const html = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
// A JSON string a <script> can hold: no </script>, no line breaks JavaScript reads as the string's end.
const js = (s) => JSON.stringify(s).replace(/[<\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/**
 * index.html loading Docsify with the sidebar, the front matter plugin (each page opens with its title)
 * and the alerts plugin (> [!NOTE] callouts; CAUTION shown as its attention alert). `home` is the page
 * Docsify opens first when the site has no README.md at its top.
 */
export function docsifyHtml(name, home) {
  const config = [`name: ${js(name)}`, 'loadSidebar: true', ...(home ? [`homepage: ${js(home)}`] : []), `'flexible-alerts': { typeMappings: { caution: 'attention' } }`];
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${html(name)}</title>
  <link rel="stylesheet" href="${DOCSIFY}/themes/vue.css">
</head>
<body>
  <div id="app"></div>
  <script>
    window.$docsify = {
      ${config.join(',\n      ')}
    };
  </script>
  <script src="${DOCSIFY}/docsify.min.js"></script>
  <script src="${DOCSIFY}/plugins/front-matter.min.js"></script>
  <script src="${ALERTS}"></script>
</body>
</html>
`;
}
