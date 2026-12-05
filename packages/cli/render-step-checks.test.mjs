// SPDX-License-Identifier: Apache-2.0
// render --standalone: each steps block gets hidden "Mark step N as done" checkboxes and an "0 of M done" line that
// the page's script shows; ticks are kept per reader under the page's path and the block's id, Reset clears them, a
// throwing storage still leaves working checkboxes, and --no-step-checks or meta.stepChecks false writes none.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { STEPS_SCRIPT, STEPS_STYLE, doneLine, markSteps, stepStore, stepsIds, wantsStepChecks } from './render-step-checks.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const bin = path.join(here, 'bin', 'portable-doc.mjs');
const run = (args, doc) => spawnSync(process.execPath, [bin, 'render', ...args], { cwd: root, input: JSON.stringify(doc), encoding: 'utf8' });
const page = (args, doc) => run(['--format', 'html', '--standalone', ...args], doc);
const scriptsOf = (html) => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const labels = (html) => [...html.matchAll(/<input type="checkbox" aria-label="([^"]+)">/g)].map((m) => m[1]);

const DOC = {
  title: 'Harbour setup',
  blocks: [
    { type: 'paragraph', text: 'Follow these in order.' },
    {
      type: 'steps',
      id: 'setup',
      steps: [
        { title: 'Fetch the tide tables', blocks: [{ type: 'paragraph', text: 'From the harbour office.' }] },
        { title: 'Unpack them', children: [{ type: 'paragraph', text: 'Open and sort.' }] },
        { title: 'Check the moorings' },
        { title: 'Log the readings' },
      ],
    },
  ],
};

// The renderer's steps markup, with a numbered list inside step 2 and a steps block nested in step 1.
const NESTED = '<ol class="bp-steps"><li class="bp-steps__step"><div class="bp-steps__body"><ol class="bp-steps"><li class="bp-steps__step">a</li></ol></div></li><li class="bp-steps__step"><ol><li>x</li></ol></li></ol>';

test('markSteps writes hidden labelled checkboxes per own step and a "0 of M done" line, keyed by id or place', () => {
  const r = markSteps(NESTED, ['outer', 'inner']);
  assert.equal(r.count, 2);
  assert.deepEqual(labels(r.html), ['Mark step 1 as done', 'Mark step 1 as done', 'Mark step 2 as done']);
  assert.match(r.html, /^<p class="pd-steps-bar" hidden><span role="status" aria-live="polite">0 of 2 done<\/span> <button type="button" class="pd-steps-reset">Reset<\/button><\/p><ol class="bp-steps" data-pd-steps="id:outer">/);
  assert.match(r.html, /0 of 1 done<\/span>[^]*?data-pd-steps="id:inner"/);
  assert.equal((r.html.match(/<label class="pd-step-check" hidden>/g) ?? []).length, 3, 'all hidden until the script runs');
  assert.ok(r.html.includes('<ol><li>x</li></ol>'), 'a list in a step gets no checkbox');
  assert.match(markSteps(NESTED, ['only-one']).html, /data-pd-steps="n:1"[^]*data-pd-steps="n:2"/, 'ids that do not line up fall back to places');
  assert.deepEqual(markSteps('<p>no steps</p>'), { html: '<p>no steps</p>', count: 0 });
  assert.equal(doneLine(3, 4), '3 of 4 done');
});

test('stepsIds and wantsStepChecks read the doc', () => {
  assert.deepEqual(stepsIds(DOC), ['setup']);
  assert.deepEqual(stepsIds({ blocks: [{ type: 'steps', steps: [{}] }, { type: 'callout', blocks: [{ type: 'steps', steps: [{ title: 'x' }] }] }] }), ['']);
  assert.equal(wantsStepChecks(DOC), true);
  assert.equal(wantsStepChecks({ meta: { stepChecks: false } }), false);
  assert.equal(wantsStepChecks({ meta: { stepChecks: 'false' } }), false);
  assert.equal(wantsStepChecks({ meta: { stepChecks: true } }), true);
});

const memory = () => {
  const map = new Map();
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
};

test('stepStore keeps ticks under the page path and block key, restores them and clears them; a throwing storage keeps nothing and never throws', () => {
  const s = memory();
  const store = stepStore(() => s, '/guide.html', 'id:setup');
  assert.deepEqual(store.load(4), []);
  assert.equal(store.save([1, 3]), true);
  assert.deepEqual([...s.map.keys()], ['pd-steps:/guide.html id:setup']);
  assert.deepEqual(stepStore(() => s, '/guide.html', 'id:setup').load(4), [1, 3]);
  assert.deepEqual(stepStore(() => s, '/other.html', 'id:setup').load(4), [], 'another page has its own ticks');
  assert.deepEqual(store.load(2), [1], 'a step past the block is dropped');
  s.setItem('pd-steps:/guide.html id:setup', 'not json');
  assert.deepEqual(store.load(4), []);
  store.save([2]);
  assert.equal(store.clear(), true);
  assert.equal(s.map.size, 0);
  const blocked = stepStore(() => { throw new Error('SecurityError'); }, '/guide.html', 'n:1');
  assert.deepEqual(blocked.load(4), []);
  assert.equal(blocked.save([1]), false);
  assert.equal(blocked.clear(), false);
});

// A small stand-in for the page: the marked list, its bar and each step's label, enough for the script to wire.
function fakePage(html, storage) {
  const classes = (names) => ({ set: new Set(names), contains(n) { return this.set.has(n); }, toggle(n, on) { if (on) this.set.add(n); else this.set.delete(n); } });
  const listener = () => { const fns = []; return { fns, add: (type, fn) => fns.push(fn) }; };
  const lists = [...html.matchAll(/<p class="pd-steps-bar" hidden><span[^>]*>([^<]*)<\/span>[^]*?data-pd-steps="([^"]+)">/g)].map((m) => {
    const resetClick = listener();
    const status = { textContent: m[1] };
    const bar = { hidden: true, classList: classes(['pd-steps-bar']), querySelector: (q) => (q === 'button' ? { addEventListener: resetClick.add } : status) };
    const count = Number.parseInt(m[1].split(' of ')[1], 10);
    const rows = Array.from({ length: count }, () => {
      const change = listener();
      const box = { checked: false, addEventListener: change.add, change: () => change.fns.forEach((fn) => fn()) };
      const label = { hidden: true, classList: classes(['pd-step-check']), querySelector: () => box };
      return { box, label, row: { firstElementChild: label, classList: classes(['bp-steps__step']) } };
    });
    return { bar, status, rows, reset: () => resetClick.fns.forEach((fn) => fn()), el: { previousElementSibling: bar, children: rows.map((r) => r.row), getAttribute: () => m[2] } };
  });
  const document = { querySelectorAll: () => lists.map((l) => l.el) };
  const window = { location: { pathname: '/guide.html' }, get localStorage() { return storage(); } };
  new Function('document', 'window', STEPS_SCRIPT)(document, window);
  return lists;
}

test('the page script shows the controls, restores and saves ticks, Reset clears them, and works with storage blocked', () => {
  const html = markSteps('<ol class="bp-steps"><li class="bp-steps__step">a</li><li class="bp-steps__step">b</li><li class="bp-steps__step">c</li><li class="bp-steps__step">d</li></ol>', ['setup']).html;
  const s = memory();
  s.setItem('pd-steps:/guide.html id:setup', '[2]');
  const [list] = fakePage(html, () => s);
  assert.equal(list.bar.hidden, false);
  assert.ok(list.rows.every((r) => r.label.hidden === false));
  assert.equal(list.status.textContent, '1 of 4 done');
  assert.equal(list.rows[1].box.checked, true);
  assert.ok(list.rows[1].row.classList.contains('pd-step-done'));
  list.rows[3].box.checked = true;
  list.rows[3].box.change();
  assert.equal(list.status.textContent, '2 of 4 done');
  assert.equal(s.getItem('pd-steps:/guide.html id:setup'), '[2,4]');
  list.reset();
  assert.equal(list.status.textContent, '0 of 4 done');
  assert.ok(list.rows.every((r) => !r.box.checked && !r.row.classList.contains('pd-step-done')));
  assert.equal(s.map.size, 0);
  const [blocked] = fakePage(html, () => { throw new Error('SecurityError'); });
  assert.equal(blocked.status.textContent, '0 of 4 done');
  blocked.rows[0].box.checked = true;
  blocked.rows[0].box.change();
  assert.equal(blocked.status.textContent, '1 of 4 done', 'ticks work for the session');
  assert.ok(blocked.rows[0].row.classList.contains('pd-step-done'));
});

test('render --standalone gives a steps block labelled checkboxes and a 0 of 4 done line; the script holds no doc text', () => {
  const r = page([], DOC);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(labels(r.stdout), ['Mark step 1 as done', 'Mark step 2 as done', 'Mark step 3 as done', 'Mark step 4 as done']);
  assert.match(r.stdout, /<span role="status" aria-live="polite">0 of 4 done<\/span>/);
  assert.match(r.stdout, /data-pd-steps="id:setup"/);
  assert.ok(r.stdout.includes(STEPS_STYLE));
  const scripts = scriptsOf(r.stdout);
  assert.ok(scripts.includes(STEPS_SCRIPT), 'the step checks script is on the page');
  for (const words of ['Harbour', 'tide', 'moorings', 'readings']) assert.ok(!STEPS_SCRIPT.includes(words), `no "${words}" in the script`);
  assert.doesNotThrow(() => new Function(STEPS_SCRIPT), 'the script parses as a classic script');
  assert.doesNotMatch(STEPS_SCRIPT, /fetch|XMLHttpRequest|sendBeacon|cookie/, 'nothing is sent anywhere');
});

test('--no-step-checks and meta.stepChecks false write no checkboxes or script; the flag is only for --format html --standalone', () => {
  const plain = page(['--no-step-checks'], DOC);
  assert.equal(plain.status, 0, plain.stderr);
  const off = page([], { ...DOC, meta: { stepChecks: false } });
  assert.equal(off.status, 0, off.stderr);
  for (const html of [plain.stdout, off.stdout]) {
    assert.doesNotMatch(html, /pd-step|data-pd-steps|type="checkbox"/);
    assert.match(html, /<ol class="bp-steps"><li class="bp-steps__step">/);
    assert.ok(!scriptsOf(html).includes(STEPS_SCRIPT));
  }
  assert.doesNotMatch(run(['--format', 'html'], DOC).stdout, /pd-step/);
  for (const args of [['--format', 'html', '--no-step-checks'], ['--format', 'markdown', '--no-step-checks']]) assert.equal(run(args, DOC).status, 2, `${args.join(' ')} is a usage error`);
});
