// The reason codes page's Find a code box: typing narrows the codes to those whose name or 'Refused when'
// sentence holds the letters, a name match first, with a count and a line when none match.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { CODES } from '@portable-doc/validate';
import { codesBody } from './generate-docs-site.mjs';
import { filterCodes } from './lib/docs-codes-find.mjs';

const codesMd = fs.readFileSync(new URL('../packages/validate/CODES.md', import.meta.url), 'utf8');

test('filterCodes puts a name match before a rule-text match and keeps all for an empty query', () => {
  const entries = [
    { name: 'too_deep', words: 'blocks nest more than 100 levels' },
    { name: 'wrong_field_type', words: 'a value names a duplicate shape' },
    { name: 'duplicate_block_id', words: 'two blocks share an id' },
  ];
  assert.deepEqual(filterCodes(entries, 'Duplicate'), [2, 1]);
  assert.deepEqual(filterCodes(entries, ''), [0, 1, 2]);
  assert.deepEqual(filterCodes(entries, '  '), [0, 1, 2]);
  assert.deepEqual(filterCodes(entries, 'no-such-letters'), []);
});

test("typing 'duplicate' keeps only the codes holding it, counts them, a miss says so, and clearing shows all", () => {
  const dom = new JSDOM(`<!doctype html><body><main>${codesBody(codesMd, CODES)}</main></body>`, { runScripts: 'dangerously' });
  try {
    const { document, Event } = dom.window;
    const box = document.getElementById('find-code');
    const count = document.getElementById('find-code-count');
    const none = document.getElementById('find-code-none');
    const sections = [...document.querySelectorAll('section.code')];
    const shown = () => [...document.querySelectorAll('section.code')].filter((section) => !section.hidden).map((section) => section.id);
    const type = (text) => { box.value = text; box.dispatchEvent(new Event('input')); };

    assert.equal(sections.length, CODES.length);
    assert.equal(box.closest('.find').hidden, false, 'the script shows the box');
    assert.equal(shown().length, CODES.length);
    assert.equal(count.textContent, `${CODES.length} codes`);

    const holding = sections.filter((section) => `${section.querySelector('h2 code').textContent} ${section.dataset.words}`.toLowerCase().includes('duplicate')).map((section) => section.id);
    assert.ok(holding.includes('duplicate_block_id'), `codes holding duplicate: ${holding.join(', ')}`);
    assert.ok(holding.length < CODES.length);
    type('duplicate');
    assert.deepEqual([...shown()].sort(), [...holding].sort());
    assert.equal(shown()[0], 'duplicate_block_id', 'a name match comes first');
    assert.equal(count.textContent, `${holding.length} of ${CODES.length} match`);
    assert.equal(none.hidden, true);

    type('no-such-letters');
    assert.deepEqual(shown(), []);
    assert.equal(count.textContent, `0 of ${CODES.length} match`);
    assert.equal(none.hidden, false, 'a line says nothing matches');

    type('');
    assert.deepEqual(shown(), [...CODES]);
    assert.equal(none.hidden, true);
  } finally {
    dom.window.close();
  }
});

test('with scripts off the box stays hidden and every code shows', () => {
  const dom = new JSDOM(`<!doctype html><body><main>${codesBody(codesMd, CODES)}</main></body>`);
  try {
    const { document } = dom.window;
    assert.equal(document.querySelector('.find').hidden, true);
    assert.equal([...document.querySelectorAll('section.code')].filter((section) => !section.hidden).length, CODES.length);
    for (const section of document.querySelectorAll('section.code')) assert.ok(section.dataset.words, `${section.id}: no data-words`);
  } finally {
    dom.window.close();
  }
});
