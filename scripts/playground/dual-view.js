// The Compare outputs view: two of the playground's output formats side by side, each written by the
// same functions the single output view uses, and the pair kept per browser. Plain functions, so the
// tests run them without a browser; the pane is dual-view.jsx.
import { TEXT_FORMATS } from '../../packages/cli/text-formats.js';
import { emailHtmlOf, flavoredMarkdownOf, knownFlavor, textTabsOf } from './outputs.js';

export const COMPARE_KEY = 'portable-doc:playground-compare';
/** The pair shown on a first visit, or when the stored one is gone or unreadable. */
export const DEFAULT_PAIR = ['html', 'markdown'];
/** Below this width, in CSS pixels, the two outputs stack. */
export const STACK_BELOW = 720;

/** The formats either side can show, [name, label] each: HTML, then every text tab of the formats table (`rows`). */
export const compareFormatsOf = (rows = TEXT_FORMATS) => [['html', 'HTML'], ...textTabsOf(rows)];

/** `pair` when both its names are formats of `formats`, else DEFAULT_PAIR. */
export function knownPair(pair, formats = compareFormatsOf()) {
  const known = (name) => formats.some(([id]) => id === name);
  return Array.isArray(pair) && known(pair[0]) && known(pair[1]) ? [pair[0], pair[1]] : [...DEFAULT_PAIR];
}

/** The pair kept in `storage` from the last visit; DEFAULT_PAIR when none, unknown, or the store refuses. */
export function storedPair(storage) {
  try {
    const raw = storage?.getItem(COMPARE_KEY);
    return knownPair(raw ? JSON.parse(raw) : null);
  } catch {
    return [...DEFAULT_PAIR];
  }
}

/** Keeps `pair` for the next visit; a full or blocked store keeps nothing. */
export function storePair(storage, pair) {
  try {
    storage?.setItem(COMPARE_KEY, JSON.stringify(knownPair(pair)));
  } catch {
    // The pair still shows; it is only not kept.
  }
}

/**
 * Format `name` of the page's `view` as the single output view shows its tab: HTML, Markdown (in the
 * page's `flavor` when it has one) and Text from the view, Email by emailHtmlOf, and every other text
 * format by its row's writer, on the doc with its citations as references (`view.out`) when there is one.
 */
export function outputOf(name, view, { flavor = '', rows = TEXT_FORMATS } = {}) {
  const out = view?.out ?? view?.doc;
  if (name === 'html') return view?.html ?? '';
  if (name === 'text') return view?.text ?? '';
  if (name === 'markdown') return knownFlavor(flavor) && out !== undefined ? flavoredMarkdownOf(out, flavor) : (view?.markdown ?? '');
  if (out === undefined) return '';
  if (name === 'email') return emailHtmlOf(out);
  return rows.find((row) => row.name === name)?.write(out) ?? '';
}

/** The pane's layout: two columns, one below STACK_BELOW. Print leaves the pane out (print.mjs). */
export const DUAL_CSS = `
  .pg-compare-pane { margin-top: 16px; }
  .pg-dual { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
  .pg-dual-side { min-width: 0; } .pg-dual-side > .pg-source { margin-top: 8px; max-height: 60vh; }
  @media (max-width: ${STACK_BELOW}px) { .pg-dual { grid-template-columns: minmax(0, 1fr); } }
`;
