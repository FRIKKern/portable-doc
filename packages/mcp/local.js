import { validate } from '@portable-doc/validate';
import { toChatMessages, toMarkdown, toPlainText } from '@portable-doc/text';
import { standalonePage, stylesheet } from '../cli/shared.js';
import { pageLang } from '../cli/page-lang.js';

export const FORMATS = ['html', 'markdown', 'text', 'slack', 'discord'];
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

// One whole page around a render's html, as portable-doc render --standalone writes it:
// the html inside the paper surface, the built stylesheet inline, the doc's title, and lang and dir from its meta.
export function pageOf(doc, html) {
  const css = stylesheet();
  if (css === null) return { ok: false, value: { error: 'a standalone page needs the built @portable-doc/react stylesheet; run npm run react:build' } };
  return { ok: true, value: { html: standalonePage({ title: titleOf(doc), css, body: `<div class="bp-paper-surface">${html}</div>\n`, ...pageLang(doc) }) } };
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
  if (format === 'text') return { ok: true, value: { text: toPlainText(doc, width === undefined ? options : { ...options, width }) } };
  // A chat flavor: the doc as messages, each under the app's own limit (Slack 4000, Discord 2000 characters).
  if (format === 'slack' || format === 'discord') return { ok: true, value: { messages: toChatMessages(doc, { flavor: format }) } };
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
