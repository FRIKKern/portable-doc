// The playground's other views of a doc, and Markdown into a doc. Plain
// functions, so the tests run them without a browser.
import { MARKDOWN_FLAVORS, readMarkdown, toConfluence, toEmailHtml, toExcerpt, toLatex, toMarkdown, toPlainText } from '@portable-doc/text';
import { readNotebook } from '../../packages/cli/notebook-read.js';
import { TEXT_FORMATS } from '../../packages/cli/text-formats.js';
import { headingsOf } from './outline.js';
import { tidyJson } from './parse.js';
import { MAX_DOC_BYTES, overCap } from './share.js';

/**
 * The doc as Markdown (opening with its title and meta as front matter when it has them) and as
 * plain text, as @portable-doc/text writes them, and `roundTrip`:
 * { markdown, lost }, Markdown that import reads back as the same blocks and each block it
 * could not keep ({ path, id, type, reason }).
 */
export const outputsOf = (doc) => ({ markdown: toMarkdown(doc, { frontMatter: true }), text: toPlainText(doc), roundTrip: toMarkdown(doc, { mode: 'round-trip' }) });

/** The readable Markdown of outputsOf with each heading ending in {#anchor}, as toMarkdown's headingIds writes it, for site generators. */
export const markdownWithAnchors = (doc) => toMarkdown(doc, { frontMatter: true, headingIds: true });

// The site each flavor is for; a flavor named here by no one is labelled by its name.
const FLAVOR_LABELS = { github: 'GitHub', gitlab: 'GitLab', mkdocs: 'MkDocs', docusaurus: 'Docusaurus', obsidian: 'Obsidian', hugo: 'Hugo', myst: 'MyST', jekyll: 'Jekyll' };

/**
 * The Markdown tab's flavor picker, [name, label] each: Readable ('', the tab's own Markdown), then
 * every flavor of `flavors` (toMarkdown's MARKDOWN_FLAVORS), so a flavor added there is a choice with no other edit.
 */
export const flavorChoicesOf = (flavors = MARKDOWN_FLAVORS) => [['', 'Readable']].concat(flavors.map((name) => [name, FLAVOR_LABELS[name] ?? name]));

/** `name` when it is one of `flavors`, else '' (readable Markdown). */
export const flavorOrReadable = (name, flavors = MARKDOWN_FLAVORS) => (typeof name === 'string' && flavors.includes(name) ? name : '');

/**
 * The Markdown tab in `flavor` as render --format markdown --flavor writes it: front matter first
 * (Hugo's own +++ form); '' the readable Markdown of outputsOf.
 */
export const markdownInFlavor = (doc, flavor) => toMarkdown(doc, flavor === 'hugo' ? { flavor } : flavor ? { frontMatter: true, flavor } : { frontMatter: true });

const FLAVOR_FIELD = '&flavor=';

/** A share link's hash (before its settings) carrying `flavor`; readable Markdown adds nothing. */
export const withFlavor = (hash, flavor) => (flavor ? `${hash}${FLAVOR_FIELD}${flavor}` : hash);

/** A hash (its settings split off) as { hash, flavor }: the doc's part and the flavor it carries, '' for none or one toMarkdown does not take. */
export function splitFlavor(hash, flavors = MARKDOWN_FLAVORS) {
  const at = hash.indexOf(FLAVOR_FIELD);
  return at === -1 ? { hash, flavor: '' } : { hash: hash.slice(0, at), flavor: flavorOrReadable(hash.slice(at + FLAVOR_FIELD.length), flavors) };
}

export const FLAVOR_KEY = 'portable-doc:playground-markdown-flavor';

/** The flavor this browser last picked, '' when none, one no longer taken, or the store refuses. */
export function storedFlavor(storage, flavors = MARKDOWN_FLAVORS) {
  try {
    return flavorOrReadable(storage?.getItem(FLAVOR_KEY), flavors);
  } catch {
    return '';
  }
}

/** Keeps `flavor` for the next visit; readable Markdown forgets it. */
export function storeFlavor(storage, flavor) {
  try {
    if (flavor) storage?.setItem(FLAVOR_KEY, flavor);
    else storage?.removeItem(FLAVOR_KEY);
  } catch {
    // A full or blocked store keeps nothing.
  }
}

/** The Email tab: the doc as toEmailHtml writes it, every element inline-styled for a mail app, with a final newline. */
export const emailHtmlOf = (doc) => `${toEmailHtml(doc)}\n`;

/** The LaTeX tab: the doc as a LaTeX article, as portable-doc render --format latex prints it. */
export const latexOf = (doc) => toLatex(doc);

/** The Confluence tab: the doc as Confluence storage format, as portable-doc render --format confluence prints it. */
export const confluenceOf = (doc) => toConfluence(doc);

// The text tabs the playground writes itself, with options of their own, in the order they stand.
const OWN_TABS = ['email', 'markdown', 'text'];

/**
 * The text tabs, [name, label] each, from the rows of packages/cli/text-formats.js (the formats
 * table's text formats, the ones a browser can write): Email, Markdown and Text first, then every
 * other row in the table's order, so a writer added to the table is a tab with no other edit.
 */
export const textTabsOf = (rows = TEXT_FORMATS) => {
  const own = OWN_TABS.flatMap((name) => rows.filter((row) => row.name === name));
  return own.concat(rows.filter((row) => !OWN_TABS.includes(row.name))).map((row) => [row.name, row.label]);
};

/** The rows whose tab shows their writer's output as it is: every text tab but Email, Markdown and Text. */
export const writerRowsOf = (rows = TEXT_FORMATS) => rows.filter((row) => !OWN_TABS.includes(row.name));

/**
 * Markdown (MDX with `read` readMdx) as a new doc for the editor (plain front matter as its title and meta, as
 * portable-doc import takes it), how many blocks it has, and readMarkdown's notices
 * (a fence kept as code, text cut by the budget, an old name dropped). Its JSON takes
 * the share links' path: laid out like the examples while that stays under `limit`
 * bytes, else as sent; a doc whose JSON alone passes `limit` is refused with { error }.
 */
export function docFromMarkdown(markdown, limit = MAX_DOC_BYTES, read = readMarkdown) {
  const { blocks, notices, front } = read(markdown);
  if (front && !front.keys) notices.unshift({ code: 'front_matter_kept', path: '/blocks/0', line: 1, lines: front.lines, fix: 'write each key as key: plain text' });
  const { title, ...meta } = front?.keys ?? {};
  const compact = JSON.stringify({ ...(title === undefined ? {} : { title }), ...(Object.keys(meta).length ? { meta } : {}), blocks });
  if (overCap(compact, limit)) return { error: `The Markdown makes a doc too big for the editor (over ${limit / 1_000_000} MB)`, blocks: blocks.length, notices };
  return { text: tidyJson(compact, limit), blocks: blocks.length, notices };
}

/** The largest image output, in bytes, a notebook keeps inline in the editor's doc. */
export const NOTEBOOK_IMAGE_BYTES = 500_000;

/**
 * A Jupyter notebook's text as the doc `portable-doc import` makes of it: { text, blocks, notices },
 * each image output an image block with a data:image URL (one over NOTEBOOK_IMAGE_BYTES left out with
 * a notebook_image_too_big notice), or { error } with the command line's message, or when the doc is over `limit`.
 */
export function docFromNotebook(notebook, limit = MAX_DOC_BYTES) {
  const read = readNotebook(notebook, { inline: NOTEBOOK_IMAGE_BYTES });
  if (read.failure) return { error: read.failure.message };
  const compact = JSON.stringify(read.doc);
  if (overCap(compact, limit)) return { error: `The notebook makes a doc too big for the editor (over ${limit / 1_000_000} MB)` };
  return { text: tidyJson(compact, limit), blocks: read.doc.blocks.length, notices: read.notices };
}

const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Lowercase ASCII letters, digits and single dashes, at most 60 characters.
const slugOf = (s) =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 60).replace(/-+$/, '');

/**
 * What a download of `doc` is called: { title, slug } from its title field, else its first
 * heading's plain text; { title: 'doc', slug: 'doc' } when neither gives a usable name.
 */
export function nameOf(doc) {
  const candidates = [doc && typeof doc === 'object' && !Array.isArray(doc) ? doc.title : undefined];
  if (doc) candidates.push(headingsOf(doc)[0]?.text);
  for (const c of candidates) {
    const title = typeof c === 'string' ? c.replace(/\s+/g, ' ').trim() : '';
    const slug = slugOf(title);
    if (slug) return { title, slug };
  }
  return { title: 'doc', slug: 'doc' };
}

// The root's lang and dir as <PortableDoc> writes them (packages/react/src/root-attrs.ts):
// meta.lang when it has a BCP 47 shape, else en; meta.dir only when ltr, rtl or auto.
const LANG_TAG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/;
function rootLangOf(doc) {
  const meta = doc && typeof doc === 'object' && !Array.isArray(doc) && doc.meta && typeof doc.meta === 'object' && !Array.isArray(doc.meta) ? doc.meta : {};
  const lang = typeof meta.lang === 'string' && LANG_TAG.test(meta.lang) ? meta.lang : 'en';
  return ['ltr', 'rtl', 'auto'].includes(meta.dir) ? ` lang="${lang}" dir="${meta.dir}"` : ` lang="${lang}"`;
}

/**
 * What the Download button saves for the open `tab`: { name, type, text }, or null when
 * there is nothing to save. The Render tab saves the doc's `json`; the HTML tab a whole
 * page around the view's HTML that links `stylesheet`; every text tab its view, with the
 * extension and media type its row of `rows` (text-formats.js) gives, such as .tex for LaTeX, and
 * Markdown in `view.flavor` that flavor before it, such as .mkdocs.md.
 * Files are named after `doc` (the parsed doc) by nameOf, and the page carries its title and,
 * when the doc has words, a meta description of its first 30 as toExcerpt writes them. Its
 * <html> takes lang and dir from the doc's meta by rootLangOf.
 */
export function downloadOf(tab, view, json, stylesheet = 'paper-surface.css', doc = undefined, rows = TEXT_FORMATS) {
  const { title, slug } = nameOf(doc);
  if (tab === 'render') return json?.trim() ? { name: `${slug}.json`, type: 'application/json', text: json.endsWith('\n') ? json : `${json}\n` } : null;
  if (tab === 'html') {
    if (!view?.html) return null;
    const href = String(stylesheet).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const excerpt = toExcerpt(doc, { words: 30 });
    const description = excerpt ? `<meta name="description" content="${escapeHtml(excerpt)}">\n` : '';
    const text = `<!doctype html>\n<html${rootLangOf(doc)}>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n${description}<link rel="stylesheet" href="${href}">\n</head>\n<body>\n<div class="bp-paper-surface bp-paper-article">\n${view.html}\n</div>\n</body>\n</html>\n`;
    return { name: `${slug}.html`, type: 'text/html;charset=utf-8', text };
  }
  const file = rows.find((row) => row.name === tab)?.file;
  // Markdown in a flavor is named for it: guide.mkdocs.md.
  const flavor = tab === 'markdown' && view?.flavor ? `${view.flavor}.` : '';
  return file && view?.[tab] ? { name: `${slug}.${flavor}${file[0]}`, type: file[1], text: view[tab] } : null;
}

const COPY_LABELS = { html: 'HTML', email: 'email HTML', markdown: 'Markdown', text: 'text', latex: 'LaTeX', confluence: 'Confluence storage format' };

/**
 * What the Copy button puts on the clipboard for the open `tab`: { label, text }, or null when
 * there is nothing to copy. The Render tab copies the doc's `json` with a final newline, as
 * Download saves it; HTML and every text tab of `rows` copy their view as the tab shows it, named
 * by COPY_LABELS or else the tab's label.
 */
export function copyOf(tab, view, json, rows = TEXT_FORMATS) {
  if (tab === 'render') return json?.trim() ? { label: 'JSON', text: json.endsWith('\n') ? json : `${json}\n` } : null;
  const row = rows.find((r) => r.name === tab);
  const label = tab === 'html' ? COPY_LABELS.html : row && (COPY_LABELS[tab] ?? row.label);
  return label && view?.[tab] ? { label, text: view[tab] } : null;
}
