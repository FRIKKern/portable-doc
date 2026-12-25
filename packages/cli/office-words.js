// SPDX-License-Identifier: Apache-2.0
// What the Word and OpenDocument imports read alike: raised and lowered signs as plain characters, the styles
// that hold a quote, and lines that start with a checkbox as a checklist.

const SIGNS = {
  sup: { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ' },
  sub: { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '−': '₋', '=': '₌', '(': '₍', ')': '₎' },
};

/** `text` in raised (`sup`) or lowered (`sub`) characters, or null when one of them has none. */
export function raisedChars(text, how) {
  let out = '';
  for (const c of text) {
    if (!Object.hasOwn(SIGNS[how], c)) return null;
    out += SIGNS[how][c];
  }
  return out;
}

/** A text piece's words where no mark can be set (a title, code, a note's plain text): 10⁵, but 1st as it is. */
export const plainWords = (piece) => (piece.raised ? raisedChars(piece.text, piece.raised) : null) ?? piece.text;

/** Paragraph styles that hold a quote, by the names Word, LibreOffice, Pandoc and our own exports give them. */
export const QUOTE_STYLE = /^(?:(?:intense[\s_]*)?quote|quotations?|block[\s_]*(?:text|quotations?))$/i;

const BOX = /[☐☑☒]/;

/** A line that starts with a checkbox and has words after it as { checked, pieces } without the box, else null; so is one with more boxes in it. */
export function boxed(pieces) {
  let at = pieces.findIndex((p) => p.ref || p.text.trim());
  const m = at < 0 || pieces[at].ref ? null : /^\s*([☐☑☒])/.exec(pieces[at].text);
  if (!m) return null;
  const rest = pieces.slice(at);
  rest[0] = { ...rest[0], text: rest[0].text.slice(m[0].length) };
  if (rest.some((p) => !p.ref && BOX.test(p.text))) return null;
  at = rest.findIndex((p) => p.ref || p.text.trim());
  if (at < 0) return null;
  const words = rest.slice(at);
  if (!words[0].ref) words[0] = { ...words[0], text: words[0].text.trimStart() };
  return { checked: m[1] !== '☐', pieces: words };
}

/** Whether a bullet is a checkbox, and which: { checked } or null. */
export const boxBullet = (char) => (/^[☐☑☒]$/.test(char ?? '') ? { checked: char !== '☐' } : null);

/** Make each list in `checks` (list -> [{ item, checked, content }]) a checklist when every item of it has a box; one with numbers, or with an item without a box, stays as it is. */
export function makeChecklists(checks) {
  for (const [list, got] of checks) {
    if (list.ordered || got.length !== list.items.length) continue;
    list.task = true;
    for (const { item, checked, content } of got) Object.assign(item, { checked, content });
  }
}
