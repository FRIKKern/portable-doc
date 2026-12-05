// SPDX-License-Identifier: Apache-2.0
// A link to #setup on a long page lands on the Setup heading, but on a wide screen it may sit mid-screen with
// nothing showing which part was meant. Every standalone page (render --standalone, the LSP preview, MCP and
// report pages) marks the :target heading or block and the block right after it: a background that fades out
// over about 2 s and a left rule that stays while the anchor is current. Reduced motion keeps the rule, no fade.
// Headings keep clear of a sticky header (contents sidebar, breadcrumbs) with scroll-margin-top. CSS only, no
// script; screen only, so print shows nothing extra. The colours are the theme's --pd-target-bg and --pd-accent
// (page-theme.js, contrast-checked), with system colours where no theme sheet is on the page.

export const TARGET_STYLE = `@media screen {
  main :is(h1, h2, h3, h4, h5, h6), main :target { scroll-margin-top: 4rem; }
  main :target, main :target + p {
    border-left: 3px solid var(--pd-accent, CanvasText);
    padding-left: 0.75rem; margin-left: -0.95rem;
    animation: pd-target-fade 2s ease-out both;
  }
  @keyframes pd-target-fade {
    from { background-color: var(--pd-target-bg, color-mix(in srgb, Highlight 20%, Canvas)); }
    to { background-color: transparent; }
  }
}
@media screen and (prefers-reduced-motion: reduce) {
  main :target, main :target + p { animation: none; }
}`;
