import { validate } from '@portable-doc/validate';
import { toEmailHtml, toMarkdown, toPlainText } from '@portable-doc/text';
import { eachBlock } from '../cli/block-walk.js';
import { OUTPUT_FORMATS, formatRow } from '../cli/formats.js';
import { standalonePage, stylesheet } from '../cli/shared.js';
import { pageLang } from '../cli/page-lang.js';

// The formats render takes: every row of the CLI's format table that may run here (formats.js).
export const FORMATS = OUTPUT_FORMATS.filter((f) => f.mcp).map((f) => f.name);
export const MODES = ['readable', 'round-trip'];
// Plain text's wrap width, the range toPlainText accepts.
export const MIN_WIDTH = 20;
export const MAX_WIDTH = 1000;

// @portable-doc/react is TSX built into packages/react/dist. It loads on the first local
// html render, so a checkout that has not built it still runs every other tool. The field
// and embed emitters are opt-in there; the reader renders those blocks, so they load too.
let react;
async function loadReact() {
  react ??= Promise.all([
    import('@portable-doc/react'),
    import('@portable-doc/react/field-blocks'),
    import('@portable-doc/react/embed'),
  ]).then(([core, { fieldBlocks }, { embedBlocks }]) => ({
    render: core.renderPortableDocument,
    blocks: { ...fieldBlocks, ...embedBlocks() },
  })).catch((e) => {
    react = undefined;
    throw e;
  });
  return react;
}

const blocksOf = (doc) => (Array.isArray(doc) ? doc : doc.blocks);

const named = (s) => (typeof s === 'string' && s.trim()) || '';
const titleOf = (doc) => (!Array.isArray(doc) && (named(doc.title) || (doc.meta !== null && typeof doc.meta === 'object' && named(doc.meta.title)))) || 'PortableDoc';

const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();

/** An email's subject, as examples/email picks it: the doc's title, else its first heading's text, else PortableDoc. */
export function subjectOf(doc) {
  if (!Array.isArray(doc) && typeof doc.title === 'string' && oneLine(doc.title)) return oneLine(doc.title);
  const first = blocksOf(doc).find((b) => /^(heading|h[1-6])$/.test(b?.type));
  return (first && oneLine(toPlainText([first]))) || 'PortableDoc';
}

// One whole page around a render's html, as portable-doc render --standalone writes it:
// the html inside the paper surface, the built stylesheet inline, the doc's title, and lang and dir from its meta.
export function pageOf(doc, html) {
  const css = stylesheet();
  if (css === null) return { ok: false, value: { error: 'a standalone page needs the built @portable-doc/react stylesheet; run npm run react:build' } };
  return { ok: true, value: { html: standalonePage({ title: titleOf(doc), css, body: `<div class="bp-paper-surface">${html}</div>\n`, ...pageLang(doc) }) } };
}

// One JSON Pointer step read back: ~1 is /, ~0 is ~.
const unescape = (key) => key.replace(/~1/g, '/').replace(/~0/g, '~');

/** `doc` with every block of a type in `types` left out, at any depth where the schema puts blocks, as toMarkdown's omitTypes does; `doc` itself when `types` is empty. */
export function withoutTypes(doc, types) {
  if (!Array.isArray(types) || types.length === 0) return doc;
  const omit = new Set(types);
  const copy = structuredClone(Array.isArray(doc) ? { blocks: doc } : doc);
  const paths = [];
  eachBlock(copy.blocks, (b, path) => omit.has(b.type) && paths.push(path));
  // Last first, so an earlier sibling's index and a parent's path still hold when it is cut.
  for (const path of paths.reverse()) {
    const keys = path.slice(1).split('/').map(unescape);
    const last = keys.pop();
    const parent = keys.reduce((n, k) => (n === null || typeof n !== 'object' ? undefined : n[k]), copy);
    if (Array.isArray(parent)) parent.splice(Number(last), 1);
    else if (parent !== null && typeof parent === 'object') delete parent[last];
  }
  return Array.isArray(doc) ? copy.blocks : copy;
}

export async function renderLocal(doc, format, mode = 'readable', standalone = false, width = undefined, options = {}) {
  const checked = validate(doc);
  if (!checked.ok) {
    const n = checked.errors.length + (checked.more ?? 0);
    const more = checked.more ? { more: checked.more } : {};
    return { ok: false, value: { error: `the doc does not validate (${n} ${n === 1 ? 'error' : 'errors'}); explain turns them into words`, errors: checked.errors, ...more } };
  }
  if (format === 'markdown' && mode === 'round-trip') {
    const { markdown, lost } = toMarkdown(doc, { mode: 'round-trip' });
    return { ok: true, value: { markdown, lost } };
  }
  // options: render's links and headingOffset, already checked for this format (render-options.js).
  if (format === 'markdown') return { ok: true, value: { markdown: toMarkdown(doc, options) } };
  // An email ready to send: the body styled inline for mail apps, the text part wrapped at 72 with its links as notes.
  if (format === 'email') return { ok: true, value: { html: toEmailHtml(doc), text: toPlainText(doc, { width: 72, links: 'notes' }), subject: subjectOf(doc) } };
  if (format === 'text') return { ok: true, value: { text: toPlainText(doc, width === undefined ? options : { ...options, width }) } };
  // Every other format but html is its row's writer in the CLI's format table, as portable-doc render --format runs it:
  // body: true gives LaTeX's body alone; no file is read and nothing is fetched, so a docx's local image is its alt text,
  // named in notices, and a web image its alt text linked to its address. Bytes come as base64, with their size.
  const row = formatRow(format);
  if (row?.write) {
    const notices = [];
    const out = row.write(withoutTypes(doc, options.omitTypes), { ...options, files: false, notice: (note) => notices.push(note) });
    const value = row.binary ? { [row.key]: out.toString('base64'), bytes: out.length } : { [row.key]: out };
    return { ok: true, value: { ...value, ...(notices.length ? { notices } : {}) } };
  }
  let renderer;
  try {
    renderer = await loadReact();
  } catch (e) {
    return { ok: false, value: { error: `local html needs the built @portable-doc/react (run npm run react:build), or set BARKPARK_URL: ${e.code ?? e.message}` } };
  }
  // A standalone page is read offline, so its headings carry their anchors for the doc's #links.
  const html = renderer.render(blocksOf(doc), { blocks: renderer.blocks, ...(standalone ? { headingIds: true } : {}) });
  return standalone ? pageOf(doc, html) : { ok: true, value: { html } };
}
