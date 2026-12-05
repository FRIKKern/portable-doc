// SPDX-License-Identifier: Apache-2.0
// render --format html --standalone: each step of a steps block gets a labelled checkbox, an "N of M done" line and a
// Reset button above the steps, added by one fixed script with no doc text; ticks are kept in the reader's browser under
// the page's path and the block's number, a throwing storage still gives working checkboxes for the visit, and
// --no-step-checks or meta.stepChecks false leaves the page without the script.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { STEP_SCRIPT, STEP_STYLE, stepBlocks, wantsStepChecks, wireStepChecks } from './render-step-checks.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });
const page = (args, doc) => run(['--format', 'html', '--standalone', ...args], doc);
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

const STEPS = ['Install the tide gauge', 'Pair the logger', 'Set the datum', 'Check the first reading'];
const DOC = {
  title: 'Gauge setup',
  blocks: [
    { type: 'paragraph', text: 'Follow these on the quay.' },
    { type: 'steps', steps: STEPS.map((title) => ({ title, blocks: [{ type: 'paragraph', text: `Then ${title.toLowerCase()}.` }] })) },
  ],
};
// The renderer's markup for a steps block, as the script finds it on the page.
const LIST = `<ol class="bp-steps">${STEPS.map((t) => `<li class="bp-steps__step"><div class="bp-steps__title">${t}</div><div class="bp-steps__body"><p>x</p></div></li>`).join('')}</ol>`;

/** A storage like the browser's, its items in a Map. */
const memory = () => {
  const items = new Map();
  return { items, getItem: (k) => (items.has(k) ? items.get(k) : null), setItem: (k, v) => items.set(k, String(v)), removeItem: (k) => items.delete(k) };
};
const fakePage = async (body) => {
  const { JSDOM } = await import('jsdom');
  return new JSDOM(`<!doctype html><body>${body}</body>`).window.document;
};
const boxesOf = (document) => [...document.querySelectorAll('input.pd-step-check')];
const countOf = (document, n = 0) => document.querySelectorAll('.pd-steps-progress > [role="status"]')[n].textContent;

test('the helper gives each step a labelled checkbox and a 0 of 4 done line above the steps', async () => {
  const document = await fakePage(LIST);
  wireStepChecks(document, memory, '/guide.html');
  const boxes = boxesOf(document);
  assert.deepEqual(boxes.map((b) => b.getAttribute('aria-label')), ['Mark step 1 as done', 'Mark step 2 as done', 'Mark step 3 as done', 'Mark step 4 as done']);
  assert.ok(boxes.every((b) => b.type === 'checkbox' && !b.checked));
  assert.equal(countOf(document), '0 of 4 done');
  assert.equal(document.querySelector('.pd-steps-progress').nextElementSibling, document.querySelector('ol.bp-steps'), 'the line sits above the steps');
  assert.equal(document.querySelector('.pd-steps-reset').hidden, true, 'nothing to reset yet');
});

test('ticks are stored under the page path and block number and restored on the next visit; Reset clears them', async () => {
  const store = memory();
  const first = await fakePage(`${LIST}<p>between</p>${LIST}`);
  wireStepChecks(first, () => store, '/guide.html');
  boxesOf(first)[1].click();
  boxesOf(first)[3].click();
  boxesOf(first)[4].click();
  assert.equal(countOf(first), '2 of 4 done');
  assert.equal(countOf(first, 1), '1 of 4 done', 'each block counts its own steps');
  assert.deepEqual([...store.items], [['pd-steps:/guide.html#1', '[1,3]'], ['pd-steps:/guide.html#2', '[0]']]);
  assert.ok(first.querySelectorAll('li.bp-steps__step')[1].classList.contains('pd-step-done'), 'a ticked step is muted');

  const again = await fakePage(`${LIST}<p>between</p>${LIST}`);
  wireStepChecks(again, () => store, '/guide.html');
  assert.deepEqual(boxesOf(again).map((b) => b.checked), [false, true, false, true, true, false, false, false]);
  assert.equal(countOf(again), '2 of 4 done');
  const other = await fakePage(LIST);
  wireStepChecks(other, () => store, '/other.html');
  assert.equal(countOf(other), '0 of 4 done', 'another page has its own ticks');

  const reset = again.querySelector('.pd-steps-reset');
  assert.equal(reset.hidden, false);
  reset.click();
  assert.deepEqual(boxesOf(again).slice(0, 4).map((b) => b.checked), [false, false, false, false]);
  assert.equal(countOf(again), '0 of 4 done');
  assert.ok(!store.items.has('pd-steps:/guide.html#1'), 'Reset clears the stored ticks');
  assert.ok(store.items.has('pd-steps:/guide.html#2'), 'and only that block\'s');

  store.items.set('pd-steps:/guide.html#1', '{not json');
  const bad = await fakePage(LIST);
  wireStepChecks(bad, () => store, '/guide.html');
  assert.equal(countOf(bad), '0 of 4 done', 'unreadable ticks start over');
});

test('where storage is blocked or throws, the checkboxes still work for the visit', async () => {
  const blocked = () => {
    throw new Error('SecurityError');
  };
  const throwing = () => ({ getItem: blocked, setItem: blocked, removeItem: blocked });
  for (const store of [blocked, throwing]) {
    const document = await fakePage(LIST);
    assert.doesNotThrow(() => wireStepChecks(document, store, '/guide.html'));
    const boxes = boxesOf(document);
    assert.equal(boxes.length, 4);
    boxes[0].click();
    assert.equal(boxes[0].checked, true);
    assert.equal(countOf(document), '1 of 4 done');
    document.querySelector('.pd-steps-reset').click();
    assert.equal(countOf(document), '0 of 4 done');
  }
});

test('meta.stepChecks false turns it off; the script holds no doc text and cannot close its element', () => {
  assert.equal(wantsStepChecks(DOC), true);
  assert.equal(wantsStepChecks({ ...DOC, meta: { stepChecks: false } }), false);
  assert.equal(wantsStepChecks(DOC.blocks), true);
  assert.equal(stepBlocks(`${LIST}${LIST}`), 2);
  assert.equal(stepBlocks('<ol><li>x</li></ol>'), 0);
  assert.doesNotMatch(STEP_SCRIPT, /<\/script|<!--|tide|quay/i);
  assert.doesNotThrow(() => new Function(STEP_SCRIPT), 'the script parses as a classic script');
  assert.match(STEP_STYLE, /@media print \{ \.pd-step-check, \.pd-steps-progress \{ display: none !important; \}/);
});

test('render --standalone adds the script to a page with steps, which ticks and remembers in the page; off, the page has no script', async () => {
  const on = page([], DOC);
  assert.equal(on.status, 0, on.stderr);
  const body = on.stdout.slice(on.stdout.indexOf('</head>'));
  assert.match(body, /<ol class="bp-steps"><li class="bp-steps__step">/, 'the steps markup is as before');
  assert.doesNotMatch(body, /<input/, 'no checkbox without the script');
  assert.ok(on.stdout.includes(STEP_STYLE));
  const scripts = scriptsOf(on.stdout);
  assert.equal(scripts.length, 2, 'the theme script and the step script');
  assert.equal(scripts[1], STEP_SCRIPT);

  const { JSDOM } = await import('jsdom');
  const dom = new JSDOM(on.stdout, {
    url: 'https://docs.example/guide/setup.html',
    runScripts: 'dangerously',
    beforeParse(window) {
      window.matchMedia = () => ({ matches: false, addEventListener() {} });
    },
  });
  const { document, localStorage } = dom.window;
  assert.equal(boxesOf(document).length, 4);
  assert.equal(countOf(document), '0 of 4 done');
  boxesOf(document)[2].click();
  assert.equal(localStorage.getItem('pd-steps:/guide/setup.html#1'), '[2]');
  dom.window.close();

  for (const off of [page(['--no-step-checks'], DOC), page([], { ...DOC, meta: { stepChecks: false } })]) {
    assert.equal(off.status, 0, off.stderr);
    assert.doesNotMatch(off.stdout, /pd-step/);
    assert.equal(scriptsOf(off.stdout).length, 1, 'only the theme script');
  }
  const plain = { title: 'Tides', blocks: [{ type: 'paragraph', text: 'No steps here.' }] };
  assert.equal(page([], plain).stdout, page(['--no-step-checks'], plain).stdout, 'no steps, no change');
  for (const args of [['--format', 'html', '--no-step-checks'], ['--format', 'markdown', '--no-step-checks']]) {
    const r = run(args, DOC);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /--no-step-checks is for --format html --standalone/);
  }
});
