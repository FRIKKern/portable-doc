// A doc that replaces the editor's (an example, a file, pasted Markdown, a share link) offers
// Undo: one level, the replaced text kept under its own key, gone at the next edit.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { bundlePlayground } from './playground/build.mjs';
import { REPLACED_KEY, replaced, saveReplaced } from './playground/draft.js';
import { MAX_DOC_BYTES } from './playground/share.js';

const EXAMPLES = [
  { id: 'one', group: 'Block types', label: 'One', doc: { blocks: [{ type: 'divider' }] } },
  { id: 'two', group: 'Block types', label: 'Two', doc: { blocks: [{ type: 'paragraph', text: 'two' }] } },
];
const MINE = '{"blocks":[{"type":"paragraph","text":"my work"}]}';

const pages = [];
after(() => pages.forEach((window) => window.close()));

async function mountPage() {
  const dom = new JSDOM('<!doctype html><div id="playground"></div><script type="application/json" id="pd-examples"></script>', { url: 'https://playground.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const { document } = window;
  pages.push(window);
  document.getElementById('pd-examples').textContent = JSON.stringify(EXAMPLES);
  window.matchMedia = () => ({ matches: false, addEventListener() {} });
  window.document.execCommand = () => false;
  Object.assign(window, { TextDecoder, TextEncoder });
  window.eval(bundlePlayground().toString('utf8'));
  const until = async (check, what) => {
    for (let i = 0; i < 2_000; i++) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.fail(`the page never showed ${what()}`);
  };
  const area = () => document.querySelector('textarea[aria-label="PortableDoc JSON"]');
  await until(area, () => 'the editor');
  const undoButton = () => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Undo');
  const type = (value) => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(area(), value);
    area().dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  const pick = (id) => {
    const select = document.querySelector('select');
    select.value = id;
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  return { window, area, undoButton, type, pick, until };
}

test('replacing a doc keeps the old text for Undo', async () => {
  assert.deepEqual(replaced(MINE, '{"blocks":[]}'), { undo: MINE });

  const held = {};
  saveReplaced({ setItem: (key, value) => void (held[key] = value) }, MINE);
  assert.equal(held[REPLACED_KEY], MINE);
  saveReplaced({ setItem: (key, value) => void (held[key] = value) }, 'a'.repeat(MAX_DOC_BYTES + 1));
  assert.equal(held[REPLACED_KEY], MINE, 'a text over the cap is not kept');
  assert.doesNotThrow(() => saveReplaced({ setItem() { throw new Error('QuotaExceededError'); } }, MINE));

  const page = await mountPage();
  assert.equal(page.undoButton(), undefined, 'the doc the page opened on offers no Undo');
  page.type(MINE);
  await page.until(() => page.area().value === MINE, () => 'the typed doc');
  page.pick('two');
  await page.until(() => page.area().value !== MINE && page.undoButton(), () => 'the example in and an Undo');
  assert.equal(page.window.localStorage.getItem(REPLACED_KEY), MINE, 'the replaced text is kept under its own key');
  page.undoButton().click();
  await page.until(() => page.area().value === MINE, () => 'the typed doc back');
  assert.equal(page.undoButton(), undefined, 'one level: Undo is gone once used');

  page.pick('one');
  await page.until(() => page.undoButton(), () => 'an Undo after another pick');
  page.type(`${page.area().value} `);
  await page.until(() => !page.undoButton(), () => 'the Undo gone at the next edit');
});

test('an unchanged or empty doc offers no Undo', async () => {
  assert.equal(replaced(MINE, MINE), null);
  assert.equal(replaced('', MINE), null);
  assert.equal(replaced(undefined, MINE), null);

  const page = await mountPage();
  page.type('');
  await page.until(() => page.area().value === '', () => 'an empty editor');
  page.pick('two');
  await page.until(() => page.area().value !== '', () => 'the example in');
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(page.undoButton(), undefined, 'an empty doc replaced offers no Undo');
  const two = page.area().value;
  page.pick('two');
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(page.area().value, two);
  assert.equal(page.undoButton(), undefined, 'the same doc again offers no Undo');
});
