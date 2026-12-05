// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --collapsible <level> (or meta.collapsible): each section at that heading level,
// from its heading up to the next heading at the same level or above, becomes a <details> whose <summary> holds the
// heading with its id, closed unless --open. The folds are plain HTML, so they open and close with scripts off. One
// fixed script, holding no doc text, adds Expand all and Collapse all buttons above the first section, and opens the
// sections around a heading the address's #anchor or a clicked #link points at. Print opens every section.

/** The level to fold at: the --collapsible value when given, else meta.collapsible when it is a whole number 1 to 6, else null. */
export function foldLevel(doc, given) {
  if (given !== undefined) return given;
  const asked = Array.isArray(doc) ? undefined : doc?.meta?.collapsible;
  return Number.isInteger(asked) && asked >= 1 && asked <= 6 ? asked : null;
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

/**
 * The rendered body `html` (one `<div class="bp-paper-surface">` around the blocks) with each section at heading
 * `level` wrapped in `<details class="pd-fold">`, its heading inside the `<summary>`. Only headings directly in the
 * surface count, so headings inside a widget never fold, and a deeper heading stays inside its section. Gives
 * { html, count }; with no heading at that level, or markup the walk cannot follow, the html comes back as it was.
 */
export function foldSections(html, level, open = false) {
  const heads = [];
  let depth = 0;
  let close = -1;
  for (const m of html.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9-]*)[^>]*?(\/?)>/g)) {
    const name = m[2].toLowerCase();
    if (m[1]) {
      depth -= 1;
      if (depth < 0) return { html, count: 0 };
      if (depth === 0) close = m.index;
    } else {
      if (depth === 1 && /^h[1-6]$/.test(name)) {
        const shut = html.indexOf(`</${name}>`, m.index);
        if (shut < 0) return { html, count: 0 };
        heads.push({ rank: Number(name[1]), at: m.index, after: shut + name.length + 3 });
      }
      if (!m[3] && !VOID.has(name)) depth += 1;
    }
  }
  if (depth !== 0 || close < 0) return { html, count: 0 };
  const folds = [];
  for (let i = 0; i < heads.length; i += 1) {
    if (heads[i].rank !== level) continue;
    let end = close;
    for (let k = i + 1; k < heads.length; k += 1) {
      if (heads[k].rank <= level) {
        end = heads[k].at;
        break;
      }
    }
    folds.push({ ...heads[i], end });
  }
  let out = '';
  let from = 0;
  for (const f of folds) {
    out += `${html.slice(from, f.at)}<details class="pd-fold"${open ? ' open' : ''}><summary>${html.slice(f.at, f.after)}</summary>${html.slice(f.after, f.end)}</details>`;
    from = f.end;
  }
  return { html: out + html.slice(from), count: folds.length };
}

/**
 * Runs in the page (and in tests on a fake page): adds Expand all and Collapse all above the first fold, opens the
 * folds around the element an #anchor names (on load, on a hash change, and on a click on a #link, before the browser
 * scrolls), and opens every fold for print, closing again afterwards the ones that were closed.
 */
export function wireFolds(doc, win) {
  const folds = Array.from(doc.querySelectorAll('details.pd-fold'));
  if (!folds.length) return;
  const idOf = (hash) => {
    try {
      return decodeURIComponent(hash.slice(1));
    } catch {
      return hash.slice(1);
    }
  };
  const reveal = (hash) => {
    const el = hash.length > 1 ? doc.getElementById(idOf(hash)) : null;
    for (let p = el; p; p = p.parentElement) if (p.tagName === 'DETAILS') p.open = true;
    return el;
  };
  const go = () => {
    const el = reveal(win.location.hash);
    if (el && el.scrollIntoView) el.scrollIntoView();
  };
  win.addEventListener('hashchange', go);
  doc.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (a) reveal(a.getAttribute('href'));
  });
  const bar = doc.createElement('p');
  bar.className = 'pd-fold-tools';
  const button = (label, open) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', () => folds.forEach((d) => { d.open = open; }));
    return b;
  };
  bar.append(button('Expand all', true), ' ', button('Collapse all', false));
  folds[0].parentNode.insertBefore(bar, folds[0]);
  let shut = [];
  win.addEventListener('beforeprint', () => {
    shut = folds.filter((d) => !d.open);
    shut.forEach((d) => { d.open = true; });
  });
  win.addEventListener('afterprint', () => {
    shut.forEach((d) => { d.open = false; });
    shut = [];
  });
  go();
}

export const FOLD_SCRIPT = `(${wireFolds})(document, window);
`;
if (/<\/script|<!--/i.test(FOLD_SCRIPT)) throw new Error('the collapsible sections script would close its <script> element');

// ::details-content has its own rule: a browser that does not know it drops that rule only.
export const FOLD_STYLE = `<style>
.pd-fold-tools { margin: 0 0 .5rem; font-size: .875rem; }
.pd-fold-tools button { padding: .25rem .625rem; font: inherit; color: inherit; background: none; border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); border-radius: .375rem; cursor: pointer; }
.pd-fold > summary { cursor: pointer; }
.pd-fold > summary > :is(h1, h2, h3, h4, h5, h6) { display: inline; }
.pd-fold-tools button:focus-visible, .pd-fold > summary:focus-visible { outline: 2px solid var(--pd-accent, currentColor); outline-offset: 2px; }
@media print { .pd-fold-tools { display: none !important; } .pd-fold > summary { list-style: none; } .pd-fold > summary::-webkit-details-marker { display: none; } }
@media print { .pd-fold::details-content { content-visibility: visible; display: block; } }
</style>`;
