// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: tabs and code-tabs blocks become working tab strips that stay in step. Blocks
// with the same labels (in any order, case aside), or code tabs with the same syncKey, switch together: choosing
// "yarn" in one shows yarn in every one of them. The choice is kept in the reader's own browser storage under the
// group's key and restored on the next visit; nothing is sent. The page's markup is unchanged: one fixed script,
// holding no doc text, hides the other panels and wires the strip (roles, aria-selected, arrow keys), so with scripts
// off every panel shows in order, and where storage is blocked the choice lasts for the visit. Print shows every panel
// under its tab's name. An #anchor, a clicked #link or a search hit (render-search.js) in a closed tab opens the tabs and
// <details> around it, there only: it is no choice of the reader's, so the group stays and nothing is kept.

/** How many tabs and code-tabs blocks the rendered body has; the script and its style go in only when there is one. */
export const tabBlocks = (html) => html.split('<div class="bp-tabs">').length - 1 + html.split(/<div class="bp-code-tabs"[ >]/).length - 1;

/**
 * Runs in the page (and in tests on a fake page): wires every tabs and code-tabs block in `doc`. `store` returns the
 * browser's storage and may throw where storage is blocked. A group's choice is kept under `pd-tabs:<group>`, the
 * group being `key:<syncKey>` or `labels:` and the block's sorted labels joined by a newline, as the chosen label.
 * A `pd-reveal` event on an element opens the tabs around it.
 */
export function wireTabSync(doc, store) {
  let storage = null;
  try {
    storage = store();
  } catch {
    storage = null;
  }
  const read = (key) => {
    try {
      return (storage && storage.getItem(key)) || '';
    } catch {
      return '';
    }
  };
  const write = (key, value) => {
    try {
      if (storage) storage.setItem(key, value);
    } catch {
      // Blocked or full: the choice lasts for this visit.
    }
  };
  const norm = (text) => (text || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const kinds = [
    ['bp-tabs', 'bp-tabs__tab', 'bp-tabs__panel'],
    ['bp-code-tabs', 'bp-code-tabs__tab', 'bp-code-tabs__panel'],
  ];
  const blocks = [];
  let n = 0;
  kinds.forEach(([root, tab, panel]) => {
    Array.from(doc.querySelectorAll(`div.${root}`)).forEach((el) => {
      // Only this block's own strip and panels: a tabs panel may hold another tabs block.
      const strip = el.querySelector(`:scope > .${root}__strip`);
      const tabs = strip ? Array.from(strip.querySelectorAll(`:scope > .${tab}`)) : [];
      const panels = Array.from(el.querySelectorAll(`:scope > .${root}__panels > .${panel}`));
      if (!tabs.length || tabs.length !== panels.length) return;
      n += 1;
      const labels = tabs.map((t) => norm(t.textContent));
      const sync = el.getAttribute('data-sync-key') || '';
      const group = sync ? `key:${sync}` : `labels:${labels.slice().sort().join('\n')}`;
      const block = { tabs, panels, labels, group, active: `${tab}--active` };
      tabs.forEach((t, i) => {
        if (!t.id) t.id = `pd-tab-${n}-${i + 1}`;
        if (!panels[i].id) panels[i].id = `pd-tabpanel-${n}-${i + 1}`;
        t.setAttribute('aria-controls', panels[i].id);
        panels[i].setAttribute('role', 'tabpanel');
        panels[i].setAttribute('aria-labelledby', t.id);
        panels[i].setAttribute('data-pd-tab', t.textContent.trim().replace(/\s+/g, ' '));
        panels[i].tabIndex = 0;
        t.addEventListener('click', () => choose(block, i));
      });
      strip.addEventListener('keydown', (e) => {
        const from = tabs.indexOf(e.target);
        if (from < 0) return;
        const last = tabs.length - 1;
        const to = { ArrowRight: from === last ? 0 : from + 1, ArrowLeft: from === 0 ? last : from - 1, Home: 0, End: last }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        choose(block, to);
        tabs[to].focus();
      });
      blocks.push(block);
    });
  });
  const show = (block, at) => {
    block.tabs.forEach((t, i) => {
      t.setAttribute('aria-selected', i === at ? 'true' : 'false');
      t.classList.toggle(block.active, i === at);
      t.tabIndex = i === at ? 0 : -1;
      block.panels[i].hidden = i !== at;
    });
  };
  // Every block of the group with that label shows it; one of the group without it keeps its own tab.
  const pick = (group, label) => {
    blocks.forEach((b) => {
      const at = b.group === group ? b.labels.indexOf(label) : -1;
      if (at >= 0) show(b, at);
    });
  };
  function choose(block, at) {
    const label = block.labels[at];
    show(block, at);
    pick(block.group, label);
    write(`pd-tabs:${block.group}`, label);
  }
  blocks.forEach((b) => {
    const stored = b.labels.indexOf(read(`pd-tabs:${b.group}`));
    const marked = b.tabs.findIndex((t) => t.classList.contains(b.active));
    show(b, stored >= 0 ? stored : Math.max(marked, 0));
  });

  // Opens each closed tab and <details> around `el`; true when there was one.
  const reveal = (el) => {
    let opened = false;
    blocks.forEach((b) => {
      const at = b.panels.findIndex((p) => p.contains(el));
      if (at < 0 || !b.panels[at].hidden) return;
      show(b, at);
      opened = true;
    });
    for (let p = el; p; p = p.parentElement) {
      if (p.tagName !== 'DETAILS' || p.open) continue;
      p.open = true;
      opened = true;
    }
    return opened;
  };
  const named = (hash) => {
    let id = hash.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      // Not an escaped address: the id as written.
    }
    return id ? doc.getElementById(id) : null;
  };
  // Scrolls only when something opened: else the browser's own scroll, or the place Back returns to, stands.
  const go = () => {
    const el = named(win.location.hash);
    if (el && reveal(el) && el.scrollIntoView) el.scrollIntoView();
  };
  const win = doc.defaultView;
  win.addEventListener('hashchange', go);
  doc.addEventListener('pd-reveal', (e) => reveal(e.target));
  // Before the browser follows the link; not for one opened in another window, or that a popover answered.
  doc.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
    const el = a && !e.defaultPrevented && !e.ctrlKey && !e.metaKey && !e.shiftKey ? named(a.getAttribute('href')) : null;
    if (el) reveal(el);
  });
  go();
}

export const TABS_SCRIPT = `(${wireTabSync})(document, () => window.localStorage);
`;
if (/<\/script|<!--/i.test(TABS_SCRIPT)) throw new Error('the tabs script would close its <script> element');

export const TABS_STYLE = `<style>
.bp-tabs__panel[hidden], .bp-code-tabs__panel[hidden] { display: none; }
.bp-tabs__tab:focus-visible, .bp-code-tabs__tab:focus-visible, .bp-tabs__panel:focus-visible, .bp-code-tabs__panel:focus-visible { outline: 2px solid var(--pd-accent, currentColor); outline-offset: 2px; }
@media print {
.bp-tabs__panel[hidden], .bp-code-tabs__panel[hidden] { display: block !important; }
.bp-tabs__panel[data-pd-tab]::before, .bp-code-tabs__panel[data-pd-tab]::before { content: attr(data-pd-tab); display: block; margin: 0 0 .25rem; font-weight: 700; break-after: avoid; }
}
</style>`;
