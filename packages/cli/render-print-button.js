// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: a "Print or save as PDF" button at the top of the page (--no-print-button
// leaves it out). A click opens the browser's print dialog, so the page's own print rules (and --print's cover,
// page breaks and page numbers) apply. The bar is hidden until the script shows it, so with scripts off there is
// no button that does nothing, and it is hidden in print. Nothing is stored or sent.

// A printer, drawn inline so the page loads nothing; aria-hidden, the button's words are its name.
const ICON = '<svg aria-hidden="true" focusable="false" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>';

export const PRINT_BUTTON = `<div class="pd-print-bar" id="pd-print" hidden><button type="button">${ICON} Print or save as PDF</button></div>`;

// One fixed line, joined to the page's theme script so the policy still allows one script by its hash. It holds no
// doc text, and on a page without the bar it does nothing.
export const PRINT_SCRIPT = "addEventListener('DOMContentLoaded', () => { const bar = document.getElementById('pd-print'); if (bar && bar.querySelector('button')) { bar.querySelector('button').addEventListener('click', () => window.print()); bar.hidden = false; } });\n";

export const PRINT_BUTTON_STYLE = `.pd-print-bar { max-width: 48rem; margin: 0 auto 1rem; display: flex; justify-content: flex-end; }
.pd-print-bar[hidden] { display: none; }
.pd-print-bar button { display: inline-flex; align-items: center; gap: 0.4em; font: inherit; font-size: 0.875rem; color: inherit; background: none; border: 1px solid color-mix(in srgb, CanvasText 30%, transparent); border-radius: 0.375rem; padding: 0.3em 0.7em; cursor: pointer; }
.pd-print-bar button:focus-visible { outline: 2px solid var(--pd-accent, currentColor); outline-offset: 2px; }
@media print { .pd-print-bar { display: none !important; } }`;
