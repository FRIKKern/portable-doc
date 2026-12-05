// SPDX-License-Identifier: Apache-2.0
// render --standalone: a reader following a long setup guide can tick each step off. Every steps block gets a
// "Mark step N as done" checkbox on each step, an "N of M done" line above it and a Reset button; a ticked step is
// muted. The ticks are kept in the reader's own browser storage under the page's path and the block's id (else its
// place among the page's steps blocks); nothing is sent anywhere. The controls are written hidden and one fixed
// script, which holds no doc text, shows them, so with scripts off the steps are as they were; print hides them.
// --no-step-checks or meta.stepChecks false leaves the page as it was.

// The renderer's own tags: doc text is escaped, so these literals are its own.
const OL = /<(\/?)ol\b[^>]*>/g;
const STEPS = '<ol class="bp-steps">';
const STEP = '<li class="bp-steps__step">';

/** Whether a doc's meta.stepChecks leaves the checkboxes on: anything but false or "false". */
export function wantsStepChecks(doc) {
  const meta = doc !== null && typeof doc === 'object' && !Array.isArray(doc) ? doc.meta : undefined;
  const raw = meta !== null && typeof meta === 'object' ? meta.stepChecks : undefined;
  return raw !== false && raw !== 'false';
}

// A step the renderer writes: one with a title or blocks (or children, their old name).
const shown = (step) => step !== null && typeof step === 'object' && ((typeof step.title === 'string' && step.title !== '') || [step.blocks, step.children].some((list) => Array.isArray(list) && list.length > 0));

/** The ids of the doc's steps blocks that render (ones with a step to show), in document order; '' for one with no id. */
export function stepsIds(doc) {
  const ids = [];
  const seen = new Set();
  const walk = (node) => {
    if (node === null || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (!Array.isArray(node) && node.type === 'steps' && Array.isArray(node.steps) && node.steps.some(shown)) ids.push(typeof node.id === 'string' ? node.id : '');
    for (const value of Array.isArray(node) ? node : Object.values(node)) walk(value);
  };
  walk(doc !== null && typeof doc === 'object' && !Array.isArray(doc) ? doc.blocks : doc);
  return ids;
}

const keyAttr = (key) => key.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * The rendered body with each steps block's controls, hidden for the script to show, and how many blocks got them.
 * `ids` names each block in page order; when its length is not the page's count of blocks, each is named by its place.
 */
export function markSteps(html, ids = []) {
  const starts = [];
  for (let at = html.indexOf(STEPS); at !== -1; at = html.indexOf(STEPS, at + 1)) starts.push(at);
  if (starts.length === 0) return { html, count: 0 };
  const named = ids.length === starts.length;
  // Each edit is [where, how much it replaces, what it writes]; a steps block inside a step is edited on its own.
  const edits = [];
  starts.forEach((start, n) => {
    // The block's own steps are the step rows directly inside its <ol>, not those of a list or steps block in a step.
    const rows = [];
    let depth = 0;
    let seg = start;
    OL.lastIndex = start;
    for (let m = OL.exec(html); m; m = OL.exec(html)) {
      if (depth === 1) for (let s = html.indexOf(STEP, seg); s !== -1 && s < m.index; s = html.indexOf(STEP, s + 1)) rows.push(s);
      depth += m[1] ? -1 : 1;
      seg = m.index + m[0].length;
      if (depth === 0) break;
    }
    const key = named && ids[n] ? `id:${ids[n]}` : `n:${n + 1}`;
    const bar = `<p class="pd-steps-bar" hidden><span role="status" aria-live="polite">${doneLine(0, rows.length)}</span> <button type="button" class="pd-steps-reset">Reset</button></p>`;
    edits.push([start, STEPS.length, `${bar}<ol class="bp-steps" data-pd-steps="${keyAttr(key)}">`]);
    rows.forEach((row, i) => edits.push([row + STEP.length, 0, `<label class="pd-step-check" hidden><input type="checkbox" aria-label="Mark step ${i + 1} as done"> Done</label>`]));
  });
  edits.sort((x, y) => x[0] - y[0]);
  let out = '';
  let from = 0;
  for (const [at, cut, text] of edits) {
    out += html.slice(from, at) + text;
    from = at + cut;
  }
  return { html: out + html.slice(from), count: starts.length };
}

/** The line above a steps block: "N of M done". */
export function doneLine(done, total) {
  return `${done} of ${total} done`;
}

/**
 * The ticks of one steps block on one page: { load(total), save(ticked), clear() }. `storage` is a function giving the
 * storage (reading window.localStorage itself throws where storage is blocked); every call is caught, so a blocked or
 * full storage only means the ticks last as long as the page. Only step numbers are stored, under "pd-steps:", the
 * page's path, a space and the block's key.
 */
export function stepStore(storage, page, block) {
  const key = 'pd-steps:' + page + ' ' + block;
  const use = (fn, fallback) => {
    try {
      return fn(storage());
    } catch {
      return fallback;
    }
  };
  return {
    load: (total) => use((s) => {
      const list = JSON.parse(s.getItem(key) || '[]');
      return Array.isArray(list) ? list.filter((n) => Number.isInteger(n) && n >= 1 && n <= total) : [];
    }, []),
    save: (ticked) => use((s) => (ticked.length ? s.setItem(key, JSON.stringify(ticked)) : s.removeItem(key), true), false),
    clear: () => use((s) => (s.removeItem(key), true), false),
  };
}

// Runs in the page, after doneLine and stepStore: each marked block's controls are shown and its stored ticks restored.
function wireSteps() {
  for (const list of document.querySelectorAll('ol[data-pd-steps]')) {
    const bar = list.previousElementSibling;
    if (!bar || !bar.classList.contains('pd-steps-bar')) continue;
    const boxes = [];
    for (const row of list.children) {
      const label = row.firstElementChild;
      if (label && label.classList.contains('pd-step-check')) boxes.push({ row, label, box: label.querySelector('input') });
    }
    const store = stepStore(() => window.localStorage, window.location.pathname, list.getAttribute('data-pd-steps'));
    const status = bar.querySelector('[role="status"]');
    const show = () => {
      const ticked = [];
      boxes.forEach((b, i) => {
        b.row.classList.toggle('pd-step-done', b.box.checked);
        if (b.box.checked) ticked.push(i + 1);
      });
      status.textContent = doneLine(ticked.length, boxes.length);
      return ticked;
    };
    const kept = store.load(boxes.length);
    boxes.forEach((b, i) => {
      b.box.checked = kept.includes(i + 1);
      b.box.addEventListener('change', () => store.save(show()));
      b.label.hidden = false;
    });
    bar.querySelector('button').addEventListener('click', () => {
      for (const b of boxes) b.box.checked = false;
      show();
      store.clear();
    });
    show();
    bar.hidden = false;
  }
}

export const STEPS_SCRIPT = `(() => {
const doneLine = ${doneLine};
${stepStore}
(${wireSteps})();
})();
`;
if (/<\/script|<!--/i.test(STEPS_SCRIPT)) throw new Error('the step checks script would close its <script> element');

export const STEPS_STYLE = `<style>
.pd-steps-bar { margin: 1rem 0 -.6rem; font-size: .9em; opacity: .85; }
.pd-steps-bar[hidden], .pd-step-check[hidden] { display: none; }
button.pd-steps-reset { font: inherit; color: var(--pd-accent, LinkText); background: none; border: 0; padding: 0; text-decoration: underline; cursor: pointer; }
.pd-step-check { float: right; margin: .15rem 0 0 .75rem; font-size: .85em; cursor: pointer; }
.pd-step-check input { margin: 0 .3em 0 0; vertical-align: middle; }
button.pd-steps-reset:focus-visible, .pd-step-check input:focus-visible { outline: 2px solid var(--pd-accent, currentColor); outline-offset: 2px; }
.bp-steps__step.pd-step-done > :not(.pd-step-check) { opacity: .55; }
.bp-steps__step.pd-step-done > .bp-steps__title { text-decoration: line-through; }
@media print { .pd-steps-bar, .pd-step-check { display: none !important; } .bp-steps__step.pd-step-done > * { opacity: 1; text-decoration: none; } }
</style>`;
