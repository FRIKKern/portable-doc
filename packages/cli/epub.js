// SPDX-License-Identifier: Apache-2.0
// The EPUB 3 package around rendered chapters: container, package.opf, nav, one XHTML page per chapter.
// Pure, no node imports: `portable-doc book` zips its entries with zip.js, the playground in the browser.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

// A start tag: its name, its attributes (each bare, or = a quoted or unquoted value) and an optional / before >.
const TAG = /<([A-Za-z][\w:-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/g;

const tag = (_, name, attrs, closed) => {
  const list = [...attrs.matchAll(/([^\s=>/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'>]+))?/g)].map(([, a, v]) => ` ${a}=${v === undefined ? `"${a}"` : /^["']/.test(v) ? v : `"${v}"`}`);
  if (name.toLowerCase() === 'svg' && !list.some((a) => a.startsWith(' xmlns='))) list.push(' xmlns="http://www.w3.org/2000/svg"');
  return `<${name}${list.join('')}${closed || VOID.has(name.toLowerCase()) ? '/' : ''}>`;
};

// Code units as the regex classes above take them: \s, a name's [\w:-], an attribute name's [^\s=>/], an unquoted value's [^\s"'>].
const isSpace = (c) => (c >= 9 && c <= 13) || c === 32 || c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff;
const isLetter = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const isNameChar = (c) => isLetter(c) || (c >= 48 && c <= 57) || c === 95 || c === 58 || c === 45;
const isAttrChar = (c) => !Number.isNaN(c) && !isSpace(c) && c !== 61 && c !== 62 && c !== 47;
const isValueChar = (c) => !Number.isNaN(c) && !isSpace(c) && c !== 34 && c !== 39 && c !== 62;

/**
 * `html` with TAG's matches replaced by `tag`, as html.replace(TAG, tag) gives, in one pass. TAG can match one way
 * only from a given < (each class stops where the next must start), so a tag is read straight through; the regex
 * instead reads on from each < inside an unclosed one, a square. Here a place between attributes that once led to
 * no match is remembered and not read again, and a quote with none after it is known from the last one.
 */
function startTags(html) {
  const n = html.length;
  const dead = new Set();
  const lastQuote = { '"': html.lastIndexOf('"'), "'": html.lastIndexOf("'") };
  const skip = (i) => {
    while (i < n && isSpace(html.charCodeAt(i))) i++;
    return i;
  };
  // The tag from the < at p as [end, name end, attributes end, closed], or null.
  const read = (p) => {
    let i = p + 2;
    while (i < n && isNameChar(html.charCodeAt(i))) i++;
    const nameEnd = i;
    const seen = [];
    while (!dead.has(i)) {
      seen.push(i);
      const j = skip(i);
      if (html[j] === '>') return [j + 1, nameEnd, i, ''];
      if (html[j] === '/' && html[j + 1] === '>') return [j + 2, nameEnd, i, '/'];
      if (j === i || !isAttrChar(html.charCodeAt(j))) break;
      let k = j + 1;
      while (k < n && isAttrChar(html.charCodeAt(k))) k++;
      i = k;
      const eq = skip(k);
      if (html[eq] !== '=') continue;
      const v = skip(eq + 1);
      const q = html[v];
      if (q === '"' || q === "'") {
        const close = v < lastQuote[q] ? html.indexOf(q, v + 1) : -1;
        if (close >= 0) i = close + 1;
      } else if (isValueChar(html.charCodeAt(v))) {
        i = v + 1;
        while (i < n && isValueChar(html.charCodeAt(i))) i++;
      }
    }
    for (const at of seen) dead.add(at);
    return null;
  };
  let out = '';
  let from = 0;
  for (let p = html.indexOf('<'); p >= 0; p = html.indexOf('<', Math.max(p + 1, from))) {
    const found = isLetter(html.charCodeAt(p + 1)) ? read(p) : null;
    if (found === null) continue;
    const [end, nameEnd, attrsEnd, closed] = found;
    out += html.slice(from, p) + tag(html.slice(p, end), html.slice(p + 1, nameEnd), html.slice(nameEnd, attrsEnd), closed);
    from = end;
  }
  return out + html.slice(from);
}

/** The renderer's HTML as XHTML: void tags closed, bare and unquoted attributes quoted, &nbsp; as a number, svg in its namespace. */
export function xhtml(html) {
  const tags = typeof html === 'string' ? startTags(html) : html.replace(TAG, tag);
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

const FOOTNOTE_LIST = /<ol class="bp-footnote">[\s\S]*?<\/ol>/;
const OPEN_LIST = '<ol class="bp-footnote">';

/** html.match(FOOTNOTE_LIST) by indexOf: past the first opening with no </ol> after it, no later one has one either. */
function footnoteList(html) {
  const index = html.indexOf(OPEN_LIST);
  const close = index < 0 ? -1 : html.indexOf('</ol>', index + OPEN_LIST.length);
  if (close < 0) return null;
  return Object.assign([html.slice(index, close + 5)], { index, input: html, groups: undefined });
}

/** part.split(/(<[^>]*>)/) by indexOf: each tag from a < to the first > after it, the text between kept, empty or not. */
function splitTags(part) {
  const out = [];
  let from = 0;
  for (let lt = part.indexOf('<'); lt >= 0; lt = part.indexOf('<', from)) {
    const gt = part.indexOf('>', lt + 1);
    if (gt < 0) break;
    out.push(part.slice(from, lt), part.slice(lt, gt + 1));
    from = gt + 1;
  }
  out.push(part.slice(from));
  return out;
}

/**
 * `html` with the renderer's first footnote list as EPUB pop-up notes, `notes` the texts of the doc's footnote
 * block in order: each [n] marker whose note has text a noteref link to it, each note so marked an aside with a
 * link back, a note no marker names a plain line. Without the list or notes, `html` as it was.
 */
function popupNotes(html, notes) {
  const texts = Array.isArray(notes) ? notes.map((t) => (typeof t === 'string' ? t.trim() : '')) : [];
  const list = typeof html === 'string' ? footnoteList(html) : html.match(FOOTNOTE_LIST);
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
    splitTags(part)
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

const IMG = /<img\b[^>]*>/gi;

/** html.match(IMG) ?? [] in one pass: once a <img has no > after it, no later one has. */
function imgTags(html) {
  const out = [];
  const start = /<img\b/gi;
  for (let m = start.exec(html); m; m = start.exec(html)) {
    const gt = html.indexOf('>', m.index + 4);
    if (gt < 0) break;
    out.push(html.slice(m.index, gt + 1));
    start.lastIndex = gt + 1;
  }
  return out;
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
    const imgs = typeof html === 'string' ? imgTags(html) : (html.match(IMG) ?? []);
    const described = imgs.filter((tag) => /\salt\s*=\s*(?:"\s*[^"\s][^"]*"|'\s*[^'\s][^']*')/i.test(tag)).length;
    const body = `<section epub:type="chapter" role="doc-chapter" aria-label="${esc(c.title)}">\n${xhtml(html)}\n</section>\n`;
    const hrefs = c.heads.map((h) => `${name}#${esc(encodeURIComponent(h.id))}`);
    const toc = nested(c.heads.map((h, j) => ({ level: h.level, html: `<a href="${hrefs[j]}">${esc(h.text || h.id)}</a>` })));
    const data = page({ title: c.title, lang: c.lang ?? 'en', dir: c.dir, body, head: '<link rel="stylesheet" type="text/css" href="style.css"/>\n' });
    return { name, data, toc: `<a href="${name}">${esc(c.title)}</a>${toc}`, svg: /<svg\b/.test(body), marks: [name, ...hrefs], images: imgs.length, described };
  });
}

// A date or date-time as written in meta: 2026-12-01, or with a time and a zone.
export const ISO = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2}))?$/;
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
 * `uuid` names the book; `modified` is its time as an ISO string; `authors` its dc:creators; `date`, when given,
 * its dc:date; `dir` its pages' direction. `cover`, when given, { name, data, media, width, height }: the
 * cover-image item, and a cover page first in the spine and in the landmarks.
 * The nav holds the contents, the landmarks and, past one chapter, a page list; the package the schema.org
 * accessibility metadata, alternativeText only when every image has alt text.
 */
export function epubEntries({ title, lang = 'en', dir, uuid, modified, css = '', pages, images = [], cover, authors = [], date }) {
  const coverPage = cover
    ? page({
        title,
        lang,
        dir,
        head: '<style type="text/css">body{margin:0;text-align:center}img{max-width:100%;max-height:100vh;height:auto}</style>\n',
        body: `<section epub:type="cover">\n<img role="doc-cover" src="${esc(cover.name)}" alt="${esc(title)}" width="${cover.width}" height="${cover.height}"/>\n</section>\n`,
      })
    : null;
  const toc = `<nav epub:type="toc" id="toc">\n<h1>${esc(title)}</h1>\n<ol>${pages.map((c) => `<li>${c.toc}</li>`).join('')}</ol>\n</nav>\n`;
  const landmarks = `<nav epub:type="landmarks" id="landmarks" hidden="hidden">\n<h2>Landmarks</h2>\n<ol>${[
    ...(cover ? ['<li><a epub:type="cover" href="cover.xhtml">Cover</a></li>'] : []),
    '<li><a epub:type="toc" href="nav.xhtml#toc">Contents</a></li>',
    ...(pages.length ? [`<li><a epub:type="bodymatter" href="${pages[0].name}">Start</a></li>`] : []),
  ].join('')}</ol>\n</nav>\n`;
  // More than one chapter: a page list, each chapter's start and each heading a page, numbered in reading order.
  const marks = pages.length > 1 ? pages.flatMap((c) => c.marks ?? [c.name]) : [];
  const pageList = marks.length ? `<nav epub:type="page-list" id="page-list" hidden="hidden">\n<h2>Pages</h2>\n<ol>${marks.map((href, i) => `<li><a href="${href}">${i + 1}</a></li>`).join('')}</ol>\n</nav>\n` : '';
  const nav = page({ title, lang, dir, body: toc + landmarks + pageList });
  // The cover is one more image, and it has alt text.
  const imageCount = pages.reduce((sum, c) => sum + (c.images ?? 0), cover ? 1 : 0);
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
    ...(cover ? [`<item id="cover-image" href="${esc(cover.name)}" media-type="${cover.media}" properties="cover-image"/>`, '<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>'] : []),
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
${access.join('\n')}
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
    ...(cover ? [{ name: `EPUB/${cover.name}`, data: cover.data }, { name: 'EPUB/cover.xhtml', data: coverPage }] : []),
    ...pages.map((c) => ({ name: `EPUB/${c.name}`, data: c.data })),
    ...images.map((p) => ({ name: `EPUB/${p.name}`, data: p.data })),
  ];
}
