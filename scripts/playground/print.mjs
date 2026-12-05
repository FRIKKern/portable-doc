// The playground's print rules: printing the page (or saving it as PDF) gives the doc as rendered,
// full width. The site header, toolbar, share link, Markdown box, editor column (JSON, Check,
// Outline, Links), tab bar, the other tabs and Compare outputs are left out, and the Render panel prints even while
// another tab is open: it shows over its hidden attribute. The screen is unchanged.
export const PRINT_CSS = `
  @media print {
    body > header, main > h1, main > .lede, .pg-bar, .pg-link, .pg-paste, .pg-column, .pg-tabbar, .pg-compare-pane, [role=tabpanel]:not(#pg-panel-render) { display: none !important; }
    html > body > main { width: 100%; margin: 0; padding: 0; }
    .pg-grid { display: block; }
    #pg-panel-render { display: block !important; border: none; border-radius: 0; max-height: none; overflow: visible; }
  }
`;
