// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: each step of a steps block gets a checkbox ("Mark step N as done") the reader
// ticks off while following a long guide, with an "N of M done" line and a Reset button above the steps. Ticks are
// kept in the reader's own browser storage, under the page's path and the block's number on the page; nothing is
// sent. The page's markup is unchanged: one fixed script, holding no doc text, adds the controls, so with scripts off
// the steps render as before, and where storage is blocked the ticks last for the visit. --no-step-checks or
// meta.stepChecks false leaves the page without the script.

/** Does the page for `doc` get step checkboxes: yes, unless meta.stepChecks is false. */
export const wantsStepChecks = (doc) => Array.isArray(doc) || doc?.meta?.stepChecks !== false;

/** How many steps blocks the rendered body has; the script and its style go in only when there is one. */
export const stepBlocks = (html) => html.split('<ol class="bp-steps">').length - 1;

/**
 * Runs in the page (and in tests on a fake page): wires every steps block in `doc`. `store` returns the browser's
 * storage and may throw where storage is blocked; `path` is the page's path. A block's ticks are kept under
 * `pd-steps:<path>#<n>`, n counting the page's steps blocks from 1, as a JSON list of the ticked steps' indexes.
 */
export function wireStepChecks(doc, store, path) {
  let storage = null;
  try {
    storage = store();
  } catch {
    storage = null;
  }
  const read = (key) => {
    try {
      const list = JSON.parse((storage && storage.getItem(key)) || '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  };
  const write = (key, list) => {
    try {
      if (!storage) return;
      if (list.length) storage.setItem(key, JSON.stringify(list));
      else storage.removeItem(key);
    } catch {
      // Blocked or full: the ticks last for this visit.
    }
  };
  Array.from(doc.querySelectorAll('ol.bp-steps')).forEach((list, n) => {
    const steps = Array.from(list.children).filter((li) => li.classList.contains('bp-steps__step'));
    if (!steps.length) return;
    const key = `pd-steps:${path}#${n + 1}`;
    const done = new Set(read(key).filter((i) => Number.isInteger(i) && i >= 0 && i < steps.length));
    const bar = doc.createElement('p');
    bar.className = 'pd-steps-progress';
    const count = doc.createElement('span');
    count.setAttribute('role', 'status');
    const reset = doc.createElement('button');
    reset.type = 'button';
    reset.className = 'pd-steps-reset';
    reset.textContent = 'Reset';
    bar.append(count, ' ', reset);
    const boxes = steps.map((li, i) => {
      const box = doc.createElement('input');
      box.type = 'checkbox';
      box.className = 'pd-step-check';
      box.setAttribute('aria-label', `Mark step ${i + 1} as done`);
      box.addEventListener('change', () => {
        if (box.checked) done.add(i);
        else done.delete(i);
        show();
        write(key, Array.from(done).sort((a, b) => a - b));
      });
      li.insertBefore(box, li.firstChild);
      return box;
    });
    const show = () => {
      boxes.forEach((box, i) => {
        box.checked = done.has(i);
        steps[i].classList.toggle('pd-step-done', box.checked);
      });
      count.textContent = `${done.size} of ${steps.length} done`;
      reset.hidden = done.size === 0;
    };
    reset.addEventListener('click', () => {
      done.clear();
      show();
      write(key, []);
    });
    show();
    list.parentNode.insertBefore(bar, list);
  });
}

export const STEP_SCRIPT = `(${wireStepChecks})(document, () => window.localStorage, location.pathname);
`;
if (/<\/script|<!--/i.test(STEP_SCRIPT)) throw new Error('the step checks script would close its <script> element');

export const STEP_STYLE = `<style>
.pd-steps-progress { margin: 0 0 .5rem; font-size: .875rem; }
.pd-steps-reset { margin-left: .5em; padding: 0; font: inherit; color: var(--pd-accent, LinkText); background: none; border: 0; text-decoration: underline; cursor: pointer; }
.pd-steps-reset[hidden] { display: none; }
.pd-step-check { float: left; margin: .3em .6em 0 0; width: 1.1em; height: 1.1em; }
.pd-step-check:focus-visible, .pd-steps-reset:focus-visible { outline: 2px solid var(--pd-accent, currentColor); outline-offset: 2px; }
.pd-step-done > :not(.pd-step-check) { opacity: .6; }
.pd-step-done > .bp-steps__title { text-decoration: line-through; }
@media print { .pd-step-check, .pd-steps-progress { display: none !important; } .pd-step-done > :not(.pd-step-check) { opacity: 1; } .pd-step-done > .bp-steps__title { text-decoration: none; } }
</style>`;
