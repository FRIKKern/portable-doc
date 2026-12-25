// SPDX-License-Identifier: Apache-2.0
// The sign a Word file's w:sym means: its font is one whose characters are pictures (Symbol, Wingdings), so its
// number says nothing without the font. Only signs known for sure are named; the import says so of the rest.

const table = (s) => new Map(s.trim().split(/\s+/).map((x) => [parseInt(x.slice(0, 2), 16), x.slice(2)]));

const FONTS = new Map([
  ['symbol', table(`
    22∀ 24∃ 2D− 41Α 42Β 43Χ 44Δ 45Ε 46Φ 47Γ 48Η 49Ι 4Aϑ 4BΚ 4CΛ 4DΜ 4EΝ 4FΟ 50Π 51Θ 52Ρ 53Σ 54Τ 55Υ 56ς 57Ω 58Ξ 59Ψ 5AΖ
    61α 62β 63χ 64δ 65ε 66φ 67γ 68η 69ι 6Aϕ 6Bκ 6Cλ 6Dμ 6Eν 6Fο 70π 71θ 72ρ 73σ 74τ 75υ 76ϖ 77ω 78ξ 79ψ 7Aζ
    A2′ A3≤ A5∞ AB↔ AC← AD↑ AE→ AF↓ B0° B1± B2″ B3≥ B4× B6∂ B7• B8÷ B9≠ BA≡ BB≈ C6∅ C7∩ C8∪ CE∈ CF∉ D1∇ D6√ D7⋅ DB⇔ DE⇒ E5∑ F2∫`)],
  ['wingdings', table('6C● 6E■ 6F☐ A7▪ A8☐ DF← E0→ E1↑ E2↓ FB✗ FC✓ FD☒ FE☑')],
  ['wingdings 2', table('4F✗ 50✓ 51☒ 52☑ 53☒ 54☒ A3☐')],
]);

/** The character for `char` (a hex number, often in the F000 private range) of `font`, or null when it is not known. */
export function symbolSign(font, char) {
  if (!/^[0-9a-f]{1,6}$/i.test(char ?? '')) return null;
  const code = parseInt(char, 16);
  const signs = FONTS.get((font ?? '').trim().toLowerCase());
  if (signs) return code < 0x100 || (code >= 0xf000 && code <= 0xf0ff) ? signs.get(code & 0xff) ?? null : null;
  // Another picture font (Webdings, Wingdings 3) names nothing; an ordinary font's own number is its character.
  if (/dings|symbol/i.test(font ?? '') || code < 0x20 || (code >= 0xd800 && code <= 0xf8ff) || code > 0xeffff) return null;
  return String.fromCodePoint(code);
}
