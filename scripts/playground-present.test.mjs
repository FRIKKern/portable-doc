// The playground's Present mode: the doc cut into slides as render --format slides cuts it, keys that
// move and stop at the ends, Notes only in the presenter view, #slide-n opening that slide, and Escape
// giving focus back to the Present button. The pane runs in jsdom, bundled as the page bundles it.
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { slideCut } from '../packages/cli/slide-cut.js';
import { browserBuildSync as buildSync } from './playground/build.mjs';
import { clockOf, moveOf, slideHash, slidesOf, splitSlide } from './playground/present.js';
import { actionOf } from './playground/shortcuts.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const para = (text) => ({ type: 'paragraph', text });
const notes = (text) => ({ type: 'expandable', summary: 'Notes', blocks: [para(text)] });
// Synthetic: an intro and four h2 sections, the first with an h3 inside, two with speaker notes.
const talk = {
  title: 'Harbour talk',
  blocks: [
    para('Why the harbour matters.'),
    { type: 'heading', level: 2, text: 'Tides' },
    para('They turn twice a day.'),
    notes('Mention the spring tide chart.'),
    { type: 'heading', level: 3, text: 'Spring tides' },
    para('Higher at full moon.'),
    { type: 'heading', level: 2, text: 'Boats' },
    para('Small ones moor inside.'),
    { type: 'heading', level: 2, text: 'Weather' },
    { type: 'expandable', summary: 'More', blocks: [para('Fog in May.')] },
    { type: 'heading', level: 2, text: 'Questions' },
    notes('Leave ten minutes.'),
  ],
};
const firstText = (blocks) => blocks[0]?.text;

test('four top-level sections give a title slide and four slides, cut where render --format slides cuts', () => {
  const slides = slidesOf(talk);
  assert.deepEqual(slides.map((s) => [s.title, firstText(s.blocks)]), [['Harbour talk', 'Why the harbour matters.'], ['', 'Tides'], ['', 'Boats'], ['', 'Weather'], ['', 'Questions']]);
  const { before, sections } = slideCut(talk);
  assert.deepEqual(slides.map((s) => s.blocks.length + s.notes.length), [before, ...sections].map((cut) => cut.length), 'every block of the writer\'s cut is on its slide or in its notes');
  assert.deepEqual(slidesOf(talk, 3).map((s) => firstText(s.blocks)).slice(1, 3), ['Tides', 'Spring tides'], '--heading-level 3 cuts at the h3 too');
});

test('a Notes expandable is a speaker note, not on the slide; another expandable stays on it', () => {
  const [, tides, , weather, questions] = slidesOf(talk);
  assert.deepEqual(tides.notes, [para('Mention the spring tide chart.')]);
  assert.ok(!tides.blocks.some((b) => b.type === 'expandable'));
  assert.deepEqual(weather.notes, []);
  assert.equal(weather.blocks[1].summary, 'More');
  assert.deepEqual(questions.notes, [para('Leave ten minutes.')]);
});

test('keys move and stop at the ends; Home and End jump; other keys do nothing', () => {
  const to = (key, at, shiftKey = false) => moveOf(actionOf('present', { key, shiftKey }), at, 5);
  assert.equal(to('ArrowRight', 0), 1);
  assert.equal(to(' ', 3), 4);
  assert.equal(to('PageDown', 4), 4, 'the last slide stays');
  assert.equal(to('ArrowLeft', 0), 0, 'the first slide stays');
  assert.equal(to('ArrowUp', 2), 1);
  assert.equal(to('PageUp', 2), 1);
  assert.equal(to('End', 0), 4);
  assert.equal(to('Home', 4), 0);
  assert.equal(to('x', 2), null);
  assert.equal(actionOf('present', { key: 'p' }), 'presenter');
  assert.equal(actionOf('present', { key: 'Escape' }), 'leave');
  assert.equal(actionOf('present', { key: 'ArrowRight', altKey: true }), null, 'a modifier is not a move');
});

test('#slide-3 alone or after a link names slide 3; the rest of the hash is kept', () => {
  assert.deepEqual(splitSlide('#slide-3'), { hash: '', slide: 3 });
  assert.deepEqual(splitSlide('#doc=json.e30&flavor=gfm&slide-12'), { hash: '#doc=json.e30&flavor=gfm', slide: 12 });
  assert.deepEqual(splitSlide('#slide-0'), { hash: '#slide-0', slide: null });
  assert.deepEqual(splitSlide('#example=guide'), { hash: '#example=guide', slide: null });
  assert.equal(slideHash('', 2), '#slide-2');
  assert.equal(slideHash('#doc=json.e30', 2), '#doc=json.e30&slide-2');
  assert.equal(clockOf(65_400), '1:05');
});

// The pane, built for the browser as build.mjs builds the page, mounted in jsdom.
function bundle() {
  const entry = [
    "import { createElement } from 'react';",
    "import { createRoot } from 'react-dom/client';",
    "import { Present } from './scripts/playground/present-pane.jsx';",
    'globalThis.mountPresent = (el, props) => { const r = createRoot(el); r.render(createElement(Present, props)); return r; };',
  ].join('\n');
  const { outputFiles } = buildSync({
    absWorkingDir: root,
    stdin: { contents: entry, resolveDir: root, loader: 'jsx' },
    bundle: true,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    write: false,
    logLevel: 'silent',
  });
  return outputFiles[0].text;
}
const code = bundle();
const windows = [];
after(() => windows.forEach((w) => w.close()));
const blank = () => {
  const { window } = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://playground.example/', pretendToBeVisual: true });
  windows.push(window);
  return window;
};
const render = (blocks) => blocks.map((b) => `<p>${b.text}</p>`).join('');
const until = async (check, what) => {
  for (let i = 0; i < 400; i++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(`never ${what}`);
};

async function mount(props) {
  const { window } = new JSDOM('<!doctype html><html><head><style>.pg-present { color: red }</style></head><body><div id="root"></div></body></html>', { url: 'https://playground.example/', runScripts: 'outside-only', pretendToBeVisual: true });
  windows.push(window);
  const { document } = window;
  window.eval(code);
  const heard = [];
  const app = window.mountPresent(document.getElementById('root'), { doc: talk, render, onSlide: (n) => heard.push(n), ...props });
  const button = () => document.querySelector('[data-state="present"]');
  await until(button, 'drew the Present button');
  const stage = () => document.querySelector('[data-state="slides"]');
  const number = () => document.querySelector('[data-state="slide-number"]')?.textContent;
  const press = (key, on = stage()) => on.dispatchEvent(new (on.ownerDocument ?? on).defaultView.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  return { window, document, app, heard, button, stage, number, press };
}

test('Present shows slide 1, moves by keys, stops at the ends, and Escape gives focus back to the button', async () => {
  const page = await mount();
  assert.equal(page.button().textContent, 'Present');
  assert.equal(page.stage(), null);
  page.button().focus();
  page.button().click();
  await until(() => page.number() === '1 / 5', 'showed slide 1');
  assert.equal(page.stage().getAttribute('role'), 'dialog');
  assert.equal(page.document.activeElement, page.stage(), 'focus moves to the slides');
  assert.match(page.stage().textContent, /Harbour talk/);
  page.press('ArrowLeft');
  page.press('ArrowRight');
  await until(() => page.number() === '2 / 5', 'moved to slide 2');
  assert.doesNotMatch(page.stage().textContent, /spring tide chart/, 'the audience never sees the notes');
  page.press('End');
  await until(() => page.number() === '5 / 5', 'jumped to the end');
  page.press('PageDown');
  page.press('Home');
  await until(() => page.number() === '1 / 5', 'jumped home');
  page.press('Escape');
  await until(() => page.stage() === null, 'left Present');
  assert.equal(page.document.activeElement, page.button(), 'focus is back on Present');
  assert.deepEqual(page.heard, [null, 1, 2, 5, 1, null]);
  page.app.unmount();
});

test('#slide-3 opens at slide 3; P opens the presenter view with this slide, the next and the notes', async () => {
  const peer = blank();
  const page = await mount({ startSlide: 2 });
  page.window.open = () => peer;
  await until(() => page.number() === '2 / 5', 'opened at slide 2');
  page.press('p');
  const shown = () => peer.document.querySelector('[data-state="presenter"]');
  await until(shown, 'drew the presenter view');
  assert.equal(peer.document.title, 'Presenter view');
  assert.match(peer.document.querySelector('style').textContent, /pg-present/, 'the page\'s styles are copied, nothing loaded');
  assert.match(shown().querySelector('[data-state="notes"]').textContent, /Mention the spring tide chart\./);
  assert.match(shown().querySelector('[aria-label="Next slide"]').textContent, /Boats/);
  assert.doesNotMatch(page.stage().textContent, /spring tide chart/);
  page.press('ArrowRight', peer.document);
  await until(() => page.number() === '3 / 5', 'moved from the presenter window');
  assert.match(shown().querySelector('[data-state="notes"]').textContent, /No notes/);
  page.app.unmount();

  const third = await mount({ startSlide: 3 });
  await until(() => third.number() === '3 / 5', 'opened at slide 3');
  assert.match(third.stage().textContent, /Boats/);
  third.app.unmount();
});
