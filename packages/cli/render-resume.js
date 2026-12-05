// SPDX-License-Identifier: Apache-2.0
// render --standalone on a long page: remember where the reader stopped. As the reader scrolls, at most once a second,
// the id of the last heading passed is kept in the reader's own browser storage under the page's path; a later visit
// without a #anchor offers "Continue where you left off: <heading>" with a link there and a Dismiss button, which
// forgets it. Nothing is sent anywhere and no cookie is set; the script holds no doc text, it reads headings off the page.

import { stats } from './doc-stats.js';

/** Pages over this many words remember the reader's place, unless meta.resume says otherwise. */
export const RESUME_WORDS = 3000;

/**
 * The reader's stored place for one page: { save(id), load(), clear() }. `storage` is a function giving the storage
 * (reading window.localStorage itself throws where storage is blocked); every call is caught, so a blocked or full
 * storage only means nothing is kept. Only a heading id is stored, under "pd-resume:" and the page's path.
 */
export function resumeStore(storage, page) {
  const key = 'pd-resume:' + page;
  const use = (fn, fallback) => {
    try {
      return fn(storage());
    } catch {
      return fallback;
    }
  };
  return {
    save: (id) => use((s) => (typeof id === 'string' && id !== '' ? (s.setItem(key, id), true) : false), false),
    load: () => use((s) => {
      const id = s.getItem(key);
      return typeof id === 'string' && id !== '' ? id : null;
    }, null),
    clear: () => use((s) => (s.removeItem(key), true), false),
  };
}

/** What the bar offers: { id, heading } for the stored id when `find(id)` gives an element with text, else null. */
export function resumeOffer(store, find) {
  const id = store.load();
  const el = id === null ? null : find(id);
  const heading = el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : '';
  return heading === '' ? null : { id, heading };
}

// The page script: the two helpers above as written, the bar shown on a visit without a #anchor, and the place kept on
// scroll, at most once a second. A heading is passed once its top is at or above the top of the window.
export const RESUME_SCRIPT = `(() => {
${resumeStore}
${resumeOffer}
const store = resumeStore(() => window.localStorage, window.location.pathname);
const bar = document.getElementById('pd-resume');
const link = bar.querySelector('a');
const heads = Array.from(document.querySelectorAll('main h1[id], main h2[id], main h3[id], main h4[id], main h5[id], main h6[id]'));
const offer = window.location.hash ? null : resumeOffer(store, (id) => document.getElementById(id));
if (offer) {
  link.setAttribute('href', '#' + offer.id);
  link.textContent = offer.heading;
  bar.hidden = false;
}
link.addEventListener('click', () => { bar.hidden = true; });
bar.querySelector('button').addEventListener('click', () => {
  store.clear();
  bar.hidden = true;
});
let last = 0;
let timer = null;
const keep = () => {
  timer = null;
  last = Date.now();
  let id = null;
  for (const h of heads) {
    if (h.getBoundingClientRect().top > 1) break;
    id = h.id;
  }
  if (id !== null) store.save(id);
};
window.addEventListener('scroll', () => {
  if (timer === null) timer = window.setTimeout(keep, Math.max(0, 1000 - (Date.now() - last)));
}, { passive: true });
})();
`;

const STYLE = `<style>
.pd-resume { position: fixed; bottom: 1rem; left: 50%; transform: translateX(-50%); z-index: 3; max-width: calc(100% - 2rem); padding: .375rem .75rem; font-size: .875rem; background: Canvas; color: CanvasText; border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); border-radius: .375rem; box-shadow: 0 2px 8px color-mix(in srgb, CanvasText 15%, transparent); }
.pd-resume button { margin-left: .5rem; font: inherit; }
@media print { .pd-resume { display: none !important; } }
</style>`;

const TOP = `<div class="pd-resume" id="pd-resume" role="region" aria-label="Resume reading" hidden>Continue where you left off: <a href="#"></a><button type="button">Dismiss</button></div>`;

/** Does the page for `doc` remember the reader's place: meta.resume true or false decides, else over 3,000 words. */
export function wantsResume(doc) {
  const asked = Array.isArray(doc) ? undefined : doc?.meta?.resume;
  if (asked === true || asked === false) return asked;
  return stats(doc).words > RESUME_WORDS;
}

/** The resume parts of a standalone page: { style (for <head>), top (the bar, hidden until there is a place), end, script }. */
export const resumeParts = () => ({ style: STYLE, top: TOP, end: '', script: RESUME_SCRIPT });
