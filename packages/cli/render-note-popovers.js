// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: each [n] marker in the text whose note is in the rendered notes list becomes a
// link to that note (its <li>, given an id when it has none), described by one empty role="tooltip" popover. On
// hover, keyboard focus or a tap, one fixed script copies the note from the list into the popover beside the marker,
// kept inside the viewport; Escape, moving away or a tap elsewhere closes it, and a second tap follows the link. The
// script holds no doc text, the list stays where it is for print, scripts off and screen readers, and print hides the
// popover. --no-note-popovers leaves the page as it was.

// The renderer's notes list (the first footnote block) and its rows; a note's own id is fn-<id>, escaped.
const LIST = /<ol class="bp-footnote">[\s\S]*?<\/ol>/;
const ROW = /<li( id="([^"]*)")? class="bp-footnote__note">/g;
// Elements whose text holds no marker: links (no link in a link), code, and what is not prose.
const NO_MARKER = /^<(\/?)(a|code|pre|kbd|samp|svg|math|script|style|button|textarea)\b[^>]*?(\/?)>$/i;
const TIP = '<div id="pd-note-tip" class="pd-note-tip" role="tooltip" hidden></div>';

/** The rendered body with each [n] marker linked to note n of the notes list, and how many markers were linked. */
export function markNotes(html) {
  const list = LIST.exec(html);
  if (!list) return { html, count: 0 };
  const taken = new Set([...list[0].matchAll(ROW)].map((m) => m[2]).filter(Boolean));
  const ids = [];
  const rows = list[0].replace(ROW, (tag, attr, id) => {
    const k = ids.length + 1;
    const own = id ?? (taken.has(`fn-${k}`) ? `pd-fn-${k}` : `fn-${k}`);
    ids.push(own);
    return id === undefined ? `<li id="${own}" class="bp-footnote__note">` : tag;
  });
  let count = 0;
  let shut = 0;
  const marks = (part) =>
    part
      .split(/(<[^>]*>)/)
      .map((t, i) => {
        if (i % 2 === 1) {
          const m = NO_MARKER.exec(t);
          if (m && !m[3]) shut = Math.max(0, shut + (m[1] ? -1 : 1));
          return t;
        }
        if (shut) return t;
        return t.replace(/\[(\d{1,6})\]/g, (marker, d) => {
          const id = ids[Number(d) - 1];
          if (id === undefined) return marker;
          count += 1;
          return `<a class="pd-note-ref" href="#${id}" aria-describedby="pd-note-tip">${marker}</a>`;
        });
      })
      .join('');
  const before = marks(html.slice(0, list.index));
  const after = marks(html.slice(list.index + list[0].length));
  if (count === 0) return { html, count };
  return { html: `${before}${rows}${after}${TIP}`, count };
}

// Runs in the page: the popover follows the marker a pointer is over or focus is on.
function wireNotes() {
  const tip = document.getElementById('pd-note-tip');
  if (!tip) return;
  const root = document.documentElement;
  let current = null;
  let timer = 0;
  let touch = false;
  let tappedOpen = false;
  const refOf = (node) => (node && node.closest ? node.closest('a.pd-note-ref') : null);
  const place = () => {
    const r = current.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    tip.style.left = `${Math.max(8, Math.min(r.left, root.clientWidth - w - 8))}px`;
    const below = r.bottom + 4;
    tip.style.top = `${below + h <= root.clientHeight - 8 || r.top - 4 - h < 8 ? below : r.top - 4 - h}px`;
  };
  const hide = () => {
    clearTimeout(timer);
    if (!current) return;
    current = null;
    tip.hidden = true;
    tip.textContent = '';
  };
  const show = (ref) => {
    clearTimeout(timer);
    if (current === ref) return;
    const note = document.getElementById(ref.getAttribute('href').slice(1));
    if (!note) return hide();
    const copy = note.cloneNode(true);
    for (const el of copy.querySelectorAll('[id]')) el.removeAttribute('id');
    tip.textContent = '';
    while (copy.firstChild) tip.append(copy.firstChild);
    current = ref;
    tip.hidden = false;
    place();
  };
  // A pointer may cross the small gap into the popover, so leaving closes it a moment later.
  const leave = () => {
    clearTimeout(timer);
    timer = setTimeout(() => current !== document.activeElement && hide(), 150);
  };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const ref = refOf(e.target);
    if (ref) show(ref);
    else if (current && tip.contains(e.target)) clearTimeout(timer);
  });
  document.addEventListener('pointerout', (e) => {
    if (current && e.pointerType !== 'touch' && (refOf(e.target) === current || tip.contains(e.target))) leave();
  });
  document.addEventListener('focusin', (e) => {
    const ref = refOf(e.target);
    if (ref) show(ref);
    else hide();
  });
  document.addEventListener('focusout', (e) => {
    if (refOf(e.target) === current && !tip.contains(e.relatedTarget)) hide();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current) hide();
  });
  document.addEventListener('pointerdown', (e) => {
    touch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const ref = refOf(e.target);
    tappedOpen = Boolean(ref) && ref === current;
    if (current && !ref && !tip.contains(e.target)) hide();
  });
  // A first tap on a marker opens its note; a second follows the link to the list.
  document.addEventListener('click', (e) => {
    const ref = refOf(e.target);
    if (!ref || !touch || tappedOpen) return;
    e.preventDefault();
    show(ref);
  });
  const follow = () => current && place();
  addEventListener('scroll', follow, { passive: true });
  addEventListener('resize', follow);
}

export const NOTE_SCRIPT = `(${wireNotes})();
`;
if (/<\/script|<!--/i.test(NOTE_SCRIPT)) throw new Error('the note popover script would close its <script> element');

export const NOTE_STYLE = `<style>
a.pd-note-ref { text-decoration: none; border-radius: 3px; padding: 0 .1em; }
a.pd-note-ref:hover, a.pd-note-ref:focus-visible { text-decoration: underline; }
a.pd-note-ref:focus-visible { outline: 2px solid var(--pd-accent, currentColor); outline-offset: 2px; }
.pd-note-tip { position: fixed; z-index: 30; box-sizing: border-box; max-width: min(24rem, calc(100vw - 16px)); max-height: 50vh; overflow: auto; padding: .5rem .75rem; border: 1px solid var(--pd-accent, currentColor); border-radius: 6px; background: var(--pd-bg, Canvas); color: var(--pd-ink, CanvasText); box-shadow: 0 4px 16px rgb(0 0 0 / .2); font-size: .9em; line-height: 1.45; }
.pd-note-tip[hidden] { display: none; }
@media print { .pd-note-tip { display: none !important; } a.pd-note-ref { text-decoration: none; } }
</style>`;
