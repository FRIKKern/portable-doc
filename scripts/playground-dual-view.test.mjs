// Compare outputs: two of the playground's formats side by side, each as the single output view shows
// it, both following edits after the editor's pause, the pair kept per browser (a refusing store falls
// back to HTML and Markdown), and the two sides stacked below STACK_BELOW.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { TEXT_FORMATS } from '../packages/cli/text-formats.js';
import { bundlePlayground } from './playground/build.mjs';
import { COMPARE_KEY, compareFormatsOf, DEFAULT_PAIR, DUAL_CSS, knownPair, outputOf, STACK_BELOW, storedPair, storePair } from './playground/dual-view.js';
import { emailHtmlOf, flavoredMarkdownOf, outputsOf, textTabsOf } from './playground/outputs.js';
import { PRINT_CSS } from './playground/print.mjs';

// Synthetic.
const doc = {
  title: 'Harbour guide',
  blocks: [
    { type: 'heading', level: 2, text: 'Tides & times' },
    { type: 'paragraph', text: 'Boats wait for the *high* tide.' },
    { type: 'code', lang: 'sh', value: 'make tide' },
  ],
};
const view = { ...outputsOf(doc), html: '<h2>Tides &amp; times</h2>', doc, stale: false };

const memory = () => {
  const kept = new Map();
  return { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => void kept.set(key, String(value)), removeItem: (key) => void kept.delete(key) };
};

test('either side picks HTML or any text tab of the formats table', () => {
  const formats = compareFormatsOf();
  assert.deepEqual(formats, [['html', 'HTML'], ...textTabsOf()]);
  assert.equal(new Set(formats.map(([id]) => id)).size, formats.length, 'no format twice');
  for (const row of TEXT_FORMATS) assert.ok(formats.some(([id]) => id === row.name), row.name);
});

test('each side shows what the single output view shows for the same doc', () => {
  assert.equal(outputOf('html', view), view.html);
  assert.equal(outputOf('markdown', view), view.markdown);
  assert.equal(outputOf('text', view), view.text);
  assert.equal(outputOf('email', view), emailHtmlOf(doc));
  for (const row of TEXT_FORMATS.filter((r) => !['email', 'markdown', 'text'].includes(r.name))) assert.equal(outputOf(row.name, view), row.write(doc), row.name);
  assert.equal(outputOf('markdown', view, { flavor: 'mkdocs' }), flavoredMarkdownOf(doc, 'mkdocs'), "the page's Markdown flavour");
  const out = { blocks: [{ type: 'paragraph', text: 'cited' }] };
  assert.equal(outputOf('latex', { ...view, out }), TEXT_FORMATS.find((r) => r.name === 'latex').write(out), 'the doc with its citations when there is one');
  assert.equal(outputOf('latex', { html: '' }), '', 'no doc yet: nothing');
});

test('the pair is kept per browser, and a refusing or stale store falls back to HTML and Markdown', () => {
  assert.deepEqual(DEFAULT_PAIR, ['html', 'markdown']);
  const store = memory();
  assert.deepEqual(storedPair(store), DEFAULT_PAIR, 'first visit');
  storePair(store, ['email', 'text']);
  assert.deepEqual(storedPair(store), ['email', 'text'], 'the next visit');
  assert.deepEqual(storedPair(null), DEFAULT_PAIR);
  assert.deepEqual(storedPair({ getItem() { throw new Error('SecurityError'); } }), DEFAULT_PAIR, 'a throwing store');
  assert.deepEqual(storedPair({ getItem: () => '{not json' }), DEFAULT_PAIR, 'an unreadable value');
  assert.deepEqual(storedPair({ getItem: () => '["html","gone"]' }), DEFAULT_PAIR, 'a format no longer known');
  assert.deepEqual(knownPair('html'), DEFAULT_PAIR);
  assert.doesNotThrow(() => storePair({ setItem() { throw new Error('QuotaExceededError'); } }, ['html', 'text']));
});

test('the two sides stand in two columns and stack into one below STACK_BELOW; print leaves them out', () => {
  assert.match(DUAL_CSS, /\.pg-dual \{[^}]*grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\);/);
  assert.match(DUAL_CSS, new RegExp(`@media \\(max-width: ${STACK_BELOW}px\\) \\{ \\.pg-dual \\{ grid-template-columns: minmax\\(0, 1fr\\); \\} \\}`));
  assert.match(DUAL_CSS, /\.pg-dual-side > \.pg-source \{[^}]*max-height:/, 'each side scrolls on its own');
  assert.match(PRINT_CSS, /\.pg-compare-pane,[^{]*\{ display: none !important;/);
});

// ── On the page ─────────────────────────────────────────────────────────

const EXAMPLES = [{ id: 'one', group: 'Block types', label: 'One', doc: { blocks: [{ type: 'paragraph', text: 'first words' }] } }];
const pages = [];
after(() => pages.forEach((window) => window.close()));

async function mountPage(before = () => {}) {
  const dom = new JSDOM('<!doctype html><div id="playground"></div><script type="application/json" id="pd-examples"></script>', { url: 'https://playground.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const { document } = window;
  pages.push(window);
  document.getElementById('pd-examples').textContent = JSON.stringify(EXAMPLES);
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.document.execCommand = () => false;
  Object.assign(window, { TextDecoder, TextEncoder });
  before(window);
  window.eval(bundlePlayground().toString('utf8'));
  const until = async (check, what) => {
    for (let i = 0; i < 2_000; i++) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(`the page never showed ${what()}`);
  };
  const area = () => document.querySelector('textarea[aria-label="PortableDoc JSON"]');
  await until(() => area() && document.querySelector('.pg-dual [data-format]'), () => 'the editor and Compare outputs');
  const sides = () => [...document.querySelectorAll('.pg-dual-side')].map((side) => ({ select: side.querySelector('select'), format: side.querySelector('[data-format]').dataset.format, text: side.querySelector('pre').textContent }));
  const panel = (id) => document.querySelector(`#pg-panel-${id} pre`).textContent;
  const type = (value) => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(area(), value);
    area().dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  const pick = (side, value) => {
    const { select } = sides()[side];
    select.value = value;
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  return { window, sides, panel, type, pick, until };
}

test('on the page, HTML and Markdown sit side by side as their tabs show them, and follow an edit', async () => {
  const page = await mountPage();
  const [left, right] = page.sides();
  assert.deepEqual([left.format, right.format], DEFAULT_PAIR);
  assert.equal(left.text, page.panel('html'), 'the HTML side is the HTML tab');
  assert.equal(right.text, page.panel('markdown'), 'the Markdown side is the Markdown tab');
  assert.match(right.text, /first words/);

  page.type('{"blocks":[{"type":"paragraph","text":"edited tide"}]}');
  await page.until(() => page.sides().every((side) => side.text.includes('edited tide')), () => 'the edit on both sides');
  assert.equal(page.sides()[0].text, page.panel('html'));
  assert.equal(page.sides()[1].text, page.panel('markdown'));

  page.pick(1, 'text');
  await page.until(() => page.sides()[1].format === 'text', () => 'the Text side');
  assert.equal(page.sides()[1].text, page.panel('text'));
  assert.deepEqual(JSON.parse(page.window.localStorage.getItem(COMPARE_KEY)), ['html', 'text'], 'the pair is kept');
});

test('on reload the kept pair comes back, and a throwing store opens on HTML and Markdown', async () => {
  const kept = await mountPage((window) => window.localStorage.setItem(COMPARE_KEY, JSON.stringify(['email', 'latex'])));
  assert.deepEqual(kept.sides().map((side) => side.select.value), ['email', 'latex']);
  assert.equal(kept.sides()[1].text, TEXT_FORMATS.find((r) => r.name === 'latex').write(EXAMPLES[0].doc), 'LaTeX as its writer writes the doc');

  const refused = await mountPage((window) => {
    const getItem = window.Storage.prototype.getItem;
    window.Storage.prototype.getItem = function (key) {
      if (key === COMPARE_KEY) throw new window.DOMException('refused', 'SecurityError');
      return getItem.call(this, key);
    };
  });
  assert.deepEqual(refused.sides().map((side) => side.format), DEFAULT_PAIR);
});
