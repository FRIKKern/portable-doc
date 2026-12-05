// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone --notes sidenotes (or meta.notes "sidenotes"): after each paragraph holding [n]
// footnote markers, each of its notes is written again in an <aside role="note"> numbered like its marker. CSS alone
// places them: on screens wider than 72em each aside sits in the right margin beside its paragraph, a later one pushed
// below an earlier one it would overlap, and the notes list hides when every note has an aside; on narrower screens
// and in print the asides hide and the list at the end shows. No script; markers keep linking to the list.

// The renderer's notes list (the first footnote block) and its rows.
const LIST = /<ol class="bp-footnote">[\s\S]*?<\/ol>/;
const ROW = /<li(?: id="[^"]*")? class="bp-footnote__note">([\s\S]*?)<\/li>/g;
const PARAGRAPH = /<p(\s[^>]*)?>([\s\S]*?)<\/p>/g;
// Elements whose text holds no marker: links (no link in a link), code, and what is not prose.
const NO_MARKER = /^<(\/?)(a|code|pre|kbd|samp|svg|math|script|style|button|textarea)\b[^>]*?(\/?)>$/i;

/** --notes, else the doc's meta.notes: 'sidenotes' or 'end'. */
export function notesMode(doc, flag) {
  if (flag !== undefined) return flag;
  const meta = doc !== null && typeof doc === 'object' && !Array.isArray(doc) ? doc.meta : undefined;
  return meta !== null && typeof meta === 'object' && meta.notes === 'sidenotes' ? 'sidenotes' : 'end';
}

// The note numbers a paragraph's text marks, first marker first, each once.
function markersIn(inner, total) {
  const found = [];
  let shut = 0;
  inner.split(/(<[^>]*>)/).forEach((t, i) => {
    if (i % 2 === 1) {
      const m = NO_MARKER.exec(t);
      if (m && !m[3]) shut = Math.max(0, shut + (m[1] ? -1 : 1));
      return;
    }
    if (shut) return;
    for (const [, d] of t.matchAll(/\[(\d{1,6})\]/g)) {
      const n = Number(d);
      if (n >= 1 && n <= total && !found.includes(n)) found.push(n);
    }
  });
  return found;
}

/** The rendered body with an aside after each paragraph holding a listed marker, and how many asides were written. */
export function addSidenotes(html) {
  const list = LIST.exec(html);
  if (!list) return { html, count: 0 };
  // A note's copy carries no ids, so the list keeps the only ones.
  const notes = [...list[0].matchAll(ROW)].map((m) => m[1].replace(/\sid="[^"]*"/g, ''));
  const placed = new Set();
  let count = 0;
  const mark = (part) =>
    part.replace(PARAGRAPH, (whole, attrs = '', inner) => {
      const ns = markersIn(inner, notes.length);
      if (ns.length === 0) return whole;
      count += ns.length;
      for (const n of ns) placed.add(n);
      const asides = ns.map((n) => `<aside class="pd-sidenote" role="note"><span class="pd-sidenote__n">${n}</span> ${notes[n - 1]}</aside>`);
      return `<p${attrs} data-pd-sidenoted>${inner}</p>${asides.join('')}`;
    });
  const before = mark(html.slice(0, list.index));
  const after = mark(html.slice(list.index + list[0].length));
  if (count === 0) return { html, count };
  // With every note beside its paragraph, wide screens need no list; one not marked in a paragraph keeps it.
  const all = placed.size === notes.length;
  const listed = all ? list[0].replace('<ol class="bp-footnote">', '<ol class="bp-footnote" data-pd-sidenoted>') : list[0];
  return { html: `${before}${listed}${after}`, count };
}

export const SIDENOTE_STYLE = `<style>
.pd-sidenote { display: none; }
@media screen and (min-width: 72em) {
  p[data-pd-sidenoted] { float: left; width: 100%; box-sizing: border-box; }
  .pd-sidenote { display: block; float: right; clear: right; box-sizing: border-box; width: 10rem; margin: 0 -11.5rem .75rem 0; font-size: .8em; line-height: 1.4; color: color-mix(in srgb, currentColor 75%, transparent); }
  .pd-sidenote + :not(.pd-sidenote) { clear: left; }
  .pd-sidenote__n { font-weight: 600; }
  ol.bp-footnote[data-pd-sidenoted] { display: none; }
}
@media print { .pd-sidenote { display: none !important; } }
</style>`;
