// The reason codes page's Find a code box: it narrows the codes to those whose name or 'Refused when'
// sentence holds the letters typed, name matches first. Hidden until its script runs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { CODES } from '@portable-doc/validate';
import { codesBody } from './generate-docs-site.mjs';
import { filterCodes } from './lib/docs-codes-find.mjs';

const codesMd = fs.readFileSync(new URL('../packages/validate/CODES.md', import.meta.url), 'utf8');

test('filterCodes ranks a name match before a rule-text match and keeps all for an empty query', () => {
  const entries = [
    { name: 'too_deep', words: 'blocks nest too far' },
    { name: 'wrong_field_type', words: 'a value names a duplicate shape' },
    { name: 'duplicate_block_id', words: 'two blocks share an id' },
  ];
  assert.deepEqual(filterCodes(entries, 'Duplicate'), [2, 1]);
  assert.deepEqual(filterCodes(entries, ''), [0, 1, 2]);
  assert.deepEqual(filterCodes(entries, '  '), [0, 1, 2]);
  assert.deepEqual(filterCodes(entries, 'no-such-letters'), []);
});

test("typing 'duplicate' keeps the codes holding it, no match says so, and clearing shows them all", async () => {
  const body = codesBody(codesMd, CODES);
  assert.match(body, /<div class="find" hidden><label for="find-code">Find a code<\/label> <input id="find-code" type="search"/);
  const dom = new JSDOM(`<!doctype html><html><body><main>${body}</main></body></html>`, { runScripts: 'dangerously' });
  try {
    const { document, Event } = dom.window;
    if (document.readyState !== 'complete') await new Promise((resolve) => dom.window.addEventListener('load', resolve));
    const box = document.getElementById('find-code');
    const count = document.getElementById('find-code-count');
    const none = document.getElementById('find-code-none');
    const sections = [...document.querySelectorAll('section.code')];
    const name = (section) => section.querySelector('h2 code').textContent;
    const shown = () => [...document.querySelectorAll('section.code')].filter((section) => !section.hidden).map(name);
    const type = (text) => { box.value = text; box.dispatchEvent(new Event('input')); };

    assert.equal(box.closest('.find').hidden, false, 'the script shows the box');
    assert.equal(sections.length, CODES.length);
    assert.deepEqual(shown(), [...CODES]);
    assert.equal(count.textContent, `${CODES.length} codes`);

    type('duplicate');
    const holding = sections.filter((section) => `${name(section)} ${section.querySelector('p').textContent}`.toLowerCase().includes('duplicate')).map(name);
    assert.ok(holding.includes('duplicate_block_id'), `holding: ${holding.join(', ')}`);
    assert.deepEqual([...shown()].sort(), [...holding].sort());
    assert.equal(shown()[0], 'duplicate_block_id', 'a name match comes first');
    assert.equal(count.textContent, `${holding.length} of ${CODES.length} match`);
    assert.equal(none.hidden, true);

    type('no-such-letters');
    assert.deepEqual(shown(), []);
    assert.equal(count.textContent, `0 of ${CODES.length} match`);
    assert.equal(none.hidden, false, 'a line says nothing matches');

    type('');
    assert.deepEqual(shown(), [...CODES], 'cleared, every code shows in page order');
    assert.equal(none.hidden, true);
  } finally {
    dom.window.close();
  }
});
