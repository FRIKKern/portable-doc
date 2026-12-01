// The index's Find a block type box: a labelled input that narrows the Block types list to the types
// whose name or other spelling holds the letters typed. Hidden until its script runs, so with scripts
// off the full list shows as before.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { generateDocsSite } from './generate-docs-site.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-doc-filter-'));
let index;
before(() => {
  const out = path.join(tmp, 'site');
  generateDocsSite(out);
  index = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
});
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test('index carries a labelled filter box and alias names', () => {
  assert.match(index, /<div class="find" hidden><label for="find-block">Find a block type<\/label> <input id="find-block" type="search"/);
  const heading = /<li data-names="([^"]*)"><a href="blocks\/heading\.html">heading<\/a><\/li>/.exec(index);
  assert.ok(heading, 'the heading list item carries data-names');
  assert.ok(heading[1].split(' ').includes('h2'), `heading names: ${heading[1]}`);
  assert.ok(/<li data-names="callout[ "]/.test(index), 'a type is the first of its own names');
});

test("typing 'call' leaves only callout, h2 finds heading, no match says so, and clearing shows them all", () => {
  const dom = new JSDOM(index, { runScripts: 'dangerously' });
  try {
    const { document, Event } = dom.window;
    const box = document.getElementById('find-block');
    const count = document.getElementById('find-count');
    const none = document.getElementById('find-none');
    const items = [...document.querySelectorAll('#block-list li')];
    const shown = () => items.filter((item) => !item.hidden).map((item) => item.querySelector('a').textContent);
    const tiersShown = () => [...document.querySelectorAll('#block-list h3')].filter((heading) => !heading.hidden).length;
    const type = (text) => { box.value = text; box.dispatchEvent(new Event('input')); };
    const tiers = document.querySelectorAll('#block-list h3').length;

    assert.equal(box.closest('.find').hidden, false, 'the script shows the box');
    assert.ok(items.length >= 80, `${items.length} types`);
    assert.equal(shown().length, items.length);
    assert.equal(count.textContent, `${items.length} types`);

    type('call');
    assert.deepEqual(shown(), ['callout']);
    assert.equal(count.textContent, `1 of ${items.length} match`);
    assert.equal(tiersShown(), 1, 'tiers with no match hide their heading');
    assert.equal(none.hidden, true);

    type('H2');
    assert.ok(shown().includes('heading'), `h2 shows ${shown().join(', ')}`);

    type('no-such-letters');
    assert.deepEqual(shown(), []);
    assert.equal(tiersShown(), 0);
    assert.equal(none.hidden, false, 'a line says nothing matches');

    type('');
    assert.equal(shown().length, items.length);
    assert.equal(tiersShown(), tiers);
    assert.equal(none.hidden, true);
  } finally {
    dom.window.close();
  }
});
