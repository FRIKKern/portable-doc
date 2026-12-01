// Printing the playground prints only the rendered doc, whichever output tab is open: the page's
// style carries one @media print block that hides the header, toolbar, editor column and tab bar,
// and shows the Render panel over its hidden attribute.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { style } from './playground/page.mjs';
import { PRINT_CSS } from './playground/print.mjs';

test('PRINT_CSS is one @media print block that hides the editor and tab bar and shows the Render panel', () => {
  assert.equal(PRINT_CSS.match(/@media\b/g)?.length, 1, 'one @media block');
  assert.match(PRINT_CSS, /^\s*@media print \{[\s\S]*\}\s*$/, 'the block is all of it');
  const hidden = PRINT_CSS.match(/([^{}]*)\{\s*display: none !important;/)[1];
  for (const selector of ['body > header', '.pg-bar', '.pg-link', '.pg-paste', '.pg-column', '.pg-tabbar', '[role=tabpanel]:not(#pg-panel-render)']) {
    assert.ok(hidden.split(',').map((s) => s.trim()).includes(selector), `hides ${selector}`);
  }
  assert.match(PRINT_CSS, /#pg-panel-render \{ display: block !important;[^}]*max-height: none;[^}]*overflow: visible;/);
  assert.ok(style.includes(PRINT_CSS), "the playground page's style carries it");
  assert.ok(style.indexOf(PRINT_CSS) < style.indexOf('</style>'), 'inside the style element');
});

const windows = [];
after(() => windows.forEach((window) => window.close()));

// The page's head and the markup the playground draws, with the print rules applied as screen rules
// (jsdom matches only screen media), the Source tab open and the Render panel hidden.
function printed() {
  const asScreen = style.replace('@media print {', '@media screen {');
  const { window } = new JSDOM(`<!doctype html><html><head>${asScreen}</head><body>
    <header><a href="index.html">PortableDoc</a></header>
    <main><h1>Playground</h1><p class="lede">Write a doc.</p><div id="playground">
      <div class="pg-bar" role="toolbar"><button type="button">Format</button></div>
      <input class="pg-link" readonly value="#doc">
      <section class="pg-paste"><textarea class="pg-markdown"></textarea></section>
      <div class="pg-grid">
        <div class="pg-column"><section class="pg-pane"><textarea class="pg-editor"></textarea></section><section class="pg-pane pg-checks"></section></div>
        <section class="pg-pane" aria-label="Output">
          <div class="pg-tabbar"><div class="pg-tabs" role="tablist"><button role="tab" aria-selected="false">Render</button><button role="tab" aria-selected="true">HTML</button></div></div>
          <div class="pg-render" role="tabpanel" id="pg-panel-render" hidden><div class="bp-paper-surface"><p>The doc</p></div></div>
          <div class="pg-source" role="tabpanel" id="pg-panel-html"><pre>&lt;p&gt;The doc&lt;/p&gt;</pre></div>
        </section>
      </div>
    </div></main></body></html>`);
  windows.push(window);
  return { window, $: (selector) => window.document.querySelector(selector) };
}

test('printed, the page hides the editor, toolbar and tab bar and shows the Render panel while it carries hidden', () => {
  const { window, $ } = printed();
  const display = (selector) => window.getComputedStyle($(selector)).display;
  for (const selector of ['body > header', '.pg-bar', '.pg-link', '.pg-paste', '.pg-column', '.pg-tabbar', '#pg-panel-html']) {
    assert.equal(display(selector), 'none', `${selector} is left out`);
  }
  assert.ok($('#pg-panel-render').hidden, 'the Render panel still carries hidden');
  assert.equal(display('#pg-panel-render'), 'block', 'and prints');
});

test('on screen nothing changes: only the print block names the Render panel, and the editor and tab bar show', () => {
  assert.ok(!style.replace(PRINT_CSS, '').includes('#pg-panel-render'));
  const { window } = new JSDOM(`<!doctype html><html><head>${style}</head><body><div class="pg-column"></div><div class="pg-tabbar"></div></body></html>`);
  windows.push(window);
  for (const selector of ['.pg-column', '.pg-tabbar']) assert.notEqual(window.getComputedStyle(window.document.querySelector(selector)).display, 'none', selector);
});
