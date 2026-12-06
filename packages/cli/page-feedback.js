// SPDX-License-Identifier: Apache-2.0
// The "Was this page helpful?" prompt at the end of a render --standalone page, from portable-doc.json's
// site.feedback: Yes and No are plain mailto: or issue links with the page's title, path, address and the answer
// filled in, so the reader's own mail client or forge opens. The page sends nothing, runs no script, tracks nothing.

import path from 'node:path';
import { readConfig } from './config.js';
import { issueHref } from './page-footer.js';
import { pageLang } from './page-lang.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The prompt's words by the doc's meta.lang, its first part; any other language gets English.
const WORDS = {
  en: { ask: 'Was this page helpful?', yes: 'Yes', no: 'No' },
  nb: { ask: 'Var denne siden nyttig?', yes: 'Ja', no: 'Nei' },
  de: { ask: 'War diese Seite hilfreich?', yes: 'Ja', no: 'Nein' },
  fr: { ask: 'Cette page vous a-t-elle été utile ?', yes: 'Oui', no: 'Non' },
  es: { ask: '¿Te ha resultado útil esta página?', yes: 'Sí', no: 'No' },
};
WORDS.no = WORDS.nb;

/** The prompt's words for `lang` (a language tag such as "nb-NO"), English when it has none of its own. */
export const feedbackWords = (lang) => WORDS[typeof lang === 'string' ? lang.toLowerCase().split(/[-_]/)[0] : 'en'] ?? WORDS.en;

/**
 * The Yes or No address: with `feedback.email`, a mailto: whose subject is the title and `answer` and whose body
 * names the page (`url`, else its path); with `feedback.issueUrl`, that template with {title}, {path}, {url} and
 * {answer} filled in, each URL-encoded.
 */
export function feedbackHref(feedback, { answer, title = '', file, base, url = '', ask }) {
  if (feedback.issueUrl) return issueHref(feedback.issueUrl.replaceAll('{answer}', encodeURIComponent(answer)), { title, file, base, url });
  const page = url || decodeURIComponent(issueHref('{path}', { file, base }));
  const subject = `${title}: ${answer}`;
  const body = `${ask} ${answer}\n${page}\n`;
  return `mailto:${feedback.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/**
 * The prompt's HTML for `doc` at `file` ('' with no site.feedback, meta.feedback false, or no file on disk):
 * an <aside> holding the question and its Yes and No links, in meta.lang's words.
 */
export function feedbackHtml(doc, file, { feedback, base, title = '', url = '', lang } = {}) {
  if (!feedback || !file || file === '-' || doc?.meta?.feedback === false) return '';
  const words = feedbackWords(lang);
  const link = (answer) => `<a href="${esc(feedbackHref(feedback, { answer, title, file, base, url, ask: words.ask }))}">${esc(answer)}</a>`;
  return `<aside class="pd-feedback" aria-label="${esc(words.ask)}"><p>${esc(words.ask)} ${link(words.yes)} ${link(words.no)}</p></aside>`;
}

/** feedbackHtml for the doc at `file` ('-' for stdin), with site.feedback from the portable-doc.json above it; `title` and `url` fill its links. */
export function feedbackFor(doc, file, { title, url } = {}) {
  if (!file || file === '-' || doc?.meta?.feedback === false) return '';
  const config = readConfig(path.dirname(path.resolve(file)));
  const base = config?.dir ?? path.dirname(path.resolve(file));
  return feedbackHtml(doc, file, { feedback: config?.site?.feedback, base, title, url: url ?? '', lang: pageLang(doc).lang });
}
