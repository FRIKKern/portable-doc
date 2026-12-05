// SPDX-License-Identifier: Apache-2.0
// render --standalone's "Was this page helpful?" prompt, from portable-doc.json's site.feedback: Yes and No are plain
// mailto: or issue links, prefilled with the page's title, path, address and answer, so the reader's own mail client
// or forge opens. The page sends nothing: no script, no form, no tracking. Hidden in print; meta.feedback false drops it.

import path from 'node:path';
import { readConfig } from './config.js';
import { issueHref } from './page-footer.js';
import { pageLang } from './page-lang.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The prompt's words by language; any other language gets English.
const WORDS = {
  en: ['Was this page helpful?', 'Yes', 'No'],
  nb: ['Var denne siden nyttig?', 'Ja', 'Nei'],
  de: ['War diese Seite hilfreich?', 'Ja', 'Nein'],
  fr: ['Cette page vous a-t-elle \u00e9t\u00e9 utile ?', 'Oui', 'Non'],
  es: ['\u00bfTe ha sido \u00fatil esta p\u00e1gina?', 'S\u00ed', 'No'],
};
const ALIASES = { no: 'nb', nn: 'nb' };

/** The prompt's [question, yes, no] in `lang` (a language tag), English when there are none for it. */
export function feedbackWords(lang = 'en') {
  const primary = String(lang).toLowerCase().split('-')[0];
  return WORDS[ALIASES[primary] ?? primary] ?? WORDS.en;
}

export const FEEDBACK_STYLE = `<style>
.pd-feedback { max-width: 48rem; margin: 2rem auto 0; font-size: 0.875rem; }
.pd-feedback a { margin-left: 0.5rem; }
@media print { .pd-feedback { display: none; } }
</style>`;

/**
 * The prompt for `doc` at `file`, `feedback` site.feedback ({ email } or { issueUrl }), `base` the config's folder:
 * an <aside> with Yes and No links, '' when `feedback` is unset or meta.feedback is false. An email link's subject
 * holds the title and answer, its body the page's address (`url`) or path; an issueUrl has {title}, {path}, {url}
 * and {answer} ("yes" or "no") filled in, each URL-encoded.
 */
export function feedbackHtml(doc, file, { feedback, base, title = '', url = '' } = {}) {
  const off = doc?.meta?.feedback;
  if (!feedback || off === false || off === 'false') return '';
  const [question, ...answers] = feedbackWords(pageLang(doc).lang);
  const from = base ?? path.dirname(path.resolve(file));
  const href = (answer, word) => {
    if (feedback.issueUrl) return issueHref(feedback.issueUrl.replaceAll('{answer}', answer), { title, file, base: from, url });
    const body = url || path.relative(from, path.resolve(file)).split(path.sep).join('/');
    return `mailto:${feedback.email}?subject=${encodeURIComponent(`${title}: ${word}`)}&body=${encodeURIComponent(body)}`;
  };
  const links = ['yes', 'no'].map((answer, i) => `<a href="${esc(href(answer, answers[i]))}">${esc(answers[i])}</a>`);
  return `<aside class="pd-feedback" aria-label="${esc(question)}"><p>${esc(question)} ${links.join(' ')}</p></aside>`;
}

/** feedbackHtml for the doc at `file`, with site.feedback from the portable-doc.json above it; '' for stdin ('-'). */
export function feedbackFor(doc, file, { title, url } = {}) {
  const config = file && file !== '-' ? readConfig(path.dirname(path.resolve(file))) : null;
  return config?.site?.feedback ? feedbackHtml(doc, file, { feedback: config.site.feedback, base: config.dir, title, url: url ?? '' }) : '';
}
