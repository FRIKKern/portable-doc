// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: a "Was this page helpful?" prompt closing the page, before its footer, from
// portable-doc.json's site.feedback. Yes and No are plain mailto: or issue links with the page's title, path,
// address and the answer filled in, URL-encoded: they open the reader's own mail client or forge. The page sends
// nothing, tracks nothing and adds no script. meta.feedback false leaves it out; print hides it.

import path from 'node:path';
import { readConfig } from './config.js';
import { issueHref } from './page-footer.js';
import { pageLang } from './page-lang.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The prompt and its two answers per language, as HTML; nb's words also serve nn and no, en any other language.
const WORDS = {
  en: ['Was this page helpful?', 'Yes', 'No'],
  nb: ['Var denne siden nyttig?', 'Ja', 'Nei'],
  de: ['War diese Seite hilfreich?', 'Ja', 'Nein'],
  fr: ['Cette page vous a-t-elle &#233;t&#233; utile&#160;?', 'Oui', 'Non'],
  es: ['&#191;Te ha resultado &#250;til esta p&#225;gina?', 'S&#237;', 'No'],
};
const ALIAS = { nn: 'nb', no: 'nb' };

/** The prompt's words for `doc`'s meta.lang: [question, yes, no], as HTML. */
export function feedbackWords(doc) {
  const lang = (pageLang(doc).lang ?? 'en').split('-')[0].toLowerCase();
  return WORDS[ALIAS[lang] ?? lang] ?? WORDS.en;
}

export const FEEDBACK_STYLE = `<style>
.pd-feedback { max-width: 48rem; margin: 2rem auto 0; font-size: 0.875rem; }
.pd-feedback a { margin-inline-start: 0.75rem; }
@media print { .pd-feedback { display: none !important; } }
</style>`;

/**
 * The address a Yes or No link opens, `answer` "yes" or "no": with `feedback.email` a mailto: whose subject holds
 * the answer and `title` and whose body the page's `url` (else its path); with `feedback.issueUrl` that template
 * with {answer} and issueHref's {title}, {path} and {url}, each URL-encoded.
 */
export function feedbackHref(feedback, answer, { title = '', file, base, url = '' }) {
  if (feedback.issueUrl) return issueHref(feedback.issueUrl.replaceAll('{answer}', answer), { title, file, base, url });
  const where = url || decodeURIComponent(issueHref('{path}', { file, base }));
  return `mailto:${feedback.email}?subject=${encodeURIComponent(`Feedback (${answer}): ${title}`)}&body=${encodeURIComponent(`Page: ${where}`)}`;
}

/** The prompt for `doc` at `file` with `feedback` (site.feedback): { html, style }, or null when unset or meta.feedback is false. */
export function feedbackParts(doc, file, feedback, { base, title = '', url = '' } = {}) {
  if (!feedback || !file || file === '-') return null;
  if (doc !== null && typeof doc === 'object' && !Array.isArray(doc) && doc.meta?.feedback === false) return null;
  const [question, yes, no] = feedbackWords(doc);
  const from = base ?? path.dirname(path.resolve(file));
  const link = (answer, words) => `<a href="${esc(feedbackHref(feedback, answer, { title, file, base: from, url }))}">${words}</a>`;
  const html = `<aside class="pd-feedback" aria-label="${question}"><p>${question} ${link('yes', yes)} ${link('no', no)}</p></aside>`;
  return { html, style: FEEDBACK_STYLE };
}

/** feedbackParts with site.feedback from the portable-doc.json above `file` (a bad one is a usage error). */
export function feedbackFor(doc, file, { title, url } = {}) {
  const config = file && file !== '-' ? readConfig(path.dirname(path.resolve(file))) : null;
  return feedbackParts(doc, file, config?.site?.feedback, { base: config?.dir, title, url: url ?? '' });
}
