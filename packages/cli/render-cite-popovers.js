// SPDX-License-Identifier: Apache-2.0
// render --cite --format html: each entry of the References section --cite adds gets its id, so a [1] or (Knuth 1984)
// marker's link lands on it. With --standalone each marker is also described by a role="tooltip" popover holding its
// entry as the bibliography renders it, links kept, written into the page hidden at build time; one fixed script
// shows it beside the marker on hover, keyboard focus or a tap, kept inside the viewport, and Escape, moving away or a
// tap elsewhere closes it, a second tap following the link. The script holds no doc text and fetches nothing, the
// bibliography stays for print, scripts off and screen readers, and print hides the popovers. --no-cite-popovers
// leaves the markers as plain links.

// Kept on the copies of the entry blocks: a spread keeps it, JSON and the emitters ignore it.
const ENTRY = Symbol('cite entry');
const ATTR = 'data-pd-cite-entry';
const escAttr = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** `doc` with its last `count` blocks (citeDoc's entries) marked for the renderer, and their ids in order. */
export function markEntries(doc, count) {
  const blocks = Array.isArray(doc) ? doc : doc.blocks;
  const tail = blocks.slice(blocks.length - count);
  const marked = [...blocks.slice(0, blocks.length - count), ...tail.map((b, i) => ({ ...b, [ENTRY]: i + 1 }))];
  return { doc: Array.isArray(doc) ? marked : { ...doc, blocks: marked }, ids: tail.map((b) => b.id) };
}

/** The renderer's blockAttributes for a marked doc: each entry's <p> carries its number. */
export const entryAttributes = (block) => (block[ENTRY] ? { [ATTR]: block[ENTRY] } : null);

/**
 * The rendered body with each marked entry given its id; with `popovers`, each link to an entry also described by
 * a hidden tooltip copy of it, the copies at the end. `count` is how many markers were described.
 */
export function linkEntries(html, ids, { popovers = false } = {}) {
  const inner = new Map();
  let out = html.replace(new RegExp(`<p ${ATTR}="(\\d+)">([\\s\\S]*?)</p>`, 'g'), (tag, n, body) => {
    const id = ids[Number(n) - 1];
    if (typeof id !== 'string') return `<p>${body}</p>`;
    inner.set(id, { n, body });
    return `<p id="${escAttr(id)}">${body}</p>`;
  });
  if (!popovers) return { html: out, count: 0 };
  let count = 0;
  const used = new Set();
  out = out.replace(/<a href="#([^"<>]+)">/g, (tag, id) => {
    const entry = inner.get(id);
    if (!entry) return tag;
    count += 1;
    used.add(entry);
    return `<a class="pd-cite-ref" href="#${id}" aria-describedby="pd-cite-tip-${entry.n}">`;
  });
  if (count === 0) return { html: out, count };
  // A copy's own ids would repeat the entry's; its links stay links.
  const tips = [...used].map(({ n, body }) => `<div id="pd-cite-tip-${n}" class="pd-cite-tip" role="tooltip" hidden>${body.replace(/(<[a-z][^<>]*?) id="[^"]*"/gi, '$1')}</div>`);
  return { html: `${out}<div class="pd-cite-tips">${tips.join('')}</div>`, count };
}

// Runs in the page: the marker's own popover follows the marker a pointer is over or focus is on.
function wireCites() {
  const root = document.documentElement;
  let current = null;
  let tip = null;
  let timer = 0;
  let touch = false;
  let tappedOpen = false;
  const refOf = (node) => (node && node.closest ? node.closest('a.pd-cite-ref') : null);
  const inTip = (node) => Boolean(tip && node && tip.contains(node));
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
    tip = null;
  };
  const show = (ref) => {
    clearTimeout(timer);
    if (current === ref) return;
    const next = document.getElementById(ref.getAttribute('aria-describedby'));
    hide();
    if (!next) return;
    current = ref;
    tip = next;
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
    else if (inTip(e.target)) clearTimeout(timer);
  });
  document.addEventListener('pointerout', (e) => {
    if (current && e.pointerType !== 'touch' && (refOf(e.target) === current || inTip(e.target))) leave();
  });
  document.addEventListener('focusin', (e) => {
    const ref = refOf(e.target);
    if (ref) show(ref);
    else if (!inTip(e.target)) hide();
  });
  document.addEventListener('focusout', (e) => {
    if (refOf(e.target) === current && !inTip(e.relatedTarget)) hide();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current) hide();
  });
  document.addEventListener('pointerdown', (e) => {
    touch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const ref = refOf(e.target);
    tappedOpen = Boolean(ref) && ref === current;
    if (current && !ref && !inTip(e.target)) hide();
  });
  // A first tap on a marker opens its reference; a second follows the link to the bibliography.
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

export const CITE_SCRIPT = `(${wireCites})();
`;
if (/<\/script|<!--/i.test(CITE_SCRIPT)) throw new Error('the citation popover script would close its <script> element');

export const CITE_STYLE = `<style>
a.pd-cite-ref:focus-visible { outline: 2px solid var(--pd-accent, currentColor); outline-offset: 2px; }
.pd-cite-tip { position: fixed; z-index: 30; box-sizing: border-box; max-width: min(28rem, calc(100vw - 16px)); max-height: 50vh; overflow: auto; padding: .5rem .75rem; border: 1px solid var(--pd-accent, currentColor); border-radius: 6px; background: var(--pd-bg, Canvas); color: var(--pd-ink, CanvasText); box-shadow: 0 4px 16px rgb(0 0 0 / .2); font-size: .9em; line-height: 1.45; }
.pd-cite-tip[hidden] { display: none; }
@media print { .pd-cite-tip { display: none !important; } }
</style>`;
