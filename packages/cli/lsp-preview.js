// SPDX-License-Identifier: Apache-2.0
// portable-doc.preview: an open doc's current text, saved or not, rendered for the editor's preview pane as render
// renders it: html as render --format html --standalone (the React renderer, its stylesheet inline), any other
// text format as render --format <name>. Images stay their addresses: nothing is fetched, and no file is read but
// the renderer's own and, for the html page's footer and structured data, the doc's git log, file time, portable-doc.json and its folders' index.json. A doc that does not validate gets its problems instead. portable-doc/previewChanged tells
// the editor a previewed doc changed, after the diagnostics' debounce, so it asks again.
import path from 'node:path';
import { toMarkdown, toPlainText } from '@portable-doc/text';
import { validate } from '@portable-doc/validate';
import { isRenderable, parseDoc, renderHtml, standalonePage, stylesheet } from './shared.js';
import { themeCss } from './page-theme.js';
import { titleOf } from './commands/render.js';
import { FORMATS, formatRow, orList } from './formats.js';
import { pageLang } from './page-lang.js';
import { footerFor, pageFooter } from './page-footer.js';
import { feedbackFor } from './page-feedback.js';
import { socialTags } from './social-meta.js';
import { structuredData } from './structured-data.js';
import { shown } from './words.js';

export const PREVIEW = 'portable-doc.preview';
export const PREVIEW_CHANGED = 'portable-doc/previewChanged';

/** The formats preview gives: each row that writes text, in the table's order. */
export const previewFormats = () => FORMATS.filter((row) => !row.binary).map((row) => row.name);

/** Why `format` cannot be previewed, naming the text formats; null when it can. */
export function formatRefusal(format) {
  if (typeof format === 'string' && previewFormats().includes(format)) return null;
  const which = `preview gives a text format: ${orList(previewFormats())}`;
  if (typeof format === 'string' && formatRow(format)?.binary) return `${format} makes a file, not text; ${which}`;
  return `${typeof format === 'string' ? `"${shown(format)}" is not a format` : 'format must be a string'}; ${which}`;
}

/** The doc (at `file`, or null) as render writes it in `format`: { output }, or { refused } when the renderer is not built. */
async function rendered(doc, format, file) {
  if (format === 'html') {
    const r = await renderHtml(isRenderable(doc) ? doc : [], { headingIds: false });
    if (r.missing) return { refused: r.missing };
    const css = stylesheet();
    if (css === null) return { refused: 'html needs @portable-doc/react built; run "npm run react:build" in the repo' };
    const title = titleOf(doc, file);
    // The footer render gives the saved doc; a portable-doc.json its reader refuses leaves its links out.
    let footer;
    try {
      footer = footerFor(doc, file ?? '-', { title });
    } catch {
      footer = pageFooter(doc, file);
    }
    let feedback = null;
    try {
      feedback = feedbackFor(doc, file ?? '-', { title });
    } catch {
      /* a refused portable-doc.json leaves the prompt out, as it leaves the footer's links */
    }
    return { output: standalonePage({ title, css, body: r.html, ...pageLang(doc), head: [socialTags(doc, { title, base: undefined, output: undefined }), structuredData(doc, file ?? '-', { title }), feedback?.style].filter(Boolean).join('\n'), theme: themeCss('auto'), footer: [feedback?.html, footer.html].filter(Boolean).join('\n'), printButton: true }) };
  }
  if (format === 'markdown') return { output: toMarkdown(doc, {}) };
  if (format === 'text') return { output: toPlainText(doc, {}) };
  if (format === 'slides') {
    const css = stylesheet();
    if (css === null) return { refused: 'slides needs @portable-doc/react built; run "npm run react:build" in the repo' };
    const [{ deck }, fields, embeds] = await Promise.all([import('./slides.js'), import('@portable-doc/react/field-blocks'), import('@portable-doc/react/embed')]);
    return { output: deck(doc, { css, level: undefined, blocks: { ...fields.fieldBlocks, ...embeds.embedBlocks() } }).html };
  }
  const row = formatRow(format);
  const value = row.write(doc, { base: file ? path.dirname(file) : '.' });
  return { output: row.print ? row.print(value) : value };
}

/**
 * The preview of `text` (the doc at `file`, null when it has no path) in `format`: { format, output }, or
 * { format, problems } (each validate's { code, path, message }, or one for bad JSON with its line and column),
 * or { refused } for a format that is not text or a renderer that is not built.
 */
export async function preview(text, file, format) {
  const refusal = formatRefusal(format);
  if (refusal) return { refused: refusal };
  const parsed = parseDoc(file ?? '-', text);
  if (parsed.failure) {
    const { line, column } = parsed.failure;
    return { format, problems: [{ code: 'json', path: '', message: `bad JSON: ${parsed.failure.message}`, ...(line ? { line, column } : {}) }] };
  }
  const result = validate(parsed.doc);
  if (!result.ok) return { format, problems: result.errors.map(({ code, path: at, message }) => ({ code, path: at, message })), ...(result.more ? { more: result.more } : {}) };
  const r = await rendered(parsed.doc, format, file);
  return r.refused ? r : { format, output: r.output };
}

/**
 * The docs an editor previewed, by uri: `run(args, textOf, fileOf)` answers the command and remembers its doc;
 * `changed(uri, notify)` sends previewChanged for one of them; `closed(uri)` forgets it.
 */
export function previews() {
  const seen = new Set();
  return {
    run(args, textOf, fileOf) {
      const { uri, format = 'html' } = (Array.isArray(args) ? args[0] : args) ?? {};
      const text = typeof uri === 'string' ? textOf(uri) : undefined;
      if (text === undefined) return Promise.resolve({ refused: 'preview takes { uri, format } of a doc open in the editor' });
      const refusal = formatRefusal(format);
      if (refusal) return Promise.resolve({ refused: refusal });
      seen.add(uri);
      return preview(text, fileOf(uri), format);
    },
    changed(uri, notify) {
      if (seen.has(uri)) notify({ jsonrpc: '2.0', method: PREVIEW_CHANGED, params: { uri } });
    },
    closed: (uri) => seen.delete(uri),
  };
}
