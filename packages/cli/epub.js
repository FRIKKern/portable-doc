// SPDX-License-Identifier: Apache-2.0
// The EPUB 3 package around rendered chapters: container, package.opf, nav, one XHTML page per chapter.
// Pure, no node imports: `portable-doc book` zips its entries with zip.js, the playground in the browser.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/** The renderer's HTML as XHTML: void tags closed, bare and unquoted attributes quoted, &nbsp; as a number, svg in its namespace. */
export function xhtml(html) {
  const tags = html.replace(/<([A-Za-z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/g, (_, name, attrs, closed) => {
    const list = [...attrs.matchAll(/([^\s=>/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g)].map(([, a, v]) => ` ${a}=${v === undefined ? `"${a}"` : /^["']/.test(v) ? v : `"${v}"`}`);
    if (name.toLowerCase() === 'svg' && !list.some((a) => a.startsWith(' xmlns='))) list.push(' xmlns="http://www.w3.org/2000/svg"');
    return `<${name}${list.join('')}${closed || VOID.has(name.toLowerCase()) ? '/' : ''}>`;
  });
  return tags.replace(/&nbsp;/g, '&#160;').replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;');
}

/** Headings nested by level as an EPUB nav <ol>: items [{ level, html }]; a deeper heading goes under the one before it. */
function nested(items) {
  const root = { children: [] };
  const stack = [{ level: 0, node: root }];
  for (const item of items) {
    while (stack.at(-1).level >= item.level) stack.pop();
    const node = { html: item.html, children: [] };
    stack.at(-1).node.children.push(node);
    stack.push({ level: item.level, node });
  }
  const list = (nodes) => `<ol>${nodes.map((n) => `<li>${n.html}${n.children.length ? list(n.children) : ''}</li>`).join('')}</ol>`;
  return root.children.length ? list(root.children) : '';
}

const page = ({ title, lang, dir, body, head = '' }) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${esc(lang)}" xml:lang="${esc(lang)}"${dir ? ` dir="${esc(dir)}"` : ''}>
<head>
<meta charset="utf-8"/>
<title>${esc(title)}</title>
${head}</head>
<body>
${body}</body>
</html>
`;

const CONTAINER = `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles>
<rootfile full-path="EPUB/package.opf" media-type="application/oebps-package+xml"/>
</rootfiles>
</container>
`;

/**
 * Each chapter as its XHTML page: chapters [{ title, html, heads: [{ level, text, id }], lang, dir }], `html`
 * the renderer's output with heading ids and `heads` its headings with those ids. Gives [{ name, data, toc, svg }].
 */
export function chapterPages(chapters) {
  return chapters.map((c, i) => {
    const name = `chapter-${i + 1}.xhtml`;
    const body = xhtml(c.html);
    const toc = nested(c.heads.map((h) => ({ level: h.level, html: `<a href="${name}#${esc(encodeURIComponent(h.id))}">${esc(h.text || h.id)}</a>` })));
    const data = page({ title: c.title, lang: c.lang ?? 'en', dir: c.dir, body, head: '<link rel="stylesheet" type="text/css" href="style.css"/>\n' });
    return { name, data, toc: `<a href="${name}">${esc(c.title)}</a>${toc}`, svg: /<svg\b/.test(body) };
  });
}

// The cover page: the image scaled to fit the screen, its own size as the viewBox.
const coverPage = ({ title, lang, dir, cover }) =>
  page({
    title,
    lang,
    dir,
    head: '<style type="text/css">html, body { margin: 0; padding: 0; height: 100%; } svg { display: block; width: 100%; height: 100%; }</style>\n',
    body: `<section epub:type="cover">\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" viewBox="0 0 ${cover.width} ${cover.height}" preserveAspectRatio="xMidYMid meet"><image width="${cover.width}" height="${cover.height}" xlink:href="${esc(cover.name)}"><title>${esc(title)}</title></image></svg>\n</section>\n`,
  });

/**
 * The book's zip entries, in order, [{ name, data, store }]: the mimetype first and stored, as EPUB needs,
 * then container, package.opf, nav, style.css, the cover, the chapterPages `pages` and the `images` [{ name, data, media }].
 * `uuid` names the book; `modified` is its time as an ISO string. `authors` are its creators, `date` its
 * publication date (W3CDTF), `dir` the nav and cover's direction, and `cover` { name, data, media, width, height }
 * its cover image, written as the cover-image item and a cover page first in the spine.
 */
export function epubEntries({ title, lang = 'en', dir, uuid, modified, css = '', pages, images = [], authors = [], date, cover }) {
  const nav = page({ title, lang, dir, body: `<nav epub:type="toc" id="toc">\n<h1>${esc(title)}</h1>\n<ol>${pages.map((c) => `<li>${c.toc}</li>`).join('')}</ol>\n</nav>\n` });
  const items = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="style" href="style.css" media-type="text/css"/>',
    ...(cover
      ? [
          `<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml" properties="svg"/>`,
          `<item id="cover-image" href="${esc(cover.name)}" media-type="${cover.media}" properties="cover-image"/>`,
        ]
      : []),
    ...pages.map((c, i) => `<item id="chapter-${i + 1}" href="${c.name}" media-type="application/xhtml+xml"${c.svg ? ' properties="svg"' : ''}/>`),
    ...images.map((p, i) => `<item id="image-${i + 1}" href="${p.name}" media-type="${p.media}"/>`),
  ];
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="${esc(lang)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="book-id">urn:uuid:${uuid}</dc:identifier>
<dc:title>${esc(title)}</dc:title>
<dc:language>${esc(lang)}</dc:language>
${authors.map((a, i) => `<dc:creator id="creator-${i + 1}">${esc(a)}</dc:creator>\n`).join('')}${date ? `<dc:date>${esc(date)}</dc:date>\n` : ''}${cover ? '<meta name="cover" content="cover-image"/>\n' : ''}<meta property="dcterms:modified">${modified.replace(/\.\d+Z$/, 'Z')}</meta>
</metadata>
<manifest>
${items.join('\n')}
</manifest>
<spine${dir === 'rtl' ? ' page-progression-direction="rtl"' : ''}>
${cover ? '<itemref idref="cover"/>\n' : ''}${pages.map((_, i) => `<itemref idref="chapter-${i + 1}"/>`).join('\n')}
</spine>
</package>
`;
  return [
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: CONTAINER },
    { name: 'EPUB/package.opf', data: opf },
    { name: 'EPUB/nav.xhtml', data: nav },
    { name: 'EPUB/style.css', data: css },
    ...(cover ? [{ name: 'EPUB/cover.xhtml', data: coverPage({ title, lang, dir, cover }) }, { name: `EPUB/${cover.name}`, data: cover.data }] : []),
    ...pages.map((c) => ({ name: `EPUB/${c.name}`, data: c.data })),
    ...images.map((p) => ({ name: `EPUB/${p.name}`, data: p.data })),
  ];
}
