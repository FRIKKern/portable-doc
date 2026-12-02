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

// Where a marker [n] is plain text: outside these elements a note link may go.
const NO_MARKER = /^<(\/?)(a|code|pre|kbd|samp|svg|math|script|style)\b[^>]*?(\/?)>$/i;

/**
 * `html` with the renderer's first footnote list as EPUB pop-up notes, `notes` the texts of the doc's footnote
 * block in order: each [n] marker whose note has text a noteref link to it, each note so marked an aside with a
 * link back, a note no marker names a plain line. Without the list or notes, `html` as it was.
 */
function popupNotes(html, notes) {
  const texts = Array.isArray(notes) ? notes.map((t) => (typeof t === 'string' ? t.trim() : '')) : [];
  const list = html.match(/<ol class="bp-footnote">[\s\S]*?<\/ol>/);
  if (!list || !texts.some(Boolean)) return html;
  const marked = new Map();
  let shut = 0;
  const text = (part) =>
    part.replace(/\[(\d{1,6})\]/g, (m, d) => {
      const n = Number(d);
      if (!texts[n - 1]) return m;
      const k = (marked.get(n) ?? 0) + 1;
      marked.set(n, k);
      return `<a epub:type="noteref" role="doc-noteref" id="fnref-${n}${k > 1 ? `-${k}` : ''}" href="#fn-${n}">[${n}]</a>`;
    });
  const marks = (part) =>
    part
      .split(/(<[^>]*>)/)
      .map((t, i) => {
        if (i % 2 === 0) return shut ? t : text(t);
        const m = t.match(NO_MARKER);
        if (m && !m[3]) shut = Math.max(0, shut + (m[1] ? -1 : 1));
        return t;
      })
      .join('');
  const before = marks(html.slice(0, list.index));
  const after = marks(html.slice(list.index + list[0].length));
  const rows = texts.map((t, i) => {
    const n = i + 1;
    if (!t) return '';
    if (!marked.has(n)) return `<p class="bp-footnote__note">${n}. ${esc(t)}</p>`;
    return `<aside epub:type="footnote" role="doc-footnote" id="fn-${n}" class="bp-footnote__note"><p><a href="#fnref-${n}" role="doc-backlink">${n}.</a> ${esc(t)}</p></aside>`;
  });
  return `${before}<div class="bp-footnote">${rows.join('')}</div>${after}`;
}

/**
 * Each chapter as its XHTML page: chapters [{ title, html, heads: [{ level, text, id }], lang, dir, notes }], `html`
 * the renderer's output with heading ids, `heads` its headings with those ids and `notes` the texts of its doc's
 * footnote block, written as pop-up notes. Each page is one section, its role and label the chapter's.
 * Gives [{ name, data, toc, svg, marks, images, described }]: `marks` the chapter's start and each heading as
 * links, `images` its <img> count and `described` how many of them have alt text.
 */
export function chapterPages(chapters) {
  return chapters.map((c, i) => {
    const name = `chapter-${i + 1}.xhtml`;
    const html = popupNotes(c.html, c.notes);
    const imgs = html.match(/<img\b[^>]*>/gi) ?? [];
    const described = imgs.filter((tag) => /\salt\s*=\s*(?:"\s*[^"\s][^"]*"|'\s*[^'\s][^']*')/i.test(tag)).length;
    const body = `<section epub:type="chapter" role="doc-chapter" aria-label="${esc(c.title)}">\n${xhtml(html)}\n</section>\n`;
    const hrefs = c.heads.map((h) => `${name}#${esc(encodeURIComponent(h.id))}`);
    const toc = nested(c.heads.map((h, j) => ({ level: h.level, html: `<a href="${hrefs[j]}">${esc(h.text || h.id)}</a>` })));
    const data = page({ title: c.title, lang: c.lang ?? 'en', dir: c.dir, body, head: '<link rel="stylesheet" type="text/css" href="style.css"/>\n' });
    return { name, data, toc: `<a href="${name}">${esc(c.title)}</a>${toc}`, svg: /<svg\b/.test(body), marks: [name, ...hrefs], images: imgs.length, described };
  });
}

// A date or date-time as written in meta: 2026-12-01, or with a time and a zone.
const ISO = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/;
// The time a book with no date and no SOURCE_DATE_EPOCH is stamped with: the zip entries' own time.
export const FIXED_MODIFIED = '1980-01-01T00:00:00Z';
const utc = (t) => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z');

/**
 * The book's dcterms:modified, never the clock, so the same docs pack to the same bytes on any machine:
 * the latest meta.updated or meta.date of `docs` (a bare day is midnight UTC), else `sourceDateEpoch`
 * (SOURCE_DATE_EPOCH, whole seconds), else FIXED_MODIFIED.
 */
export function bookModified(docs, sourceDateEpoch) {
  let latest = null;
  for (const doc of docs) {
    const meta = doc && typeof doc === 'object' && doc.meta && typeof doc.meta === 'object' ? doc.meta : {};
    for (const value of [meta.updated, meta.date]) {
      const m = typeof value === 'string' ? value.trim().match(ISO) : null;
      const t = m ? Date.parse(m[0] === m[1] ? `${m[1]}T00:00:00Z` : m[0]) : NaN;
      if (Number.isFinite(t) && (latest === null || t > latest)) latest = t;
    }
  }
  if (latest !== null) return utc(latest);
  const epoch = typeof sourceDateEpoch === 'string' && /^\d{1,12}$/.test(sourceDateEpoch.trim()) ? Number(sourceDateEpoch.trim()) * 1000 : NaN;
  return Number.isFinite(epoch) && epoch <= 8.64e15 ? utc(epoch) : FIXED_MODIFIED;
}

/**
 * The book's zip entries, in order, [{ name, data, store }]: the mimetype first and stored, as EPUB needs,
 * then container, package.opf, nav, style.css, the chapterPages `pages` and the `images` [{ name, data, media }].
 * `uuid` names the book; `modified` is its time as an ISO string; `cover`, when the book has one, its page's href.
 * `authors` are its dc:creators, `date` its dc:date and `dir` the nav's and cover page's direction. `coverImage`
 * { name, data, media, width, height } is packed as the cover-image item with a cover page first in the spine.
 * The nav holds the contents, the landmarks and, past one chapter, a page list; the package the schema.org
 * accessibility metadata, alternativeText only when every image has alt text.
 */
export function epubEntries({ title, lang = 'en', dir, uuid, modified, css = '', pages, images = [], cover, authors = [], date, coverImage }) {
  const coverPage = coverImage
    ? page({ title, lang, dir, body: `<section epub:type="cover" role="doc-cover" style="text-align:center">\n<img src="${esc(coverImage.name)}" alt="${esc(title)}" width="${coverImage.width}" height="${coverImage.height}" style="max-width:100%;max-height:100vh;height:auto"/>\n</section>\n` })
    : null;
  if (coverPage) cover = 'cover.xhtml';
  const toc = `<nav epub:type="toc" id="toc">\n<h1>${esc(title)}</h1>\n<ol>${pages.map((c) => `<li>${c.toc}</li>`).join('')}</ol>\n</nav>\n`;
  const landmarks = `<nav epub:type="landmarks" id="landmarks" hidden="hidden">\n<h2>Landmarks</h2>\n<ol>${[
    ...(cover ? [`<li><a epub:type="cover" href="${esc(cover)}">Cover</a></li>`] : []),
    '<li><a epub:type="toc" href="nav.xhtml#toc">Contents</a></li>',
    ...(pages.length ? [`<li><a epub:type="bodymatter" href="${pages[0].name}">Start</a></li>`] : []),
  ].join('')}</ol>\n</nav>\n`;
  // More than one chapter: a page list, each chapter's start and each heading a page, numbered in reading order.
  const marks = pages.length > 1 ? pages.flatMap((c) => c.marks ?? [c.name]) : [];
  const pageList = marks.length ? `<nav epub:type="page-list" id="page-list" hidden="hidden">\n<h2>Pages</h2>\n<ol>${marks.map((href, i) => `<li><a href="${href}">${i + 1}</a></li>`).join('')}</ol>\n</nav>\n` : '';
  const nav = page({ title, lang, dir, body: toc + landmarks + pageList });
  const imageCount = pages.reduce((sum, c) => sum + (c.images ?? 0), 0);
  const described = imageCount > 0 && pages.every((c) => (c.described ?? 0) === (c.images ?? 0));
  const access = [
    ['accessMode', 'textual'],
    ...(imageCount ? [['accessMode', 'visual']] : []),
    ['accessModeSufficient', imageCount && !described ? 'textual,visual' : 'textual'],
    ['accessibilityFeature', 'structuralNavigation'],
    ['accessibilityFeature', 'tableOfContents'],
    ...(described ? [['accessibilityFeature', 'alternativeText']] : []),
    ['accessibilityFeature', 'readingOrder'],
    ['accessibilityHazard', 'none'],
    [
      'accessibilitySummary',
      `Reflowable text in reading order, with a contents list from the headings and landmarks${marks.length ? ' and a page list' : ''}; footnotes open as pop-up notes${imageCount ? (described ? '; every image has alt text' : '; some images have no alt text') : ''}. No known hazards.`,
    ],
  ].map(([property, value]) => `<meta property="schema:${property}">${esc(value)}</meta>`);
  const items = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="style" href="style.css" media-type="text/css"/>',
    ...(coverImage ? [`<item id="cover-image" href="${esc(coverImage.name)}" media-type="${coverImage.media}" properties="cover-image"/>`, '<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>'] : []),
    ...pages.map((c, i) => `<item id="chapter-${i + 1}" href="${c.name}" media-type="application/xhtml+xml"${c.svg ? ' properties="svg"' : ''}/>`),
    ...images.map((p, i) => `<item id="image-${i + 1}" href="${p.name}" media-type="${p.media}"/>`),
  ];
  const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xml:lang="${esc(lang)}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="book-id">urn:uuid:${uuid}</dc:identifier>
<dc:title>${esc(title)}</dc:title>
<dc:language>${esc(lang)}</dc:language>
${authors.map((a, i) => `<dc:creator id="creator-${i + 1}">${esc(a)}</dc:creator>\n`).join('')}${date ? `<dc:date>${esc(date)}</dc:date>\n` : ''}${coverImage ? '<meta name="cover" content="cover-image"/>\n' : ''}<meta property="dcterms:modified">${modified.replace(/\.\d+Z$/, 'Z')}</meta>
${access.join('\n')}
</metadata>
<manifest>
${items.join('\n')}
</manifest>
<spine${dir === 'rtl' || dir === 'ltr' ? ` page-progression-direction="${dir}"` : ''}>
${coverImage ? '<itemref idref="cover" linear="yes"/>\n' : ''}${pages.map((_, i) => `<itemref idref="chapter-${i + 1}"/>`).join('\n')}
</spine>
</package>
`;
  return [
    { name: 'mimetype', data: 'application/epub+zip', store: true },
    { name: 'META-INF/container.xml', data: CONTAINER },
    { name: 'EPUB/package.opf', data: opf },
    { name: 'EPUB/nav.xhtml', data: nav },
    { name: 'EPUB/style.css', data: css },
    ...(coverImage ? [{ name: `EPUB/${coverImage.name}`, data: coverImage.data }, { name: 'EPUB/cover.xhtml', data: coverPage }] : []),
    ...pages.map((c) => ({ name: `EPUB/${c.name}`, data: c.data })),
    ...images.map((p) => ({ name: `EPUB/${p.name}`, data: p.data })),
  ];
}
